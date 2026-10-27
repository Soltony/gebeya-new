import { Injectable } from '@nestjs/common';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { telegramNotificationsScript } from '#modules/telegram/infrastructure/scripts/notifications.script.js';
import type { NibPushHandlers, NibPushReconciler } from '../application/nib-push.ports.js';
import { nibPushCallbackRoute } from './scripts/nib-push-callback.route.js';
import { nibPushPublicKeyRoute } from './scripts/nib-push-public-key.route.js';
import { pushPaymentsScript } from './scripts/push-payments.script.js';

/** The moved NIB push route handlers, bound to this backend. */
@Injectable()
export class ScriptNibPushHandlers implements NibPushHandlers {
  readonly callback: RouteHandler;
  readonly publicKey: RouteHandler;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('NibPush');
    this.callback = nibPushCallbackRoute(deps).POST;
    this.publicKey = nibPushPublicKeyRoute(deps).GET;
  }
}

/** The worker's nib-push-reconcile task (gebeya/src/worker.ts runNibPushReconcileOnce). */
@Injectable()
export class ScriptNibPushReconciler implements NibPushReconciler {
  private readonly push: ReturnType<typeof pushPaymentsScript>;
  private readonly telegram: ReturnType<typeof telegramNotificationsScript>;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('NibPushReconcile');
    this.push = pushPaymentsScript(deps);
    this.telegram = telegramNotificationsScript(deps);
  }

  async reconcileOnce() {
    const { scanned, transitions } = await this.push.reconcilePushPaymentsOnce();
    for (const transition of transitions) {
      await this.telegram.notifyTelegramPaymentUpdate(transition);
    }
    const byStatus = transitions.reduce<Record<string, number>>(
      (acc, t) => ({ ...acc, [t.to]: (acc[t.to] ?? 0) + 1 }),
      {},
    );
    return { scanned, changed: transitions.length, byStatus };
  }
}
