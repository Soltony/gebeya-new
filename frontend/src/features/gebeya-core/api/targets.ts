import { ApiClientError } from '@/shared/errors/api-client-error';
import type { IncomingCall } from './forward';

/**
 * Helpers for the BFF routes whose backend endpoint takes the record id in the
 * path where the original route read it from the query string or the body,
 * or a JSON upload where the original read a multipart form. The messages are
 * the original routes' answers to a missing id.
 */

function badRequest(message: string): ApiClientError {
  return new ApiClientError({ code: 'BAD_REQUEST', message, status: 400 });
}

/** `?name=` of the call, or the original 400 when it is missing. */
export function queryId(call: IncomingCall<unknown>, name: string, message: string): string {
  const value = call.query.get(name);
  if (!value) throw badRequest(message);
  return encodeURIComponent(value);
}

/** A field of the JSON body, or the original 400 when it is missing. */
export function bodyId(call: IncomingCall<unknown>, name: string, message: string): string {
  const value = (call.body as Record<string, unknown> | undefined)?.[name];
  if (typeof value !== 'string' && typeof value !== 'number') throw badRequest(message);
  return encodeURIComponent(String(value));
}

/** The JSON body without the given fields (moved into the path). */
export function bodyWithout(
  call: IncomingCall<unknown>,
  ...names: string[]
): Record<string, unknown> {
  const body = { ...((call.body as Record<string, unknown> | undefined) ?? {}) };
  for (const name of names) delete body[name];
  return body;
}

/** No query string (its fields went into the path). */
export const noQuery = () => new URLSearchParams();

export interface UploadedForm {
  fields: Record<string, string>;
  files: Array<{ field: string; fileName: string; mimeType: string; content: string }>;
}

/** The multipart upload of the call (forward.ts reads it into fields and base64 files). */
export function uploadOf(call: IncomingCall<unknown>): UploadedForm {
  const body = call.body as Partial<UploadedForm> | undefined;
  return { fields: body?.fields ?? {}, files: body?.files ?? [] };
}
