import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Principal } from '#core/application/security/principal.js';
import { ForbiddenError } from '#core/domain/errors/app-error.js';
import { Public } from '#core/presentation/decorators/metadata.decorators.js';
import { AuthorizationService } from '../application/authorization.service.js';
import { BorrowerAccess, RequirePermissions, ShopperAccess } from './authorization.decorators.js';
import { PermissionsGuard } from './permissions.guard.js';

class Endpoints {
  @ShopperAccess()
  shop() {}

  @BorrowerAccess()
  loan() {}

  @RequirePermissions('users:read')
  staff() {}

  @Public()
  open() {}
}

const principal = (roles: string[], permissions: string[] = []): Principal => ({
  userId: 'u1',
  username: 'u1',
  sessionId: 's1',
  roles,
  permissions,
  attributes: {},
  mfaVerified: false,
  authMethod: 'external',
});

const call = (handler: keyof Endpoints, caller?: Principal) =>
  ({
    getHandler: () => Endpoints.prototype[handler],
    getClass: () => Endpoints,
    switchToHttp: () => ({ getRequest: () => ({ principal: caller }) }),
  }) as unknown as ExecutionContext;

describe('PermissionsGuard session kinds', () => {
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const guard = new PermissionsGuard(new Reflector(), new AuthorizationService(audit));
  const shopper = principal(['SHOPPER']);
  const borrower = principal(['BORROWER']);
  const superAdmin = principal(['SUPER_ADMIN'], ['*']);

  it('lets shopper sessions reach the web shop endpoints and nothing else', () => {
    expect(guard.canActivate(call('shop', shopper))).toBe(true);
    expect(() => guard.canActivate(call('loan', shopper))).toThrow(ForbiddenError);
    expect(() => guard.canActivate(call('staff', shopper))).toThrow(ForbiddenError);
  });

  it('keeps borrowers and staff, even with every permission, off the web shop endpoints', () => {
    expect(() => guard.canActivate(call('shop', borrower))).toThrow(ForbiddenError);
    expect(() => guard.canActivate(call('shop', superAdmin))).toThrow(ForbiddenError);
    expect(guard.canActivate(call('loan', borrower))).toBe(true);
    expect(guard.canActivate(call('staff', superAdmin))).toBe(true);
  });

  it('leaves public endpoints open to everyone', () => {
    expect(guard.canActivate(call('open'))).toBe(true);
    expect(guard.canActivate(call('open', shopper))).toBe(true);
  });
});
