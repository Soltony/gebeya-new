import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { KEY_VALUE_STORE, type KeyValueStore } from '#core/infrastructure/kv/key-value-store.js';
import {
  ScriptDepsFactory,
  type ScriptDeps,
} from '#modules/gebeya-core/infrastructure/script-deps.js';
import { CustomerEarnService } from '#modules/referrals/application/customer-earn.service.js';
import {
  ALLOWED_UPDATES,
  TelegramApiError,
  telegramBotApiScript,
  type TelegramUpdate,
} from './scripts/bot-api.script.js';
import { telegramBotScript } from './scripts/bot.script.js';
import { telegramConfigScript } from './scripts/config.script.js';

const LOCK_KEY = 'gebeya:telegram-polling';
const LOCK_TTL_SECONDS = 120;

/**
 * Long-polls Telegram for bot updates (the worker's telegram-bot task): only
 * with TELEGRAM_UPDATE_MODE=polling and "telegram-bot" in GEBEYA_JOBS, for
 * hosts Telegram cannot reach with a webhook. Telegram refuses concurrent
 * getUpdates for one bot, so a key/value lock keeps it to one instance.
 */
@Injectable()
export class TelegramPollingService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('TelegramPolling');
  private readonly instanceId = randomUUID();
  private running = false;

  constructor(
    private readonly scripts: ScriptDepsFactory,
    @Inject(KEY_VALUE_STORE) private readonly kv: KeyValueStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    // The bot's /earn shows the same points and code as the Earn tab.
    private readonly earn: CustomerEarnService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.gebeya.jobs.includes('telegram-bot') || !this.config.jobs.enabled) return;
    const deps = this.scripts.create('TelegramPolling');
    const { getUpdateMode } = telegramConfigScript(deps);
    if (getUpdateMode() !== 'polling') {
      this.logger.error(
        'telegram-bot polling requires TELEGRAM_UPDATE_MODE=polling (webhook mode uses /api/telegram/webhook).',
      );
      return;
    }
    this.running = true;
    void this.loop(deps).catch((error: unknown) =>
      this.logger.error({ err: error }, 'Telegram bot polling stopped'),
    );
  }

  async onModuleDestroy(): Promise<void> {
    this.running = false;
    if ((await this.kv.get(LOCK_KEY)) === this.instanceId) await this.kv.delete(LOCK_KEY);
  }

  private async holdLock(): Promise<boolean> {
    const acquired = await this.kv.set(LOCK_KEY, this.instanceId, {
      ttlSeconds: LOCK_TTL_SECONDS,
      onlyIfAbsent: true,
    });
    if (acquired) return true;
    if ((await this.kv.get(LOCK_KEY)) !== this.instanceId) return false;
    await this.kv.expire(LOCK_KEY, LOCK_TTL_SECONDS);
    return true;
  }

  private async loop(deps: ScriptDeps): Promise<void> {
    const { callTelegram } = telegramBotApiScript(deps);
    const { handleTelegramUpdate } = telegramBotScript(deps, this.earn);
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    while (this.running && !(await this.holdLock())) await sleep(30_000);
    if (!this.running) return;

    // getUpdates is refused while a webhook is registered.
    await callTelegram('deleteWebhook', { drop_pending_updates: false });
    this.logger.log('Telegram bot polling started');

    let offset = 0;
    while (this.running) {
      try {
        if (!(await this.holdLock())) {
          this.logger.warn('Polling lock taken by another instance; pausing');
          await sleep(30_000);
          continue;
        }
        const updates = await callTelegram<TelegramUpdate[]>(
          'getUpdates',
          { offset, timeout: 30, allowed_updates: ALLOWED_UPDATES },
          { timeoutMs: 45_000 },
        );
        for (const update of updates) {
          offset = update.update_id + 1;
          try {
            await handleTelegramUpdate(update);
          } catch (error) {
            this.logger.error(`Telegram update ${update.update_id} failed: ${String(error)}`);
          }
        }
      } catch (error) {
        const waitSeconds =
          error instanceof TelegramApiError && error.retryAfterSeconds
            ? error.retryAfterSeconds
            : 5;
        this.logger.error(
          `Telegram getUpdates failed, retrying in ${waitSeconds}s: ${String(error)}`,
        );
        await sleep(waitSeconds * 1000);
      }
    }
  }
}
