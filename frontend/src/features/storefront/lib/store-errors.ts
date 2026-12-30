import { isApiClientError } from '@/shared/errors/api-client-error';
import { YAGOUT_PAYMENT_OPTION } from '@/shared/gebeya/lib/payment-summary';

type Translate = (key: string, values?: Record<string, string | number>) => string;

const detail = (error: unknown, name: string): unknown =>
  isApiClientError(error) && error.details && !Array.isArray(error.details)
    ? error.details[name]
    : undefined;

/**
 * What the customer is told about a failed web shop call, in their language.
 * Sign-in refusals and transport failures have their own wording; business
 * refusals (stock, availability, payment rules) carry the server's message.
 */
export function storeErrorMessage(error: unknown, t: Translate): string {
  if (!isApiClientError(error)) return t('errors.generic');

  const reason = detail(error, 'reason');
  if (reason === 'EXPIRED') return t('auth.codeExpired');
  if (reason === 'LOCKED') return t('auth.codeLocked');
  if (reason === 'MISMATCH') {
    const left = Number(detail(error, 'attemptsLeft') ?? 0);
    return t('auth.codeWrong', { count: left });
  }

  switch (error.code) {
    case 'NETWORK_ERROR':
    case 'TIMEOUT':
      return t('errors.offline');
    case 'VALIDATION_FAILED':
      return t('errors.invalid');
    case 'RATE_LIMITED': {
      const seconds = Number(detail(error, 'retryAfterSeconds') ?? error.retryAfterSeconds ?? 0);
      return seconds > 0 && seconds < 3600
        ? t('errors.waitSeconds', { seconds })
        : t('errors.rateLimited');
    }
    case 'EXTERNAL_SERVICE_ERROR':
    case 'EXTERNAL_SERVICE_TIMEOUT':
      return t('errors.bank');
    case 'SERVICE_UNAVAILABLE':
      return t('errors.unavailable');
    case 'UNAUTHENTICATED':
    case 'AUTH_SESSION_EXPIRED':
      return t('errors.signInAgain');
    default:
      return error.status >= 500 || !error.message ? t('errors.generic') : error.message;
  }
}

/** storeErrorMessage for starting a payment: names YagoutPay, not the bank, when that is what did not answer. */
export function payErrorMessage(error: unknown, t: Translate, method: string | undefined): string {
  const noAnswer =
    isApiClientError(error) &&
    (error.code === 'EXTERNAL_SERVICE_ERROR' || error.code === 'EXTERNAL_SERVICE_TIMEOUT');
  return noAnswer && method === YAGOUT_PAYMENT_OPTION.id
    ? t('errors.yagout')
    : storeErrorMessage(error, t);
}

/** Seconds until another code may be requested, when the server said so. */
export function retryAfter(error: unknown): number | null {
  const seconds = Number(detail(error, 'retryAfterSeconds'));
  return Number.isFinite(seconds) && seconds > 0 && seconds < 3600 ? seconds : null;
}

export const isSignedOut = (error: unknown): boolean =>
  isApiClientError(error) && (error.status === 401 || error.endsSession);
