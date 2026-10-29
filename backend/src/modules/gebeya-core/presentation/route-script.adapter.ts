import { StreamableFile } from '@nestjs/common';
import type { Request as HttpRequest, Response as HttpResponse } from 'express';
import { AppError } from '#core/domain/errors/app-error.js';
import { ErrorCode } from '#core/domain/errors/error-codes.js';
import { ApiResult } from '#core/presentation/http/api-response.js';
import {
  routeContext,
  type HandlerRequest,
  type HandlerResponse,
  type RouteHandler,
  type RouteMethods,
} from '../application/handler-response.js';
import { gebeyaError } from '../application/gebeya-error.js';

/** A file of a form upload, as the BFF forwards it (base64). */
export interface UploadedFile {
  field: string;
  fileName: string;
  mimeType: string;
  /** base64 */
  content: string;
}

/** Form uploads travel BFF → backend as JSON: the fields plus base64 files. */
export interface FormUpload {
  fields?: Record<string, string>;
  files?: UploadedFile[];
}

/** The downloaded-file DTO of AppCore (the BFF streams it to the browser). */
export interface DownloadDto {
  filename: string;
  contentType: string;
  content: string;
  size: number;
}

/**
 * Headers the moved handlers read from the original caller. Integration
 * callbacks reach the backend through the BFF, which forwards the caller's
 * `Authorization` as `x-forwarded-authorization` (the backend's own
 * Authorization header carries the AppCore session token, never shown to handlers).
 */
const DROPPED = new Set(['authorization', 'cookie', 'content-length', 'host', 'connection']);

function headersOf(req: HttpRequest): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined || DROPPED.has(key) || key.startsWith('x-appcore-')) continue;
    headers.set(key, Array.isArray(value) ? value.join(', ') : value);
  }
  const forwardedAuth = req.headers['x-forwarded-authorization'];
  if (typeof forwardedAuth === 'string') headers.set('authorization', forwardedAuth);
  headers.delete('x-forwarded-authorization');
  // The browser's address and agent, as forwarded by the BFF.
  const ip = req.headers['x-appcore-client-ip'];
  if (typeof ip === 'string' && ip) headers.set('x-forwarded-for', ip);
  const ua = req.headers['x-appcore-client-ua'];
  if (typeof ua === 'string' && ua) headers.set('user-agent', ua);
  return headers;
}

/**
 * The web Request a moved handler reads: same method, query string and body as
 * the original route received (a JSON body as-is, a form upload rebuilt as
 * multipart form data).
 */
export function toHandlerRequest(req: HttpRequest, form?: FormUpload): HandlerRequest {
  const url = `http://gebeya.local${req.originalUrl}`;
  const headers = headersOf(req);
  let body: RequestInit['body'];
  if (form) {
    const data = new FormData();
    for (const [key, value] of Object.entries(form.fields ?? {})) data.append(key, value);
    for (const file of form.files ?? []) {
      data.append(
        file.field,
        new File([Buffer.from(file.content, 'base64')], file.fileName, { type: file.mimeType }),
      );
    }
    body = data;
    headers.delete('content-type');
  } else if (req.method !== 'GET' && req.method !== 'HEAD' && req.body !== undefined) {
    body = JSON.stringify(req.body);
    headers.set('content-type', 'application/json');
  }
  return withNextExtras(new Request(url, { method: req.method, headers, body }), url);
}

/** Adds the NextRequest extras; clones keep them (handlers read `req.clone().json()`). */
function withNextExtras(request: Request, url: string): HandlerRequest {
  const clone = request.clone.bind(request);
  return Object.assign(request, {
    nextUrl: new URL(url),
    cookies: { get: () => undefined },
    clone: () => withNextExtras(clone(), url),
  });
}

function fileNameOf(disposition: string | undefined): string {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '');
  if (star?.[1]) return decodeURIComponent(star[1]);
  return /filename="?([^";]+)"?/i.exec(disposition ?? '')?.[1] ?? 'download';
}

