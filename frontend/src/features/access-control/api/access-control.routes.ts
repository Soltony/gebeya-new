import { staffForward } from '@/features/gebeya-core/api/forward';

/**
 * Route handlers for the access-control screens — re-exported by the thin files
 * under app/api. Each answers every method its backend endpoint serves.
 */

/** /api/access-control/users (Gebeya's /api/users; AppCore's user admin owns /api/users). */
export const users = staffForward('/access-control/users');

/** /api/access-control/roles (Gebeya's /api/roles). */
export const roles = staffForward('/access-control/roles');

/** /api/districts/branch-users */
export const branchUsers = staffForward('/access-control/branch-users');

/** /api/utils/pwned-password */
export const pwnedPassword = staffForward('/access-control/pwned-password');

/** /api/auth/user — the signed-in staff member as the Gebeya screens know them. */
export const currentUser = staffForward('/access-control/me');
