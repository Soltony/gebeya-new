import { Injectable, Logger, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthenticationError, ForbiddenError } from '#core/domain/errors/app-error.js';
import { IS_PUBLIC_KEY } from '#core/presentation/decorators/metadata.decorators.js';
import { AuthorizationService } from '../application/authorization.service.js';
import {
  ANY_PERMISSION_KEY,
  AUTHENTICATED_ONLY_KEY,
  BORROWER_ACCESS_KEY,
  BORROWER_ROLE,
  PERMISSIONS_KEY,
  ROLES_KEY,
  SHOPPER_ACCESS_KEY,
  SHOPPER_ROLE,
} from './authorization.decorators.js';

/**
 * Global guard: every endpoint enforces its permission requirement BEFORE the
 * handler runs. Secure by default — an authenticated endpoint that declares no
 * requirement (@RequirePermissions / @RequireAnyPermission / @RequireRoles /
 * @AuthenticatedOnly) is denied.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly logger = new Logger(PermissionsGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly authz: AuthorizationService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const principal = context.switchToHttp().getRequest<Request>().principal;
    if (!principal) throw new AuthenticationError();

    // Shoppers, borrowers and staff never share endpoints.
    const shopperEndpoint = this.reflector.getAllAndOverride<boolean>(SHOPPER_ACCESS_KEY, targets);
    const isShopper = principal.roles.includes(SHOPPER_ROLE);
    if (shopperEndpoint || isShopper) {
      if (shopperEndpoint && isShopper) return true;
      this.authz.recordDenial(
        principal,
        shopperEndpoint ? 'shopper-endpoint' : 'non-shopper-endpoint',
      );
      throw new ForbiddenError();
    }

    const borrowerEndpoint = this.reflector.getAllAndOverride<boolean>(
      BORROWER_ACCESS_KEY,
      targets,
    );
    const isBorrower = principal.roles.includes(BORROWER_ROLE);
    if (borrowerEndpoint || isBorrower) {
      if (borrowerEndpoint && isBorrower) return true;
      this.authz.recordDenial(principal, borrowerEndpoint ? 'borrower-endpoint' : 'staff-endpoint');
      throw new ForbiddenError();
    }

    const all = this.reflector.getAllAndOverride<string[] | undefined>(PERMISSIONS_KEY, targets);
    const any = this.reflector.getAllAndOverride<string[] | undefined>(ANY_PERMISSION_KEY, targets);
    const roles = this.reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, targets);
    const authenticatedOnly = this.reflector.getAllAndOverride<boolean>(
      AUTHENTICATED_ONLY_KEY,
      targets,
    );

    if (!all && !any && !roles && !authenticatedOnly) {
      this.logger.error(
        { handler: `${context.getClass().name}.${context.getHandler().name}` },
        'Endpoint has no authorization metadata; denying by default',
      );
      throw new ForbiddenError();
    }

    const allowed =
      (!all || all.every((p) => this.authz.hasPermission(principal, p))) &&
      (!any || any.some((p) => this.authz.hasPermission(principal, p))) &&
      (!roles || roles.some((r) => this.authz.hasRole(principal, r)));

    if (!allowed) {
      this.authz.recordDenial(
        principal,
        [...(all ?? []), ...(any ?? []), ...(roles ?? []).map((r) => `role:${r}`)].join(','),
      );
      throw new ForbiddenError();
    }
    return true;
  }
}
