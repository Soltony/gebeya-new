import 'server-only';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/features/auth/api/session';
import { appConfig } from '@/infrastructure/config/app.config';
import { backend } from '@/infrastructure/api/backend';
import { isApiClientError } from '@/shared/errors/api-client-error';
import { getBorrowerSession } from './borrower-session';
import { BORROWER_CONNECT_PATH } from './zones';

/**
 * Data of Gebeya's server pages. The original pages queried the database
 * themselves; here they ask the backend endpoint that took over the query,
 * with the session's token. Sign-in, permission and missing-record answers
 * become the usual page outcomes; anything else reaches the error boundary.
 */

type Query = Record<string, string | number | boolean | undefined> | URLSearchParams;

const PAGE_TIMEOUT_MS = 60_000;

async function signIn(): Promise<never> {
  const path = (await headers()).get('x-pathname') ?? appConfig.app.homePath;
  redirect(`${appConfig.app.loginPath}?callbackUrl=${encodeURIComponent(path)}`);
}

function outcome(
  error: unknown,
  onUnauthenticated: () => Promise<never> | never,
): never | Promise<never> {
  if (isApiClientError(error)) {
    if (error.status === 401) return onUnauthenticated();
    if (error.status === 403) redirect('/forbidden');
    if (error.status === 404) notFound();
  }
  throw error;
}

async function staffGet<T>(path: string, query?: Query): Promise<T> {
  const session = await getSession();
  if (!session) return signIn();
  const { data } = await backend()
    .as(session.accessToken)
    .get<T>(path, { query, timeoutMs: PAGE_TIMEOUT_MS, retries: 0 });
  return data;
}

/** GET a backend endpoint as the signed-in staff member. */
export async function staffPageData<T>(path: string, query?: Query): Promise<T> {
  try {
    return await staffGet<T>(path, query);
  } catch (error) {
    return outcome(error, signIn);
  }
}

export type PageAttempt<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

/**
 * staffPageData for pages that show "not found" / refusals inline (as the
 * original pages did): 4xx answers other than 401 / 403 come back as values.
 */
export async function staffPageAttempt<T>(path: string, query?: Query): Promise<PageAttempt<T>> {
  try {
    return { ok: true, data: await staffGet<T>(path, query) };
  } catch (error) {
    if (
      isApiClientError(error) &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 401 &&
      error.status !== 403
    ) {
      return { ok: false, status: error.status, message: error.message };
    }
    return outcome(error, signIn);
  }
}

/** GET a backend endpoint as the mini app's borrower (no session: back to connect). */
export async function borrowerPageData<T>(path: string, query?: Query): Promise<T> {
  const session = await getBorrowerSession();
  if (!session) redirect(BORROWER_CONNECT_PATH);
  try {
    const { data } = await backend()
      .as(session.accessToken)
      .get<T>(path, { query, timeoutMs: PAGE_TIMEOUT_MS, retries: 0 });
    return data;
  } catch (error) {
    return outcome(error, () => redirect(BORROWER_CONNECT_PATH));
  }
}

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * The original server pages handed their client components database records,
 * whose date columns were Date objects; over HTTP they arrive as ISO strings.
 * This turns them back, for pages whose components call Date methods.
 */
export function reviveDates<T>(value: T): T {
  if (typeof value === 'string') return (ISO_DATE_TIME.test(value) ? new Date(value) : value) as T;
  if (Array.isArray(value)) return value.map((v: unknown) => reviveDates(v)) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, reviveDates(v)]),
    ) as T;
  }
  return value;
}
