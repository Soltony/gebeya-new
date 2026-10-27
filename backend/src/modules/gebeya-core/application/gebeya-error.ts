import { AppError } from '#core/domain/errors/app-error.js';
import { ErrorCode } from '#core/domain/errors/error-codes.js';

/**
 * The original application answered failures with `{ error: message }` and an
 * HTTP status. This turns the same pair into the AppCore error carrying that
 * status, with the message unchanged (shown to the user by the UI). 5xx
 * messages are replaced by the safe generic text by the global exception filter.
 */
export function gebeyaError(
  status: number,
  message: string,
  details?: Record<string, unknown>,
): AppError {
  const code = codeFor(status);
  return new AppError(code, { message, details });
}

function codeFor(status: number): ErrorCode {
  switch (status) {
    case 400:
      return ErrorCode.BAD_REQUEST;
    case 401:
      return ErrorCode.UNAUTHENTICATED;
    case 403:
      return ErrorCode.FORBIDDEN;
    case 404:
      return ErrorCode.NOT_FOUND;
    case 409:
      return ErrorCode.CONFLICT;
    case 413:
      return ErrorCode.PAYLOAD_TOO_LARGE;
    case 422:
      return ErrorCode.BUSINESS_RULE_VIOLATION;
    case 429:
      return ErrorCode.RATE_LIMITED;
    case 502:
      return ErrorCode.EXTERNAL_SERVICE_ERROR;
    case 503:
      return ErrorCode.SERVICE_UNAVAILABLE;
    case 504:
      return ErrorCode.EXTERNAL_SERVICE_TIMEOUT;
    default:
      return status >= 500 ? ErrorCode.INTERNAL_ERROR : ErrorCode.BAD_REQUEST;
  }
}

/** Shorthands for the statuses the original routes used most. */
export const badRequest = (message: string, details?: Record<string, unknown>) =>
  gebeyaError(400, message, details);
export const forbidden = (message: string) => gebeyaError(403, message);
export const notFound = (message: string) => gebeyaError(404, message);
export const conflict = (message: string, details?: Record<string, unknown>) =>
  gebeyaError(409, message, details);
/** A business rule refused the operation; the message is shown to the user. */
export const refused = (message: string, details?: Record<string, unknown>) =>
  gebeyaError(422, message, details);
