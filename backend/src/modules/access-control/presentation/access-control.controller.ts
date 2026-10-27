import { Controller, Delete, Get, HttpCode, Inject, Patch, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Principal } from '#core/application/security/principal.js';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import { CurrentPrincipal } from '#core/presentation/decorators/current-principal.decorator.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import {
  AuthenticatedOnly,
  RequireAnyPermission,
} from '#modules/authorization/presentation/authorization.decorators.js';
import { notFound } from '#modules/gebeya-core/application/gebeya-error.js';
import { runMethod } from '#modules/gebeya-core/presentation/route-script.adapter.js';
import {
  ACCESS_CONTROL_HANDLERS,
  CURRENT_STAFF_USER,
  type AccessControlHandlers,
  type CurrentStaffUserQuery,
} from '../application/access-control.ports.js';

type R = Promise<ApiResult<unknown>>;

/**
 * Staff accounts, roles and branch staff (the access-control and branch
 * screens). The decorators gate on the module flags the handlers check; the
 * handlers keep the finer rules (provider / branch scoping, no escalation).
 */
@ApiTags('Access control')
@ApiAuth()
@ApiStandardErrors()
@Controller({ path: 'access-control', version: '1' })
export class AccessControlController extends BaseController {
  constructor(
    @Inject(ACCESS_CONTROL_HANDLERS) private readonly h: AccessControlHandlers,
    @Inject(CURRENT_STAFF_USER) private readonly currentUser: CurrentStaffUserQuery,
  ) {
    super();
  }

  @Get('me')
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'The signed-in user with role name, provider and module flags' })
  @ApiEnvelope(200, 'User')
  async me(@CurrentPrincipal() principal: Principal): R {
    const user = await this.currentUser.find(principal.userId);
    if (!user) throw notFound('User not found');
    return this.ok(user);
  }

  // ── users ──────────────────────────────────────────────────────────────────
  @Get('users')
  @RequireAnyPermission('access-control:read', 'branch:read')
  @ApiOperation({ summary: 'Staff accounts (scoped by provider / branch)' })
  @ApiEnvelope(200, 'Users')
  listUsers(@Req() req: Request): R {
    return runMethod(this.h.users, 'GET', req, {});
  }

  @Post('users')
  @RequireAnyPermission('access-control:create', 'branch:create')
  @ApiOperation({ summary: 'Create a staff account (credentials sent by SMS)' })
  @ApiEnvelope(201, 'The user')
  createUser(@Req() req: Request): R {
    return runMethod(this.h.users, 'POST', req, {});
  }

  @Put('users')
  @RequireAnyPermission('access-control:update', 'branch:update')
  @ApiOperation({ summary: 'Update a staff account' })
  @ApiEnvelope(200, 'The user')
  updateUser(@Req() req: Request): R {
    return runMethod(this.h.users, 'PUT', req, {});
  }

  @Patch('users')
  @RequireAnyPermission('access-control:update', 'branch:update')
  @ApiOperation({ summary: 'Resend the credentials SMS or reset the password' })
  @ApiEnvelope(200, 'Result')
  patchUser(@Req() req: Request): R {
    return runMethod(this.h.users, 'PATCH', req, {});
  }

  @Delete('users')
  @RequireAnyPermission('access-control:delete', 'branch:delete')
  @ApiOperation({ summary: 'Delete a staff account (?id=)' })
  @ApiEnvelope(200, 'Result')
  deleteUser(@Req() req: Request): R {
    return runMethod(this.h.users, 'DELETE', req, {});
  }

  // ── roles ──────────────────────────────────────────────────────────────────
  @Get('roles')
  @RequireAnyPermission('access-control:read')
  @ApiOperation({ summary: 'Roles with their module flags' })
  @ApiEnvelope(200, 'Roles')
  listRoles(@Req() req: Request): R {
    return runMethod(this.h.roles, 'GET', req, {});
  }

  @Post('roles')
  @RequireAnyPermission('access-control:create')
  @ApiOperation({ summary: 'Create a role (no flags beyond one’s own)' })
  @ApiEnvelope(201, 'The role')
  createRole(@Req() req: Request): R {
    return runMethod(this.h.roles, 'POST', req, {});
  }

  @Put('roles')
  @RequireAnyPermission('access-control:update')
  @ApiOperation({ summary: 'Update a role (its members are signed out)' })
  @ApiEnvelope(200, 'The role')
  updateRole(@Req() req: Request): R {
    return runMethod(this.h.roles, 'PUT', req, {});
  }

  @Delete('roles')
  @RequireAnyPermission('access-control:delete')
  @ApiOperation({ summary: 'Delete a role (?id=)' })
  @ApiEnvelope(200, 'Result')
  deleteRole(@Req() req: Request): R {
    return runMethod(this.h.roles, 'DELETE', req, {});
  }

  // ── branch users ───────────────────────────────────────────────────────────
  @Get('branch-users')
  @RequireAnyPermission('branch:read')
  @ApiOperation({ summary: 'Branch staff (?branchId=)' })
  @ApiEnvelope(200, 'Users')
  listBranchUsers(@Req() req: Request): R {
    return runMethod(this.h.branchUsers, 'GET', req, {});
  }

  @Post('branch-users')
  @RequireAnyPermission('branch:create')
  @ApiOperation({ summary: 'Create a branch staff account' })
  @ApiEnvelope(201, 'The user')
  createBranchUser(@Req() req: Request): R {
    return runMethod(this.h.branchUsers, 'POST', req, {});
  }

  @Put('branch-users')
  @RequireAnyPermission('branch:update')
  @ApiOperation({ summary: 'Update a branch staff account' })
  @ApiEnvelope(200, 'The user')
  updateBranchUser(@Req() req: Request): R {
    return runMethod(this.h.branchUsers, 'PUT', req, {});
  }

  @Patch('branch-users')
  @RequireAnyPermission('branch:update')
  @ApiOperation({ summary: 'Resend credentials / reset the password of a branch staff account' })
  @ApiEnvelope(200, 'Result')
  patchBranchUser(@Req() req: Request): R {
    return runMethod(this.h.branchUsers, 'PATCH', req, {});
  }

  @Delete('branch-users')
  @RequireAnyPermission('branch:delete')
  @ApiOperation({ summary: 'Delete a branch staff account (?id=)' })
  @ApiEnvelope(200, 'Result')
  deleteBranchUser(@Req() req: Request): R {
    return runMethod(this.h.branchUsers, 'DELETE', req, {});
  }

  // ── passwords ──────────────────────────────────────────────────────────────
  @Post('pwned-password')
  @HttpCode(200)
  @AuthenticatedOnly()
  @ApiOperation({
    summary: 'Whether a password appears in known breaches (k-anonymity range query)',
  })
  @ApiEnvelope(200, '{ pwned }')
  pwnedPassword(@Req() req: Request): R {
    return runMethod(this.h.pwnedPassword, 'POST', req, {});
  }
}
