/**
 * The session helpers the moved Gebeya handlers call (gebeya/src/lib/session.ts,
 * lib/user.ts, lib/miniapp-auth.ts), answered from the AppCore request
 * principal instead of cookies. Staff and borrower sessions never mix: a
 * borrower request has no staff user, a staff request has no borrower.
 */

export class MiniAppAuthError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface MiniAppAuthContext {
  superAppToken: string;
  borrowerId: string;
  sessionUserId: string | null;
}

/** lib/session.ts getSession() payload, as far as the handlers read it. */
export interface ScriptSession {
  userId?: string;
  sessionId?: string;
  superAppToken?: string;
}

/** Module flags of a role: `{ module: { create, read, update, delete, approve? } }`. */
export type RolePermissions = Record<string, Record<string, boolean | undefined> | undefined>;

/** lib/user.ts getUserFromSession(): the staff user record (no secrets) with role name and flags. */
export interface ScriptUser {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  status: string;
  /** The role's display name, e.g. 'Super Admin'. */
  role: string;
  roleId: string;
  permissions: RolePermissions;
  loanProviderId: string | null;
  providerName?: string;
  branchId: string | null;
  merchantId: string | null;
  passwordChangeRequired: boolean;
  [key: string]: unknown;
}

export interface ScriptSessionApi {
  getSession(options?: { allowRefresh?: boolean }): Promise<ScriptSession | null>;
  getUserFromSession(options?: { allowRefresh?: boolean }): Promise<ScriptUser | null>;
  requireMiniAppAuthContext(): Promise<MiniAppAuthContext>;
  assertBorrowerMatches(
    requestedBorrowerId: string | null | undefined,
    ctx: MiniAppAuthContext,
  ): void;
  isMiniAppBypassEnabled(): boolean;
}

/** Every flag granted: the Super Admin role (or a role stored with the `*` wildcard). */
export const ALL_PERMISSIONS: RolePermissions = new Proxy(
  {},
  {
    get: (_target, key) =>
      typeof key === 'string'
        ? new Proxy({}, { get: (_t, action) => typeof action === 'string' })
        : undefined,
    has: () => true,
  },
);

export function parseRolePermissions(
  roleName: string,
  stored: string | null | undefined,
): RolePermissions {
  if (roleName === 'Super Admin') return ALL_PERMISSIONS;
  try {
    const parsed: unknown = JSON.parse(stored || '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    const flags = parsed as RolePermissions;
    if (flags['*']?.['*'] === true) return ALL_PERMISSIONS;
    return flags;
  } catch {
    return {};
  }
}
