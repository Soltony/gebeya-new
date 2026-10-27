import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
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
import { BORROWER_ROLE } from '#modules/authorization/domain/permission-catalogue.js';
import { borrowerSubject } from '#modules/gebeya-core/application/borrower-context.js';
import {
  BORROWER_CREDENTIALS,
  type BorrowerCredentialVault,
} from '#modules/gebeya-core/application/borrower-credentials.port.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import { gebeyaError } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  STAFF_DIRECTORY,
  type StaffDirectory,
} from '#modules/gebeya-core/application/staff-directory.port.js';
import { SUPER_APP_IDENTITY, type SuperAppIdentity } from './super-app.port.js';

/** Session providers of borrower sessions (AuthSession.provider). */
export const SUPER_APP_PROVIDER = 'superapp';
export const DEV_BYPASS_PROVIDER = 'superapp-dev-bypass';
const BORROWER_PROVIDERS = new Set([SUPER_APP_PROVIDER, DEV_BYPASS_PROVIDER]);

export interface BorrowerConnection {
  borrowerId: string;
  userId: string | null;
  /** No local user has this phone number (the original "legacy session" case). */
  legacy: boolean;
  tokens: AuthTokens;
}

/**
 * Mini-app sign-in (gebeya/src/app/api/auth/connect + lib/session.ts): the
 * super-app token is validated with the super app, the phone number it belongs
 * to becomes the borrower id, and a server-side session is started. The
 * borrower session carries only the BORROWER role, so it reaches borrower
 * endpoints and nothing else; the super-app token stays in the vault.
 */
@Injectable()
export class BorrowerSessionService {
  private readonly logger = new Logger('BorrowerSessions');

  constructor(
    @Inject(ACCESS_TOKEN_SERVICE) private readonly accessTokens: AccessTokenService,
    @Inject(REFRESH_TOKEN_CODEC) private readonly refreshTokens: RefreshTokenCodec,
    @Inject(SESSION_STORE) private readonly sessions: SessionStore,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
    @Inject(SUPER_APP_IDENTITY) private readonly superApp: SuperAppIdentity,
    @Inject(BORROWER_CREDENTIALS) private readonly vault: BorrowerCredentialVault,
    @Inject(STAFF_DIRECTORY) private readonly users: StaffDirectory,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: BusinessAudit,
  ) {}

  async connect(superAppToken: string, client: ClientInfo): Promise<BorrowerConnection> {
    if (!superAppToken || !superAppToken.startsWith('Bearer ')) {
      throw gebeyaError(400, 'Super App Token is missing or malformed.');
    }
    const token = superAppToken.substring(7).trim();
    if (!token) throw gebeyaError(400, 'Super App Token is missing or malformed.');

    const { phone } = await this.superApp.verify(superAppToken);
    const userId = await this.users.idByPhoneNumber(phone);
    const tokens = await this.start(phone, userId, SUPER_APP_PROVIDER, client);
    await this.vault.save(tokens.sessionId, token, this.settings.refreshTokenTtlSeconds);
    await this.audit.log({
      actorId: phone,
      action: 'BORROWER_CONNECT',
      entity: 'BORROWER',
      entityId: phone,
      details: { sessionId: tokens.sessionId, userId },
      ipAddress: client.ipAddress,
      userAgent: client.userAgent,
    });
    return { borrowerId: phone, userId, legacy: !userId, tokens };
  }

  /**
   * Development only (ALLOW_MINIAPP_BYPASS=true, refused in production): a
   * session for DEV_BORROWER_ID without a super-app token.
   */
  async connectDevBypass(client: ClientInfo): Promise<BorrowerConnection> {
    const bypass = this.config.gebeya.miniAppBypass;
    if (!bypass.enabled) throw gebeyaError(404, 'Not found');
    const phone = bypass.borrowerId;
    const tokens = await this.start(phone, null, DEV_BYPASS_PROVIDER, client);
    await this.vault.save(tokens.sessionId, 'dev-bypass', this.settings.refreshTokenTtlSeconds);
    this.logger.warn({ borrowerId: phone }, 'Mini-app bypass session started (development only)');
    return { borrowerId: phone, userId: null, legacy: true, tokens };
  }

  /** Refresh-token rotation for borrower sessions, with the same reuse detection as staff. */
  async refresh(refreshToken: string): Promise<AuthTokens> {
    const parsed = this.refreshTokens.parse(refreshToken);
    if (!parsed) throw new AuthenticationError(ErrorCode.AUTH_REFRESH_TOKEN_INVALID);
    const session = await this.sessions.find(parsed.sessionId);
    if (!session || !BORROWER_PROVIDERS.has(session.provider)) {
      throw new AuthenticationError(ErrorCode.AUTH_REFRESH_TOKEN_INVALID);
    }
    const now = new Date();
    if (session.isExpired(now) || session.isIdle(now, this.settings.sessionIdleTimeoutSeconds)) {
      await this.end(session.id);
      throw new AuthenticationError(ErrorCode.AUTH_SESSION_EXPIRED);
    }
    if (
      session.matchRefreshToken(parsed.hash, now, this.settings.refreshReuseGraceSeconds) ===
      'reused'
    ) {
      this.logger.warn({ sessionId: session.id }, 'Refresh token reuse detected; revoking session');
      await this.end(session.id);
      throw new AuthenticationError(ErrorCode.AUTH_REFRESH_TOKEN_REUSED);
    }
    if (session.provider === DEV_BYPASS_PROVIDER && !this.config.gebeya.miniAppBypass.enabled) {
      await this.end(session.id);
      throw new AuthenticationError(ErrorCode.AUTH_SESSION_REVOKED);
    }

    const refresh = this.refreshTokens.generate(session.id);
    session.rotate(refresh.hash, now);
    await this.sessions.save(session);
    const phone = session.username;
    const userId =
      session.provider === SUPER_APP_PROVIDER ? await this.users.idByPhoneNumber(phone) : null;
    const access = await this.accessTokens.issue(this.claims(phone, userId, session));
    return this.tokens(access.token, access.expiresAt, refresh.token, session);
  }

  async logout(principal: Principal): Promise<void> {
    await this.end(principal.sessionId);
  }

  private async start(
    phone: string,
    userId: string | null,
    provider: string,
    client: ClientInfo,
  ): Promise<AuthTokens> {
    const now = new Date();
    const sessionId = randomUUID();
    const refresh = this.refreshTokens.generate(sessionId);
    const session = AuthSession.start(
      {
        id: sessionId,
        userId: borrowerSubject(phone),
        username: phone,
        refreshTokenHash: refresh.hash,
        expiresAt: new Date(now.getTime() + this.settings.refreshTokenTtlSeconds * 1000),
        ipAddress: client.ipAddress,
        userAgent: client.userAgent,
        mfaVerified: false,
        authMethod: 'external',
        provider,
      },
      now,
    );
    await this.sessions.save(session);
    const access = await this.accessTokens.issue(this.claims(phone, userId, session));
    return this.tokens(access.token, access.expiresAt, refresh.token, session);
  }

  private claims(phone: string, userId: string | null, session: AuthSession): AccessTokenClaims {
    return {
      sub: borrowerSubject(phone),
      sid: session.id,
      username: phone,
      roles: [BORROWER_ROLE],
      permissions: [],
      attributes: {
        borrowerId: phone,
        userId,
        bypass: session.provider === DEV_BYPASS_PROVIDER ? 'true' : null,
      },
      mfa: false,
      amr: 'external',
    };
  }

  private async end(sessionId: string): Promise<void> {
    await this.sessions.delete(sessionId);
    await this.vault.delete(sessionId);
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
