import 'server-only';
import { redirect } from 'next/navigation';
import { getBorrowerSession } from './borrower-session';
import { BORROWER_CONNECT_PATH } from './zones';

export type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The mini-app pages carry `?borrowerId=`; the original pages sent a URL with
 * someone else's (or no) id back to the same page with the session's own id.
 * Returns the session's borrower id once the URL matches it.
 */
export async function sessionBorrowerId(path: string, params: SearchParams): Promise<string> {
  const session = await getBorrowerSession();
  if (!session) redirect(BORROWER_CONNECT_PATH);
  const raw = params.borrowerId;
  const fromUrl = Array.isArray(raw) ? raw[0] : raw;
  if (!fromUrl || String(fromUrl) !== String(session.borrowerId)) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v == null) continue;
      if (Array.isArray(v)) for (const vv of v) sp.append(k, String(vv));
      else sp.set(k, String(v));
    }
    sp.set('borrowerId', String(session.borrowerId));
    redirect(`${path}?${sp.toString()}`);
  }
  return session.borrowerId;
}

export function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
