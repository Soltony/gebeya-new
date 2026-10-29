import { NextResponse } from 'next/server';
import {
  apiRoute,
  bffRoute,
  type ApiResult,
  type BaseContext,
  type RouteHandler,
} from '@/features/auth/api/api-route';
import { getSession } from '@/features/auth/api/session';
import type { AccessRequirement } from '@/features/auth/permissions';
import type {
  BackendRequest,
  BackendResult,
  HttpMethod,
} from '@/infrastructure/api/backend-client';
import { backend } from '@/infrastructure/api/backend';
import { ApiClientError } from '@/shared/errors/api-client-error';
import { getBorrowerSession } from './borrower-session';
import { selfAuthenticated } from './relay';

/**
 * BFF routes for the Gebeya screens: each keeps the original `/api/...` URL
 * the screen calls and forwards to the backend endpoint that took over the
 * original route handler. The query string and body travel unchanged (a
 * multipart upload as the backend's JSON form upload); the answer goes back
 * in the standard envelope (bffFetch hands the screen its original body), and
 * a file answer is streamed as the file.
 */

/** The incoming call, as a target function sees it. */
export interface IncomingCall<P> {
  method: HttpMethod;
  params: P;
  query: URLSearchParams;
  /** Parsed JSON body, or the form upload (undefined without a body). */
  body: unknown;
}

/** Where a call goes; fields left out keep the incoming method, query and body. */
export interface ForwardTarget {
  path: string;
  method?: HttpMethod;
  query?: URLSearchParams;
  body?: unknown;
}

export type ForwardSpec<P> = string | ((call: IncomingCall<P>) => string | ForwardTarget);

export interface ForwardOptions {
  /** Slow operations (bank calls, large reports). Default 120 s. */
  timeoutMs?: number;
  /** Request headers passed through to the backend (the handler reads them). */
  passHeaders?: string[];
}

/** A file of a form upload (base64), as the backend reads it. */
interface UploadedFile {
  field: string;
  fileName: string;
  mimeType: string;
  content: string;
}

interface FormUpload {
  fields: Record<string, string>;
  files: UploadedFile[];
}

interface DownloadDto {
  filename: string;
  contentType: string;
  content: string;
  size: number;
}

const DEFAULT_TIMEOUT_MS = 120_000;

export type Caller = {
  request<T>(req: Omit<BackendRequest, 'accessToken'>): Promise<BackendResult<T>>;
};

/** Marks a body read from a multipart upload. */
const FORM = Symbol('form-upload');

function isFormUpload(body: unknown): body is FormUpload {
  return typeof body === 'object' && body !== null && (body as { [FORM]?: true })[FORM] === true;
}

async function formUpload(form: FormData): Promise<FormUpload> {
  const upload: FormUpload & { [FORM]: true } = { fields: {}, files: [], [FORM]: true };
  for (const [field, value] of form.entries()) {
    if (typeof value === 'string') {
      upload.fields[field] = value;
    } else {
      upload.files.push({
        field,
        fileName: value.name,
        mimeType: value.type || 'application/octet-stream',
        content: Buffer.from(await value.arrayBuffer()).toString('base64'),
      });
    }
  }
  return upload;
}

/** The request body: JSON (as the original handlers parsed it) or a multipart upload. */
async function readBody(req: Request): Promise<unknown> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  if ((req.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    return formUpload(await req.formData());
  }
  const text = await req.text();
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiClientError({
      code: 'BAD_REQUEST',
      message: 'Invalid JSON body',
      status: 400,
    });
  }
}

function isDownload(value: unknown): value is DownloadDto {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    Object.keys(v).length === 4 &&
    typeof v.filename === 'string' &&
    typeof v.contentType === 'string' &&
    typeof v.content === 'string' &&
    typeof v.size === 'number'
  );
}

