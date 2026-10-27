import type { Principal } from '#core/application/security/principal.js';
import { deriveRoleCode } from '#modules/roles/domain/role-permissions.js';
import { entityTypeToPermissionKeys } from '../domain/entity-permissions.js';

/**
 * The signed-in staff member as Gebeya's business rules see them. Built from
 * the AppCore Principal (token claims): the role name, the provider / branch /
 * merchant the account is tied to, and the module flags of the role
 * (`module:action` codes, `*` for Super Admin).
 *
 * The original application checked these on the user record loaded per
 * request; the token carries the same values (refreshed on every token renewal).
 */
export interface GebeyaActor {
  id: string;
  /** Sign-in phone number. */
  phoneNumber: string;
  roleName: string | null;
  isSuperAdmin: boolean;
  loanProviderId: string | null;
  branchId: string | null;
  merchantId: string | null;
  /** Module flag check, e.g. can('reports', 'read'). Super Admin holds every flag. */
  can(module: string, action: string): boolean;
  /** Entity check (gebeya hasPermissionForEntity): the action on ANY module covering the entity. */
  canEntity(entityType: string, action: string): boolean;
  /** Role check by the role's display name, e.g. hasRole('Auditor'). */
  hasRole(...names: string[]): boolean;
}

export function toGebeyaActor(principal: Principal): GebeyaActor {
  const attributes = principal.attributes;
  const codes = new Set(principal.permissions);
  const superUser = codes.has('*') || principal.roles.includes('SUPER_ADMIN');
  const can = (module: string, action: string): boolean =>
    superUser ||
    codes.has(`${module.toLowerCase()}:${action.toLowerCase()}`) ||
    codes.has(`${module.toLowerCase()}:*`);
  return {
    id: principal.userId,
    phoneNumber: principal.username,
    roleName: attributes['roleName'] ?? null,
    isSuperAdmin: superUser,
    loanProviderId: attributes['loanProviderId'] ?? null,
    branchId: attributes['branchCode'] ?? null,
    merchantId: attributes['merchantId'] ?? null,
    can,
    canEntity: (entityType, action) =>
      entityTypeToPermissionKeys(entityType).some((module) => can(module, action)),
    hasRole: (...names) => names.some((name) => principal.roles.includes(deriveRoleCode(name))),
  };
}
