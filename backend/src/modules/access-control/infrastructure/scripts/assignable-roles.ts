import {
  holdsRoleFlags,
  isMerchantPortalRole,
  parseStoredPermissions,
} from '#modules/roles/domain/role-permissions.js';

/**
 * Which roles a staff member may hand out, and whose accounts they may manage,
 * on the Gebeya account routes (Branch page, Districts page):
 *
 *  - a Super Admin: any;
 *  - anyone else: only roles whose every flag they hold themselves (the rule
 *    the Roles & permissions and Users pages already apply), so nobody creates
 *    or takes over an account more powerful than their own;
 *  - branch staff acting through the branch permission alone: merchant portal
 *    roles, for the users of their own branch's merchants.
 */

interface Caller {
  role?: string | null;
  permissions?: Record<string, Record<string, boolean | undefined> | undefined>;
}

interface RoleRow {
  name: string;
  permissions: string | null;
}

/** A Super Admin, or a role stored with the `*` wildcard (see parseRolePermissions). */
export const isSuperAdminCaller = (user: Caller): boolean =>
  user.role === 'Super Admin' || user.permissions?.['*']?.['*'] === true;

/** Whether the caller holds every flag of the role. */
export function callerHoldsRole(user: Caller, role: RoleRow): boolean {
  if (isSuperAdminCaller(user)) return true;
  return holdsRoleFlags(
    (module, action) => user.permissions?.[module]?.[action] === true,
    parseStoredPermissions(role.permissions),
    role.name,
  );
}

/** A role with nothing beyond the merchant portal. */
export const isMerchantPortal = (role: RoleRow): boolean =>
  isMerchantPortalRole(parseStoredPermissions(role.permissions), role.name);