function bytesOf(body: unknown): Buffer {
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(new Uint8Array(body));
  return Buffer.from(typeof body === 'string' ? body : JSON.stringify(body ?? ''), 'utf8');
}

interface ZodIssueLike {
  path?: unknown[];
  message?: string;
}

/** The original `{ error }` / `{ message }` failure bodies → AppCore errors (same status). */
export function toHandlerError(res: HandlerResponse): AppError {
  const body = (res.body ?? {}) as Record<string, unknown>;
  const error = body.error;
  // zod issue lists: `{ error: issues }` or `{ error: 'Invalid request', issues }`
  const issues = Array.isArray(error) ? error : Array.isArray(body.issues) ? body.issues : null;
  if (issues && res.status === 400) {
    return new AppError(ErrorCode.VALIDATION_FAILED, {
      message: typeof error === 'string' ? error : 'The request contains invalid data.',
      details: (issues as ZodIssueLike[]).map((issue) => ({
        field: Array.isArray(issue.path) ? issue.path.map(String).join('.') : '',
        message: String(issue.message ?? 'Invalid value'),
      })),
    });
  }
  const message =
    (typeof error === 'string' && error) ||
    (typeof body.message === 'string' && body.message) ||
    (typeof res.body === 'string' && res.body) ||
    'The request could not be completed.';
  const { error: _error, message: _message, ...rest } = body;
  const details = typeof res.body === 'object' && Object.keys(rest).length > 0 ? rest : undefined;
  return gebeyaError(res.status, message, details);
}

/** A moved handler's answer as the AppCore response: envelope, file DTO or error. */
export function toApiResult(res: HandlerResponse): ApiResult<unknown> {
  if (res.status >= 400) throw toHandlerError(res);
  if (!res.isJson && res.body !== null && res.body !== undefined) {
    const bytes = bytesOf(res.body);
    const file: DownloadDto = {
      filename: fileNameOf(res.headers['content-disposition']),
      contentType: res.headers['content-type'] ?? 'application/octet-stream',
      content: bytes.toString('base64'),
      size: bytes.length,
    };
    return new ApiResult(file, null, undefined, res.status);
  }
  return new ApiResult(res.body ?? null, null, undefined, res.status);
}

/** Runs a moved handler for this request (route params as the original received them). */
export async function runHandler<P extends Record<string, string>>(
  handler: RouteHandler<P>,
  req: HttpRequest,
  params: P,
  form?: FormUpload,
): Promise<ApiResult<unknown>> {
  return toApiResult(await handler(toHandlerRequest(req, form), routeContext(params)));
}

/**
 * Runs a moved integration handler (gateway / bank callbacks) and answers its
 * status and body exactly, without the envelope (the caller is not the BFF UI:
 * the BFF relays the answer to the integration unchanged). Use with @RawResponse().
 * Bytes (item photos) are streamed: Nest answers any other object as JSON.
 */
export async function runRawHandler<P extends Record<string, string>>(
  handler: RouteHandler<P>,
  req: HttpRequest,
  res: HttpResponse,
  params: P,
): Promise<unknown> {
  const answer = await handler(toHandlerRequest(req), routeContext(params));
  res.status(answer.status);
  for (const [key, value] of Object.entries(answer.headers)) {
    if (key !== 'content-length') res.setHeader(key, value);
  }
  const body = answer.body;
  if (body instanceof Uint8Array || body instanceof ArrayBuffer) {
    return new StreamableFile(bytesOf(body));
  }
  return body ?? null;
}

/** Runs the given HTTP method of a moved route file (405 when the original had none). */
export function runMethod<P extends Record<string, string>>(
  routes: RouteMethods<P>,
  method: keyof RouteMethods<P>,
  req: HttpRequest,
  params: P,
  form?: FormUpload,
): Promise<ApiResult<unknown>> {
  const handler = routes[method];
  if (!handler) throw gebeyaError(405, 'Method Not Allowed');
  return runHandler(handler, req, params, form);
}
