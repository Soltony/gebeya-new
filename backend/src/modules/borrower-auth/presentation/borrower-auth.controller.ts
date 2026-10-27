import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { Principal } from '#core/application/security/principal.js';
import { RequestContext } from '#core/infrastructure/context/request-context.js';
import { BaseController } from '#core/presentation/base.controller.js';
import {
  ApiAuth,
  ApiEnvelope,
  ApiStandardErrors,
} from '#core/presentation/decorators/api-docs.decorators.js';
import { CurrentPrincipal } from '#core/presentation/decorators/current-principal.decorator.js';
import { Audit, Public } from '#core/presentation/decorators/metadata.decorators.js';
import { AuthRateLimit } from '#core/presentation/decorators/rate-limit.decorators.js';
import type { ApiResult } from '#core/presentation/http/api-response.js';
import { ApiZodBody, zod } from '#core/presentation/pipes/zod-validation.pipe.js';
import type { ClientInfo } from '#modules/auth/application/auth.results.js';
import { toTokensDto, type TokensDto } from '#modules/auth/presentation/auth.response.js';
import { RefreshSchema, type RefreshBody } from '#modules/auth/presentation/auth.schemas.js';
import { BorrowerAccess } from '#modules/authorization/presentation/authorization.decorators.js';
import type { BorrowerContext } from '#modules/gebeya-core/application/borrower-context.js';
import { Borrower } from '#modules/gebeya-core/presentation/actor.decorator.js';
import {
  BorrowerSessionService,
  type BorrowerConnection,
} from '../application/borrower-session.service.js';

const ConnectSchema = z.object({
  /** "Bearer <token>" exactly as the super app handed it to the mini app. */
  superAppToken: z.string().max(8192),
});

interface ConnectionDto {
  borrowerId: string;
  userId: string | null;
  legacy: boolean;
  tokens: TokensDto;
}

const client = (): ClientInfo => {
  const ctx = RequestContext.get();
  return { ipAddress: ctx?.ipAddress ?? null, userAgent: ctx?.userAgent ?? null };
};

const toConnectionDto = (c: BorrowerConnection): ConnectionDto => ({
  borrowerId: c.borrowerId,
  userId: c.userId,
  legacy: c.legacy,
  tokens: toTokensDto(c.tokens),
});

/**
 * Borrower (mini app) sessions. Called only by the BFF, which keeps the tokens
 * in its encrypted session cookie; the browser sees the borrower id only.
 */
@ApiTags('Borrower auth')
@ApiStandardErrors()
@Controller({ path: 'borrower-auth', version: '1' })
export class BorrowerAuthController extends BaseController {
  constructor(private readonly sessions: BorrowerSessionService) {
    super();
  }

  @Post('connect')
  @Public()
  @HttpCode(200)
  @AuthRateLimit()
  @Audit({
    action: 'BORROWER_AUTH_CONNECT',
    category: 'AUTHENTICATION',
    resourceType: 'Session',
    resourceId: (_req, data) => (data as ConnectionDto | undefined)?.tokens.sessionId,
  })
  @ApiOperation({ summary: 'Validate a super-app token and start a borrower session' })
  @ApiZodBody(ConnectSchema)
  @ApiEnvelope(200, '{ borrowerId, userId, legacy, tokens }')
  async connect(
    @Body(zod(ConnectSchema)) body: z.infer<typeof ConnectSchema>,
  ): Promise<ApiResult<ConnectionDto>> {
    return this.ok(toConnectionDto(await this.sessions.connect(body.superAppToken, client())));
  }

  @Post('dev-connect')
  @Public()
  @HttpCode(200)
  @ApiOperation({ summary: 'Development only: borrower session for DEV_BORROWER_ID' })
  @ApiEnvelope(200, '{ borrowerId, userId, legacy, tokens }')
  async devConnect(): Promise<ApiResult<ConnectionDto>> {
    return this.ok(toConnectionDto(await this.sessions.connectDevBypass(client())));
  }

  @Post('token/refresh')
  @Public()
  @HttpCode(200)
  @AuthRateLimit()
  @ApiOperation({ summary: 'Rotate a borrower refresh token' })
  @ApiZodBody(RefreshSchema)
  @ApiEnvelope(200, 'New token pair')
  async refresh(@Body(zod(RefreshSchema)) body: RefreshBody): Promise<ApiResult<TokensDto>> {
    return this.ok(toTokensDto(await this.sessions.refresh(body.refreshToken)));
  }

  @Post('logout')
  @HttpCode(200)
  @BorrowerAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'End the borrower session' })
  @ApiEnvelope(200, 'Signed out')
  async logout(@CurrentPrincipal() principal: Principal): Promise<ApiResult<null>> {
    await this.sessions.logout(principal);
    return this.empty('Signed out.');
  }

  @Get('me')
  @BorrowerAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'The borrower of the current session' })
  @ApiEnvelope(200, '{ borrowerId, userId }')
  me(@Borrower() borrower: BorrowerContext): ApiResult<{ borrowerId: string; userId: string | null }> {
    return this.ok({ borrowerId: borrower.borrowerId, userId: borrower.sessionUserId });
  }
}
