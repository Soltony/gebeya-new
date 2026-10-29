import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ExternalApiClient } from '#core/application/ports/external-api.port.js';
import type { SmsSender, SmsSendResult } from '#core/application/ports/sms.port.js';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { ExternalApiClientFactory } from '#core/infrastructure/external-api/external-api.factory.js';
import { formatSmsPhone } from '../domain/sms-message.js';

const mask = (phone: string): string => `••••${phone.replace(/\D/g, '').slice(-4)}`;

/**
 * The bank's SMS gateway (SMS_URL): form-encoded POST with `to` and `text`
 * (moved from gebeya/src/lib/sms.ts). Without SMS_URL nothing is sent and the
 * result says so, as before. Message texts and one-time codes are never logged,
 * except under the development SMS bypass (ALLOW_SMS_BYPASS, refused in
 * production): then nothing is sent, even with SMS_URL set, and each message
 * is written to the log in full so its codes and passwords can be used.
 */
@Injectable()
export class HttpSmsGateway implements SmsSender {
  private readonly logger = new Logger('SmsGateway');
  private readonly client: ExternalApiClient | null;
  private readonly bypass: boolean;

  constructor(@Inject(APP_CONFIG) config: AppConfig, factory: ExternalApiClientFactory) {
    const url = config.gebeya.smsUrl;
    this.bypass = config.gebeya.smsBypass;
    this.client = url
      ? factory.create({
          name: 'sms-gateway',
          baseUrl: url,
          timeoutMs: 15_000,
          defaultHeaders: { accept: '*/*' },
        })
      : null;
  }

  async send(
    to: string,
    text: string,
    logMetadata: Record<string, unknown> = {},
  ): Promise<SmsSendResult> {
    const { otp: _otp, ...safeMetadata } = logMetadata;
    if (this.bypass) {
      // DEV ONLY (ALLOW_SMS_BYPASS): the message is shown in the log instead of being sent.
      this.logger.warn({ to: mask(to), ...safeMetadata }, `[DEV SMS] not sent: ${text}`);
      return { ok: true, bypassed: true };
    }
    if (!this.client) {
      this.logger.error('[sms] SMS_URL env var not set');
      return { ok: false, error: 'SMS_URL env var not set' };
    }
    try {
      const res = await this.client.request<unknown>({
        method: 'POST',
        path: '',
        form: { to: formatSmsPhone(to), text },
        throwOnHttpError: false,
      });
      const body = res.text;
      if (res.status < 200 || res.status >= 300) {
        this.logger.error({ to: mask(to), status: res.status, ...safeMetadata }, '[sms] send failed');
        return { ok: false, status: res.status, body };
      }
      this.logger.log({ to: mask(to), status: res.status, ...safeMetadata }, '[sms] sent');
      return { ok: true, status: res.status, body };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.error({ to: mask(to), error, ...safeMetadata }, '[sms] exception sending');
      return { ok: false, error };
    }
  }
}
