import type { RouteMethods } from '#modules/gebeya-core/application/handler-response.js';

/**
 * Access control of the original application, moved unchanged
 * (infrastructure/scripts): staff accounts (scoped by provider and branch, no
 * escalation above one's own role, credentials sent by SMS), roles and their
 * module flags, branch staff, the breached-password check.
 */
export interface AccessControlHandlers {
  users: RouteMethods;
  roles: RouteMethods;
  branchUsers: RouteMethods;
  pwnedPassword: RouteMethods;
}
export const ACCESS_CONTROL_HANDLERS = Symbol('AccessControlHandlers');

/** The signed-in staff member as the admin UI reads it (gebeya/src/app/api/auth/user). */
export interface CurrentStaffUser {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  role: string;
  roleId: string;
  providerName?: string;
  /** `{ module: { create, read, update, delete, approve? } }` */
  permissions: Record<string, Record<string, boolean>>;
  loanProviderId: string | null;
  branchId: string | null;
  merchantId: string | null;
  passwordChangeRequired: boolean;
  [key: string]: unknown;
}

export interface CurrentStaffUserQuery {
  find(userId: string): Promise<CurrentStaffUser | null>;
}
export const CURRENT_STAFF_USER = Symbol('CurrentStaffUserQuery');