function downloadResponse(file: DownloadDto, correlationId: string): NextResponse {
  const name = file.filename.replace(/["\r\n]/g, '');
  return new NextResponse(Buffer.from(file.content, 'base64'), {
    headers: {
      'content-type': file.contentType,
      'content-disposition': `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'cache-control': 'no-store',
      'x-correlation-id': correlationId,
    },
  });
}

function passedHeaders(req: Request, names: string[] = []): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of names) {
    const value = req.headers.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}

/** Forwards the incoming call with `api`: a session's client, or the service identity. */
export async function forward<P>(
  api: Caller,
  base: BaseContext<P>,
  spec: ForwardSpec<P>,
  options: ForwardOptions,
): Promise<ApiResult<unknown> | NextResponse> {
  const url = new URL(base.req.url);
  const method = base.req.method.toUpperCase() as HttpMethod;
  const body = await readBody(base.req);
  const call: IncomingCall<P> = { method, params: base.params, query: url.searchParams, body };
  const resolved = typeof spec === 'string' ? spec : spec(call);
  const target: ForwardTarget = typeof resolved === 'string' ? { path: resolved } : resolved;
  const outgoing = 'body' in target ? target.body : body;

  const result = await api.request<unknown>({
    method: target.method ?? method,
    path: target.path,
    query: target.query ?? url.searchParams,
    body: isFormUpload(outgoing) ? { fields: outgoing.fields, files: outgoing.files } : outgoing,
    headers: passedHeaders(base.req, options.passHeaders),
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    retries: 0,
  });
  if (isDownload(result.data)) return downloadResponse(result.data, result.correlationId);
  return { data: result.data, status: result.status };
}

/** A staff screen's call, with the signed-in staff member's session. */
export function staffForward<P = Record<string, string>>(
  spec: ForwardSpec<P>,
  options: ForwardOptions & { requires?: AccessRequirement } = {},
): RouteHandler<P> {
  return apiRoute<unknown, P>({ requires: options.requires }, (ctx) =>
    forward(ctx.api, ctx, spec, options),
  );
}

export function notAuthenticated(): ApiClientError {
  return new ApiClientError({ code: 'UNAUTHENTICATED', message: 'Not authenticated', status: 401 });
}

/**
 * The session a handler needs, declared on it: proxy.ts lets requests through
 * by URL (zones.ts), and zones.spec.ts checks each route's URL is in its zone.
 */
export function inZone<H extends object>(handler: H, zone: 'borrower' | 'either' | 'shopper'): H {
  return Object.assign(handler, { gebeyaZone: zone });
}

/** A mini-app screen's call, with the borrower session (see borrower-session.ts). */
export function borrowerForward<P = Record<string, string>>(
  spec: ForwardSpec<P>,
  options: ForwardOptions = {},
): RouteHandler<P> {
  return inZone(
    bffRoute<unknown, P>(async (base) => {
      const borrower = await getBorrowerSession();
      if (!borrower) throw notAuthenticated();
      return forward(backend().as(borrower.accessToken), base, spec, options);
    }),
    'borrower',
  );
}

/**
 * A URL both kinds of screens call (the shop item the admin item page
 * previews): staff sessions go to `staff`, borrower sessions to `borrower`.
 */
export function sessionForward<P = Record<string, string>>(
  targets: { staff: ForwardSpec<P>; borrower: ForwardSpec<P> },
  options: ForwardOptions = {},
): RouteHandler<P> {
  return inZone(
    bffRoute<unknown, P>(async (base) => {
      const staff = await getSession();
      if (staff) return forward(backend().as(staff.accessToken), base, targets.staff, options);
      const borrower = await getBorrowerSession();
      if (borrower)
        return forward(backend().as(borrower.accessToken), base, targets.borrower, options);
      throw notAuthenticated();
    }),
    'either',
  );
}

/**
 * The Telegram Mini App: every call is authenticated by Telegram's signed
 * initData header (checked by the backend), not by a cookie — so no session
 * and no CSRF token (Telegram Web frames the app cross-site, without cookies).
 */
export function telegramForward<P = Record<string, string>>(
  spec: ForwardSpec<P>,
  options: ForwardOptions = {},
): RouteHandler<P> {
  const passHeaders = ['x-telegram-init-data', ...(options.passHeaders ?? [])];
  return selfAuthenticated(
    bffRoute<unknown, P>(
      async (base) => {
        const headers = passedHeaders(base.req, passHeaders);
        const authorization = base.req.headers.get('authorization');
        if (authorization) headers['x-forwarded-authorization'] = authorization;
        const api: Caller = {
          request: (req) => backend().request({ ...req, headers: { ...req.headers, ...headers } }),
        };
        return forward(api, base, spec, { ...options, passHeaders: [] });
      },
      { csrf: false },
    ),
  );
}
