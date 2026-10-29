import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'appcore:permissions';
export const ANY_PERMISSION_KEY = 'appcore:anyPermission';
export const ROLES_KEY = 'appcore:roles';
export const AUTHENTICATED_ONLY_KEY = 'appcore:authenticatedOnly';

/** Caller must hold ALL permissions (in any scope; scoped ones are enforced in the use case). */
export const RequirePermissions = (...permissions: string[]): MethodDecorator & ClassDecorator =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/** Caller must hold AT LEAST ONE of the permissions. */
export const RequireAnyPermission = (...permissions: string[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ANY_PERMISSION_KEY, permissions);

/** Caller must have at least one of the roles. */
export const RequireRoles = (...roles: string[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);

/**
 * Any authenticated STAFF user may call the endpoint (e.g. "my profile", "logout").
 * Explicit on purpose: endpoints WITHOUT authorization metadata are denied.
 */
export const AuthenticatedOnly = (): MethodDecorator & ClassDecorator =>
  SetMetadata(AUTHENTICATED_ONLY_KEY, true);

export const BORROWER_ACCESS_KEY = 'appcore:borrowerAccess';
export { BORROWER_ROLE } from '../domain/permission-catalogue.js';

/**
 * Borrower-facing endpoint (mini app): ONLY borrower sessions may call it, and
 * borrower sessions may call nothing else. The use case scopes every read and
 * write to the borrower in the session.
 */
export const BorrowerAccess = (): MethodDecorator & ClassDecorator =>
  SetMetadata(BORROWER_ACCESS_KEY, true);

export const SHOPPER_ACCESS_KEY = 'appcore:shopperAccess';
export { SHOPPER_ROLE } from '../domain/permission-catalogue.js';

/**
 * Web shop endpoint: ONLY shopper sessions (a phone verified by a one-time
 * code) may call it, and shopper sessions may call nothing else — not even the
 * borrower endpoints, which need the super app's stronger identity.
 */
export const ShopperAccess = (): MethodDecorator & ClassDecorator =>
  SetMetadata(SHOPPER_ACCESS_KEY, true);
