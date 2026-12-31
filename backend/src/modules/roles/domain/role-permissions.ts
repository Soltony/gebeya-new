import { compareCodeUnits } from '#core/domain/strings.js';

/**
 * Gebeya stores a role's permissions as JSON in `Role.permissions`:
 *
 *   { "reports": { "create": false, "read": true, "update": false, "delete": false }, … }
 *
 * AppCore works with permission codes (`<resource>:<action>[:<scope>]`). The two
 * forms map one to one — `reports.read = true` ⇄ `reports:read` — so roles keep
 * their stored format (the original application reads the same rows) while the
 * framework sees codes. A scoped code such as `users:read:own` is stored as
 * `{ "users": { "read:own": true } }`.
 *
 * Pure functions, no framework imports (domain layer).
 */

export type StoredPermissions = Record<string, Record<string, boolean>>;

/** The super-user role: every permission, whatever its JSON says. */
export const SUPER_ADMIN_ROLE_NAME = 'Super Admin';
export const SUPER_ADMIN_ROLE_CODE = 'SUPER_ADMIN';

const CODE = /^(\*|[a-z][a-z0-9-]*:(\*|[a-z][a-z0-9-]*)(:[a-z][a-z0-9-]*)?)$/;

/** Parses the stored JSON; malformed text yields no permissions (fail closed). */
export function parseStoredPermissions(json: string | null | undefined): StoredPermissions {
  if (!json) return {};
  try {
    const value: unknown = JSON.parse(json);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const out: StoredPermissions = {};
    for (const [module, actions] of Object.entries(value as Record<string, unknown>)) {
      if (!actions || typeof actions !== 'object' || Array.isArray(actions)) continue;
      out[module] = {};
      for (const [action, granted] of Object.entries(actions)) {
        out[module][action] = granted === true;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Stored JSON → sorted permission codes. */
export function storedToCodes(stored: StoredPermissions, roleName?: string): string[] {
  if (roleName?.trim() === SUPER_ADMIN_ROLE_NAME || stored['*']?.['*']) return ['*'];
  const codes = new Set<string>();
  for (const [module, actions] of Object.entries(stored)) {
    for (const [action, granted] of Object.entries(actions)) {
      if (!granted) continue;
      const code = `${module.toLowerCase()}:${action.toLowerCase()}`;
      if (CODE.test(code)) codes.add(code);
    }
  }
  return [...codes].sort(compareCodeUnits);
}

/**
 * Permission codes → stored JSON. Every module of `catalogueModules` is written
 * with all four CRUD flags (false unless granted), exactly as the original
 * access-control screen saves roles, so the original application reads the same
 * shape. `*` grants every listed module and action.
 */
export function codesToStored(
  codes: readonly string[],
  catalogueModules: readonly string[],
): StoredPermissions {
  const stored: StoredPermissions = {};
  const superUser = codes.includes('*');
  for (const module of catalogueModules) {
    stored[module] = {
      create: superUser,
      read: superUser,
      update: superUser,
      delete: superUser,
    };
  }
  if (superUser) {
    stored['*'] = { '*': true };
    return stored;
  }
  for (const code of codes) {
    const [module, action, scope] = code.split(':');
    if (!module || !action) continue;
    const key = scope ? `${action}:${scope}` : action;
    stored[module] = { ...(stored[module] ?? {}), [key]: true };
  }
  return stored;
}

/** Roles the original application depends on by name: never deleted or renamed. */
export const CORE_ROLE_NAMES: readonly string[] = [SUPER_ADMIN_ROLE_NAME, 'Admin', 'Loan Provider'];

/** Only a Super Admin assigns these roles (original /api/users). */
export const PRIVILEGED_ROLE_NAMES: readonly string[] = [SUPER_ADMIN_ROLE_NAME, 'Admin'];

/**
 * Role names that carry privileges of their own, whatever flags the role
 * stores: Super Admin (everything), Admin (every provider on the dashboard)
 * and Auditor (audit details). Only a Super Admin creates a role with one of
 * these names (or a code derived from one), or renames a role to one, so
 * nobody grants through a name what they could not grant through flags.
 */
export const RESERVED_ROLE_NAMES: readonly string[] = [SUPER_ADMIN_ROLE_NAME, 'Admin', 'Auditor'];

/** Whether a role name or code is one of the reserved roles (case and spacing ignored). */
export function isReservedRole(name: string | null | undefined, code?: string | null): boolean {
  const reserved = RESERVED_ROLE_NAMES.map((n) => deriveRoleCode(n));
  return (
    (!!name && reserved.includes(deriveRoleCode(name))) ||
    (!!code && reserved.includes(code.trim().toUpperCase()))
  );
}

/** Granted `module.action` flags of a stored role (`*` when it is the super-user role). */
export function grantedFlags(stored: StoredPermissions, roleName?: string | null): string[] {
  if (roleName?.trim() === SUPER_ADMIN_ROLE_NAME || stored['*']?.['*']) return ['*'];
  const out: string[] = [];
  for (const [module, actions] of Object.entries(stored)) {
    for (const [action, granted] of Object.entries(actions)) {
      if (granted) out.push(`${module}.${action}`);
    }
  }
  return out;
}

/**
 * What a merchant's own staff may hold: the merchant portal (their items,
 * discounts, orders, stock and dashboard) and a view of their discount
 * settlements and payouts. A role with nothing beyond this is a "merchant portal role":
 * branch staff may give it to the users of their branch's merchants, and
 * merchant self-registration may give it to an approved applicant.
 */
const MERCHANT_PORTAL_FLAGS: Record<string, readonly string[]> = {
  merchants: ['create', 'read', 'update', 'delete'],
  'merchant-dashboard': ['create', 'read', 'update', 'delete'],
  'discount-settlements': ['read'],
  'merchant-payouts': ['read'],
};

export function isMerchantPortalRole(stored: StoredPermissions, roleName?: string | null): boolean {
  const flags = grantedFlags(stored, roleName);
  if (flags.includes('*') || isReservedRole(roleName)) return false;
  return flags.every((flag) => {
    const [module, action] = flag.split('.');
    return !!module && !!action && (MERCHANT_PORTAL_FLAGS[module] ?? []).includes(action);
  });
}

/**
 * Whether someone holding `held` flags holds every flag of a stored role,
 * i.e. may give that role to an account or manage an account that has it.
 * The super-user role is held by nobody but a super user.
 */
export function holdsRoleFlags(
  held: (module: string, action: string) => boolean,
  stored: StoredPermissions,
  roleName?: string | null,
): boolean {
  const flags = grantedFlags(stored, roleName);
  if (flags.includes('*')) return false;
  return flags.every((flag) => {
    const [module, action] = flag.split('.');
    return !!module && !!action && held(module, action);
  });
}

const ACCESS_CONTROL = 'access-control';

/** User administration codes each Access Control flag opens. */
const ACCESS_CONTROL_USER_ACTIONS: Record<string, readonly string[]> = {
  create: ['create'],
  read: ['read'],
  update: ['update', 'reset-password'],
  delete: ['delete', 'restore'],
};

/**
 * Gebeya's Access Control screen was merged into AppCore's Users and Roles &
 * permissions pages. A role's `access-control` flags open them, so existing
 * roles keep their meaning without a data change:
 *
 *   access-control:<action>  ⇒  roles:<action>  and  users:<action>
 *   access-control:update    ⇒  users:reset-password
 *   access-control:delete    ⇒  users:restore
 *
 * As in the original /api/users, staff tied to a loan provider manage only
 * their provider's accounts and unassigned ones: their user codes carry the
 * `provider` and `unassigned` scopes. Derived codes are never stored.
 */
export function withAccessControlGrants(
  codes: readonly string[],
  loanProviderId: string | null,
): string[] {
  if (codes.includes('*')) return [...codes];
  const out = new Set(codes);
  for (const [flag, userActions] of Object.entries(ACCESS_CONTROL_USER_ACTIONS)) {
    if (!codes.includes(`${ACCESS_CONTROL}:${flag}`) && !codes.includes(`${ACCESS_CONTROL}:*`))
      continue;
    out.add(`roles:${flag}`);
    for (const action of userActions) {
      if (loanProviderId) {
        out.add(`users:${action}:provider`);
        out.add(`users:${action}:unassigned`);
      } else {
        out.add(`users:${action}`);
      }
    }
  }
  return [...out].sort(compareCodeUnits);
}

/** The role the original audit screen trusted with every detail (with Super Admin). */
export const AUDITOR_ROLE_NAME = 'Auditor';

/** Seeing an audit record's details, IP address and device (not only who did what, when). */
export const AUDIT_DETAILS_PERMISSION = 'audit:read-details';

/**
 * Gebeya's Audit Logs screen was merged into Governance › Audit. As the
 * original /api/audit-logs: the `audit-logs` read flag opens it, and so does
 * the Auditor role, which (with Super Admin) also sees the details. Derived
 * codes are never stored.
 */
export function withAuditGrants(codes: readonly string[], roleName: string | null): string[] {
  if (codes.includes('*')) return [...codes];
  const out = new Set(codes);
  if (codes.includes('audit-logs:read') || codes.includes('audit-logs:*')) out.add('audit:read');
  if (roleName?.trim() === AUDITOR_ROLE_NAME) {
    out.add('audit:read');
    out.add(AUDIT_DETAILS_PERMISSION);
  }
  return [...out].sort(compareCodeUnits);
}

/** An account's effective codes: its role's flags plus what they open on AppCore pages. */
export function withGebeyaGrants(
  codes: readonly string[],
  account: { loanProviderId: string | null; roleName: string | null },
): string[] {
  return withAuditGrants(withAccessControlGrants(codes, account.loanProviderId), account.roleName);
}

/**
 * Stable role code from a role name ("Loan Provider" → LOAN_PROVIDER), used for
 * roles that have no stored code (created by the original application).
 */
export function deriveRoleCode(name: string): string {
  const code = name
    .trim()
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64)
    .replace(/_+$/g, '');
  if (!code) return 'ROLE';
  return /^[A-Z]/.test(code) ? code : `R_${code}`.slice(0, 64);
}

/** Role code as the domain sees it (roles created by the original application store none). */
export const roleCodeOf = (role: { code: string | null; name: string }): string =>
  role.code ?? deriveRoleCode(role.name);
