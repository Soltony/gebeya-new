import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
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
import { ShopperAccess } from '#modules/authorization/presentation/authorization.decorators.js';
import { ShopperSessionService, type OtpSent } from '../application/shopper-session.service.js';
import { Shopper, type ShopperContext } from './shopper.decorator.js';
import {
  RequestOtpSchema,
  VerifyOtpSchema,
  type RequestOtpBody,
  type VerifyOtpBody,
} from './storefront.schemas.js';

interface ShopperConnectionDto {
  phone: string;
  tokens: TokensDto;
}

const client = (): ClientInfo => {
  const ctx = RequestContext.get();
  return { ipAddress: ctx?.ipAddress ?? null, userAgent: ctx?.userAgent ?? null };
};

/**
 * Web shop sign-in by a one-time SMS code. Called only by the BFF, which keeps
 * the tokens in its encrypted shopper cookie; the browser never sees them.
 */
@ApiTags('Shopper auth')
@ApiStandardErrors()
@Controller({ path: 'shopper-auth', version: '1' })
export class ShopperAuthController extends BaseController {
  constructor(private readonly sessions: ShopperSessionService) {
    super();
  }

  @Post('otp')
  @Public()
  @HttpCode(200)
  @AuthRateLimit()
  @ApiOperation({ summary: 'Send a one-time sign-in code to a phone number' })
  @ApiZodBody(RequestOtpSchema)
  @ApiEnvelope(200, '{ phone (masked), expiresInSeconds, resendInSeconds }')
  async requestOtp(@Body(zod(RequestOtpSchema)) body: RequestOtpBody): Promise<ApiResult<OtpSent>> {
    return this.ok(await this.sessions.requestCode(body.phone, client()));
  }

  @Post('verify')
  @Public()
  @HttpCode(200)
  @AuthRateLimit()
  @Audit({
    action: 'SHOPPER_AUTH_VERIFY',
    category: 'AUTHENTICATION',
    resourceType: 'Session',
    resourceId: (_req, data) => (data as ShopperConnectionDto | undefined)?.tokens.sessionId,
  })
  @ApiOperation({ summary: 'Check the code and start a shopper session' })
  @ApiZodBody(VerifyOtpSchema)
  @ApiEnvelope(200, '{ phone, tokens }')
  async verify(
    @Body(zod(VerifyOtpSchema)) body: VerifyOtpBody,
  ): Promise<ApiResult<ShopperConnectionDto>> {
    const { phone, tokens } = await this.sessions.verifyCode(body.phone, body.code, client());
    return this.ok({ phone, tokens: toTokensDto(tokens) });
  }

  @Post('token/refresh')
  @Public()
  @HttpCode(200)
  @AuthRateLimit()
  @ApiOperation({ summary: 'Rotate a shopper refresh token' })
  @ApiZodBody(RefreshSchema)
  @ApiEnvelope(200, 'New token pair')
  async refresh(@Body(zod(RefreshSchema)) body: RefreshBody): Promise<ApiResult<TokensDto>> {
    return this.ok(toTokensDto(await this.sessions.refresh(body.refreshToken)));
  }

  @Post('logout')
  @HttpCode(200)
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'End the shopper session' })
  @ApiEnvelope(200, 'Signed out')
  async logout(@CurrentPrincipal() principal: Principal): Promise<ApiResult<null>> {
    await this.sessions.logout(principal);
    return this.empty('Signed out.');
  }

  @Get('me')
  @ShopperAccess()
  @ApiAuth()
  @ApiOperation({ summary: 'The shopper of the current session' })
  @ApiEnvelope(200, '{ phone }')
  me(@Shopper() shopper: ShopperContext): ApiResult<{ phone: string }> {
    return this.ok({ phone: shopper.phone });
  }
}
