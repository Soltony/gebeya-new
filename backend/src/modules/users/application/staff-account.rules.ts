import type { Principal } from '#core/application/security/principal.js';
import { ForbiddenError, ValidationError } from '#core/domain/errors/app-error.js';
import { PRIVILEGED_ROLE_NAMES } from '#modules/roles/domain/role-permissions.js';
import type { User } from '../domain/user.entity.js';
import type { RoleSummary, UserRepository } from '../domain/user.repository.js';

/**
 * Gebeya's account rules from the original Access Control (/api/users), kept
 * by AppCore's user administration that replaced it:
 *
 *  - only a Super Admin assigns the Super Admin or Admin role;
 *  - staff tied to a loan provider attach accounts to their own provider only;
 *  - branch staff attach accounts to merchants of their own branch only;
 *  - only a Super Admin manages a Super Admin account (the original guarded
 *    deletion only; editing one let a provider admin take the account over).
 */

export const isSuperUser = (principal: Principal): boolean => principal.permissions.includes('*');

export function assertAssignableRoles(
  principal: Principal,
  roles: readonly RoleSummary[],
  verb: 'create' | 'assign',
): void {
  if (isSuperUser(principal)) return;
  if (roles.some((r) => PRIVILEGED_ROLE_NAMES.includes(r.name.trim()))) {
    throw new ForbiddenError(
      verb === 'create'
        ? 'You cannot create a user with a higher-privileged role.'
        : 'You cannot assign a higher-privileged role.',
    );
  }
}

export function assertProviderAssignable(
  principal: Principal,
  loanProviderId: string | null | undefined,
  verb: 'create' | 'assign',
): void {
  if (!loanProviderId || isSuperUser(principal)) return;
  if (loanProviderId !== principal.attributes['loanProviderId']) {
    throw new ForbiddenError(
      verb === 'create'
        ? 'You can only create users for your own provider.'
        : 'You can only assign users to your own provider.',
    );
  }
}

export function assertManageable(principal: Principal, user: User): void {
  if (!isSuperUser(principal) && user.permissions.includes('*')) {
    throw new ForbiddenError('Only a Super Admin can manage a Super Admin account.');
  }
}

/** The phone number is the sign-in name: a different `username` would be lost. */
export function assertSignInIsPhone(
  username: string,
  phoneNumber: string | null | undefined,
): void {
  if (phoneNumber && phoneNumber.trim() !== username.trim()) {
    throw new ValidationError([
      {
        field: 'phoneNumber',
        message: 'The phone number is the sign-in name: use it as the username.',
      },
    ]);
  }
}

/**
 * The loan provider, merchant and branch an account is tied to must exist; a
 * branch-scoped administrator only picks merchants of their own branch.
 */
export async function assertAffiliations(
  users: UserRepository,
  principal: Principal,
  changes: {
    loanProviderId?: string | null;
    merchantId?: string | null;
    branchCode?: string | null;
  },
): Promise<void> {
  if (changes.loanProviderId && !(await users.loanProviderExists(changes.loanProviderId))) {
    throw new ValidationError([{ field: 'loanProviderId', message: 'Unknown loan provider.' }]);
  }
  if (changes.branchCode && !(await users.branchExists(changes.branchCode))) {
    throw new ValidationError([{ field: 'branchCode', message: 'Unknown branch.' }]);
  }
  if (changes.merchantId) {
    const merchant = await users.findMerchant(changes.merchantId);
    if (!merchant) {
      throw new ValidationError([{ field: 'merchantId', message: 'Unknown merchant.' }]);
    }
    const ownBranch = principal.attributes['branchCode'];
    if (!isSuperUser(principal) && ownBranch && merchant.branchId !== ownBranch) {
      throw new ForbiddenError('You can only create users for merchants in your branch.');
    }
  }
}
