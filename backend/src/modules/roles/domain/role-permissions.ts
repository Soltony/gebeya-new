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
