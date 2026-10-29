import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { SMS_SENDER, type SmsSender } from '#core/application/ports/sms.port.js';
import type { Principal } from '#core/application/security/principal.js';
import { AuthenticationError } from '#core/domain/errors/app-error.js';
import { ErrorCode } from '#core/domain/errors/error-codes.js';
import type { AuthTokens, ClientInfo } from '#modules/auth/application/auth.results.js';
import {
  ACCESS_TOKEN_SERVICE,
  AUTH_SETTINGS,
  REFRESH_TOKEN_CODEC,
  SESSION_STORE,
  type AccessTokenClaims,
  type AccessTokenService,
  type AuthSettings,
  type RefreshTokenCodec,
  type SessionStore,
} from '#modules/auth/application/ports/auth.ports.js';
import { AuthSession } from '#modules/auth/domain/auth-session.js';
import { SHOPPER_ROLE } from '#modules/authorization/domain/permission-catalogue.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import { gebeyaError } from '#modules/gebeya-core/application/gebeya-error.js';
import { maskPhone, normalizeEthiopianPhone } from '#modules/telegram/domain/phone.js';
import {
  isOtpExpired,
  isWellFormedOtp,
  OTP_LENGTH,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_AFTER_SECONDS,
  OTP_SENDS_PER_HOUR,
  OTP_TTL_SECONDS,
  otpSmsText,
  resendWaitSeconds,
  type OtpChallenge,
  type OtpRefusal,
} from '../domain/shopper-otp.js';
import { SHOPPER_OTP_STORE, type ShopperOtpStore } from './storefront.ports.js';

/** Session provider of web shop sessions (AuthSession.provider). */
export const SHOPPER_PROVIDER = 'web-otp';
/** Session user ids of shoppers are namespaced so they never collide with staff or borrowers. */
export const SHOPPER_SUBJECT_PREFIX = 'shopper:';

export interface OtpSent {
  /** The number the code went to, masked. */
  phone: string;
  expiresInSeconds: number;
  resendInSeconds: number;
  /** Development SMS bypass only (ALLOW_SMS_BYPASS): the code, since no SMS went out. */
  devCode?: string;
}

export interface ShopperConnection {
  /** The verified phone number, 251XXXXXXXXX (the customer's borrower id). */
  phone: string;
  tokens: AuthTokens;
}

const INVALID_PHONE = 'Enter a valid Ethiopian mobile number (09… or 07…).';

const hashCode = (salt: string, phone: string, code: string): string =>
  createHash('sha256').update(`${salt}:${phone}:${code}`).digest('hex');

/**
 * Web shop sign-in: a one-time code sent by SMS verifies the phone number,
 * which becomes the customer's borrower id (as a Telegram-shared number does),
 * and starts a server-side session carrying only the SHOPPER role. Shopper
 * sessions reach the web shop's endpoints and nothing else.
 */
@Injectable()
export class ShopperSessionService {
  private readonly logger = new Logger('ShopperSessions');

  constructor(
    @Inject(ACCESS_TOKEN_SERVICE) private readonly accessTokens: AccessTokenService,
    @Inject(REFRESH_TOKEN_CODEC) private readonly refreshTokens: RefreshTokenCodec,
    @Inject(SESSION_STORE) private readonly sessions: SessionStore,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
    @Inject(SHOPPER_OTP_STORE) private readonly codes: ShopperOtpStore,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: BusinessAudit,
  ) {}

  async requestCode(rawPhone: string, client: ClientInfo): Promise<OtpSent> {
    const phone = normalizeEthiopianPhone(rawPhone);
    if (!phone) throw gebeyaError(400, INVALID_PHONE);

    const now = Date.now();
    const wait = resendWaitSeconds(await this.codes.find(phone), now);
    if (wait > 0) {
      throw gebeyaError(429, `Please wait ${wait} seconds before requesting a new code.`, {
        retryAfterSeconds: wait,
      });
    }
    if ((await this.codes.countSend(phone)) > OTP_SENDS_PER_HOUR) {
      throw gebeyaError(429, 'Too many codes requested for this number. Please try again later.', {
        retryAfterSeconds: 3600,
      });
    }

    const code = String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
    const salt = randomBytes(16).toString('hex');
    const challenge: OtpChallenge = {
      id: randomUUID(),
      codeHash: hashCode(salt, phone, code),
      salt,
      sentAt: now,
      expiresAt: now + OTP_TTL_SECONDS * 1000,
    };
    await this.codes.save(phone, challenge);

    const result = await this.sms.send(phone, otpSmsText(code, this.host()), {
      otp: code,
      purpose: 'web-shop-sign-in',
    });
    if (!result.ok) {
      if (this.config.app.isProduction) {
        await this.codes.delete(phone);
        this.logger.error({ phone: maskPhone(phone) }, 'Web shop code could not be sent');
        throw gebeyaError(503, "We couldn't send the code. Please try again in a moment.");
      }
      // DEV ONLY (no SMS gateway): the code is shown in the server log so the flow can be tested.
      this.logger.warn(`[DEV] web shop code for ${maskPhone(phone)}: ${code}`);
    }

    await this.audit.log({
      actorId: phone,
      action: 'SHOPPER_OTP_SENT',
      entity: 'BORROWER',
      entityId: phone,
      details: {
        delivered: result.ok && !result.bypassed,
        ...(result.bypassed && { smsBypass: true }),
      },
      ipAddress: client.ipAddress,
      userAgent: client.userAgent,
    });
    return {
      phone: maskPhone(phone),
      expiresInSeconds: OTP_TTL_SECONDS,
      resendInSeconds: OTP_RESEND_AFTER_SECONDS,
      // DEV ONLY (ALLOW_SMS_BYPASS, refused in production): no SMS went out, so
      // the code is handed to the screen. Verification itself is unchanged.
      ...(this.config.gebeya.smsBypass && { devCode: code }),
    };
  }

