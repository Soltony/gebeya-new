import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  ExternalApiClient,
  ExternalResponse,
} from '#core/application/ports/external-api.port.js';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { ExternalApiClientFactory } from '#core/infrastructure/external-api/external-api.factory.js';
import { gebeyaError } from '#modules/gebeya-core/application/gebeya-error.js';
import type { SuperAppIdentity } from '../application/super-app.port.js';

function snippet(text: string, maxLen = 300): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return normalized.slice(0, maxLen) + '…';
}

/** The failure message of gebeya/src/app/api/auth/connect/route.ts for a non-2xx answer. */
function upstreamErrorMessage(status: number, rawBody: string, contentType: string): string {
  let errorMessage = `Token validation failed (status ${status}).`;
  try {
    const maybeJson = JSON.parse(rawBody || '{}') as { message?: unknown };
    if (maybeJson?.message && typeof maybeJson.message === 'string') {
      errorMessage = maybeJson.message;
    } else if (rawBody) {
      errorMessage = `${errorMessage} Upstream response: ${snippet(rawBody)}`;
    }
  } catch {
    if (rawBody) {
      errorMessage = `${errorMessage} Upstream response: ${snippet(rawBody)}`;
    } else if (contentType) {
      errorMessage = `${errorMessage} Upstream content-type: ${contentType}`;
    }
  }
  return errorMessage;
}

/** GET TOKEN_VALIDATION_API_URL with the borrower's bearer token; `phone` identifies them. */
@Injectable()
export class HttpSuperAppIdentity implements SuperAppIdentity {
  private readonly logger = new Logger('SuperAppIdentity');
  private readonly client: ExternalApiClient | null;

  constructor(@Inject(APP_CONFIG) config: AppConfig, factory: ExternalApiClientFactory) {
    const url = config.gebeya.tokenValidationUrl;
    this.client = url
      ? factory.create({ name: 'superapp-token-validation', baseUrl: url, timeoutMs: 15_000 })
      : null;
  }

  async verify(authorization: string): Promise<{ phone: string }> {
    if (!this.client) {
      throw gebeyaError(500, 'The token validation URL is not configured on the server.');
    }
    const requestId = `${Date.now()}-${randomBytes(3).toString('hex')}`;

    let res: ExternalResponse<unknown>;
    try {
      res = await this.client.request<unknown>({
        method: 'GET',
        path: '',
        headers: { Authorization: authorization, Accept: 'application/json' },
        throwOnHttpError: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(
        { requestId, message, tokenLength: authorization.length - 7 },
        '[auth/connect] token validation request failed',
      );
      throw gebeyaError(502, `Token validation request failed: ${message}`);
    }

    if (res.status < 200 || res.status >= 300) {
      const contentType = res.headers['content-type'] || '';
      const wwwAuthenticate = res.headers['www-authenticate'] || '';
      const rawBody = res.text || '';
      this.logger.log(
        {
          requestId,
          upstreamStatus: res.status,
          upstreamContentType: contentType,
          upstreamWwwAuthenticate: wwwAuthenticate || undefined,
          upstreamBodySnippet: rawBody ? snippet(rawBody, 1200) : undefined,
        },
        '[auth/connect] token validation response',
      );
      throw gebeyaError(res.status, upstreamErrorMessage(res.status, rawBody, contentType), {
        upstreamStatus: res.status,
        upstreamContentType: contentType,
        upstreamWwwAuthenticate: wwwAuthenticate || undefined,
        upstreamBodySnippet: rawBody ? snippet(rawBody, 1200) : undefined,
      });
    }

    const responseData = (typeof res.data === 'object' ? res.data : JSON.parse(res.text)) as {
      phone?: unknown;
    } | null;
    const phone = responseData?.phone;
    this.logger.log({ requestId, phonePresent: Boolean(phone) }, '[auth/connect] token validated');
    if (!phone) throw gebeyaError(400, 'Phone number not found in validation response.');
    return { phone: typeof phone === 'string' ? phone : JSON.stringify(phone) };
  }
}