  async verifyCode(
    rawPhone: string,
    rawCode: string,
    client: ClientInfo,
  ): Promise<ShopperConnection> {
    const phone = normalizeEthiopianPhone(rawPhone);
    if (!phone) throw gebeyaError(400, INVALID_PHONE);
    const code = rawCode.trim();
    if (!isWellFormedOtp(code)) throw gebeyaError(400, `Enter the ${OTP_LENGTH}-digit code.`);

    const challenge = await this.codes.find(phone);
    if (!challenge || isOtpExpired(challenge, Date.now())) {
      throw refusal('EXPIRED', 'This code has expired. Request a new one.');
    }
    const attempts = await this.codes.countAttempt(phone, challenge.id);
    if (attempts > OTP_MAX_ATTEMPTS) {
      await this.codes.delete(phone);
      throw refusal('LOCKED', 'Too many wrong codes. Request a new one.', 429);
    }
    const expected = Buffer.from(challenge.codeHash, 'hex');
    const actual = Buffer.from(hashCode(challenge.salt, phone, code), 'hex');
    if (!timingSafeEqual(expected, actual)) {
      const attemptsLeft = OTP_MAX_ATTEMPTS - attempts;
      if (attemptsLeft <= 0) await this.codes.delete(phone);
      throw refusal('MISMATCH', 'That code is not right. Check the SMS and try again.', 400, {
        attemptsLeft,
      });
    }

    await this.codes.delete(phone);
    const tokens = await this.start(phone, client);
    await this.audit.log({
      actorId: phone,
      action: 'SHOPPER_SIGN_IN',
      entity: 'BORROWER',
      entityId: phone,
      details: { sessionId: tokens.sessionId },
      ipAddress: client.ipAddress,
      userAgent: client.userAgent,
    });
    return { phone, tokens };
  }

  /** Refresh-token rotation, with the same reuse detection as staff and borrower sessions. */
  async refresh(refreshToken: string): Promise<AuthTokens> {
    const parsed = this.refreshTokens.parse(refreshToken);
    if (!parsed) throw new AuthenticationError(ErrorCode.AUTH_REFRESH_TOKEN_INVALID);
    const session = await this.sessions.find(parsed.sessionId);
    if (session?.provider !== SHOPPER_PROVIDER) {
      throw new AuthenticationError(ErrorCode.AUTH_REFRESH_TOKEN_INVALID);
    }
    const now = new Date();
    if (session.isExpired(now) || session.isIdle(now, this.settings.sessionIdleTimeoutSeconds)) {
      await this.sessions.delete(session.id);
      throw new AuthenticationError(ErrorCode.AUTH_SESSION_EXPIRED);
    }
    if (
      session.matchRefreshToken(parsed.hash, now, this.settings.refreshReuseGraceSeconds) ===
      'reused'
    ) {
      this.logger.warn({ sessionId: session.id }, 'Refresh token reuse detected; revoking session');
      await this.sessions.delete(session.id);
      throw new AuthenticationError(ErrorCode.AUTH_REFRESH_TOKEN_REUSED);
    }

    const refresh = this.refreshTokens.generate(session.id);
    session.rotate(refresh.hash, now);
    await this.sessions.save(session);
    const access = await this.accessTokens.issue(this.claims(session.username, session));
    return this.tokens(access.token, access.expiresAt, refresh.token, session);
  }

  async logout(principal: Principal): Promise<void> {
    await this.sessions.delete(principal.sessionId);
  }

  /** The site's host for the WebOTP line of the SMS. */
  private host(): string | null {
    try {
      return new URL(this.config.app.publicUrl).host || null;
    } catch {
      return null;
    }
  }

  private async start(phone: string, client: ClientInfo): Promise<AuthTokens> {
    const now = new Date();
    const sessionId = randomUUID();
    const refresh = this.refreshTokens.generate(sessionId);
    const session = AuthSession.start(
      {
        id: sessionId,
        userId: `${SHOPPER_SUBJECT_PREFIX}${phone}`,
        username: phone,
        refreshTokenHash: refresh.hash,
        expiresAt: new Date(now.getTime() + this.settings.refreshTokenTtlSeconds * 1000),
        ipAddress: client.ipAddress,
        userAgent: client.userAgent,
        mfaVerified: false,
        authMethod: 'external',
        provider: SHOPPER_PROVIDER,
      },
      now,
    );
    await this.sessions.save(session);
    const access = await this.accessTokens.issue(this.claims(phone, session));
    return this.tokens(access.token, access.expiresAt, refresh.token, session);
  }

  private claims(phone: string, session: AuthSession): AccessTokenClaims {
    return {
      sub: `${SHOPPER_SUBJECT_PREFIX}${phone}`,
      sid: session.id,
      username: phone,
      roles: [SHOPPER_ROLE],
      permissions: [],
      attributes: { phone },
      mfa: false,
      amr: 'external',
    };
  }

  private tokens(
    accessToken: string,
    accessExp: Date,
    refreshToken: string,
    session: AuthSession,
  ): AuthTokens {
    return {
      tokenType: 'Bearer',
      accessToken,
      accessTokenExpiresAt: accessExp,
      refreshToken,
      refreshTokenExpiresAt: session.expiresAt,
      sessionId: session.id,
      idleTimeoutSeconds: this.settings.sessionIdleTimeoutSeconds,
    };
  }
}

function refusal(
  reason: OtpRefusal,
  message: string,
  status = 400,
  details: Record<string, unknown> = {},
) {
  return gebeyaError(status, message, { reason, ...details });
}
