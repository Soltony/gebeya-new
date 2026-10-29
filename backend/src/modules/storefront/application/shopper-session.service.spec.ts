import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '#config/app-config.js';
import type { SmsSender } from '#core/application/ports/sms.port.js';
import { ErrorCode } from '#core/domain/errors/error-codes.js';
import type {
  AccessTokenClaims,
  AccessTokenService,
  AuthSettings,
  RefreshTokenCodec,
  SessionStore,
} from '#modules/auth/application/ports/auth.ports.js';
import type { AuthSession } from '#modules/auth/domain/auth-session.js';
import type { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import { OTP_MAX_ATTEMPTS, type OtpChallenge } from '../domain/shopper-otp.js';
import { SHOPPER_PROVIDER, ShopperSessionService } from './shopper-session.service.js';
import type { ShopperOtpStore } from './storefront.ports.js';

const PHONE = '251911223344';
const client = { ipAddress: '10.0.0.1', userAgent: 'vitest' };

function memoryCodes(): ShopperOtpStore & { challenges: Map<string, OtpChallenge> } {
  const challenges = new Map<string, OtpChallenge>();
  const counters = new Map<string, number>();
  const count = (key: string) => {
    counters.set(key, (counters.get(key) ?? 0) + 1);
    return Promise.resolve(counters.get(key)!);
  };
  return {
    challenges,
    find: (phone) => Promise.resolve(challenges.get(phone) ?? null),
    save: (phone, c) => Promise.resolve(void challenges.set(phone, c)),
    delete: (phone) => Promise.resolve(void challenges.delete(phone)),
    countSend: (phone) => count(`sends:${phone}`),
    countAttempt: (phone, id) => count(`attempts:${phone}:${id}`),
  };
}

function setup({ production = false, smsOk = true, smsBypass = false } = {}) {
  const codes = memoryCodes();
  const sent: string[] = [];
  const sms: SmsSender = {
    send: vi.fn((_to: string, text: string) => {
      sent.push(text);
      return Promise.resolve(
        smsOk ? { ok: true } : { ok: false, error: 'SMS_URL env var not set' },
      );
    }),
  };
  const sessions = new Map<string, AuthSession>();
  const store: SessionStore = {
    save: (s) => Promise.resolve(void sessions.set(s.id, s)),
    find: (id) => Promise.resolve(sessions.get(id) ?? null),
    delete: (id) => Promise.resolve(void sessions.delete(id)),
    deleteAllForUser: () => Promise.resolve(0),
    listForUser: () => Promise.resolve([]),
  };
  const issued: AccessTokenClaims[] = [];
  const accessTokens: AccessTokenService = {
    issue: (claims) => {
      issued.push(claims);
      return Promise.resolve({
        token: `access-${issued.length}`,
        expiresAt: new Date(Date.now() + 600_000),
      });
    },
    verify: () => Promise.reject(new Error('unused')),
  };
  const refreshTokens: RefreshTokenCodec = {
    generate: (sessionId) => ({
      token: `${sessionId}.r${Math.random()}`,
      hash: `h${Math.random()}`,
    }),
    parse: () => null,
  };
  const settings = {
    refreshTokenTtlSeconds: 3600,
    sessionIdleTimeoutSeconds: 900,
    refreshReuseGraceSeconds: 10,
  } as AuthSettings;
  const config = {
    app: { isProduction: production, publicUrl: 'https://shop.example.com' },
    gebeya: { smsBypass },
  } as AppConfig;
  const audit = { log: vi.fn(() => Promise.resolve()) } as unknown as BusinessAudit;
  const service = new ShopperSessionService(
    accessTokens,
    refreshTokens,
    store,
    settings,
    codes,
    sms,
    config,
    audit,
  );
  const lastCode = () => /code is (\d{6})/.exec(sent.at(-1) ?? '')?.[1] ?? '';
  return { service, codes, sent, sessions, issued, lastCode, audit };
}

describe('ShopperSessionService', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it('refuses numbers that are not Ethiopian mobiles', async () => {
    await expect(t.service.requestCode('0111234567', client)).rejects.toMatchObject({
      code: ErrorCode.BAD_REQUEST,
    });
    expect(t.sent).toHaveLength(0);
  });

  it('texts a code (with the WebOTP line) and starts a shopper session for it', async () => {
    const sent = await t.service.requestCode('0911 22 33 44', client);
    expect(sent).toEqual({ phone: '2519****3344', expiresInSeconds: 300, resendInSeconds: 60 });
    expect(t.sent[0]).toMatch(/@shop\.example\.com #\d{6}$/);

    const connection = await t.service.verifyCode('+251911223344', t.lastCode(), client);
    expect(connection.phone).toBe(PHONE);
    const session = t.sessions.get(connection.tokens.sessionId)!;
    expect(session.provider).toBe(SHOPPER_PROVIDER);
    expect(t.issued[0]).toMatchObject({
      sub: `shopper:${PHONE}`,
      roles: ['SHOPPER'],
      permissions: [],
      attributes: { phone: PHONE },
    });
  });

  it('uses each code once', async () => {
    await t.service.requestCode(PHONE, client);
    const code = t.lastCode();
    await t.service.verifyCode(PHONE, code, client);
    await expect(t.service.verifyCode(PHONE, code, client)).rejects.toMatchObject({
      details: { reason: 'EXPIRED' },
    });
  });

  it('counts wrong codes down, then discards the code', async () => {
    await t.service.requestCode(PHONE, client);
    const wrong = t.lastCode() === '000000' ? '111111' : '000000';
    for (let left = OTP_MAX_ATTEMPTS - 1; left >= 0; left--) {
      await expect(t.service.verifyCode(PHONE, wrong, client)).rejects.toMatchObject({
        details: { reason: 'MISMATCH', attemptsLeft: left },
      });
    }
    expect(t.codes.challenges.has(PHONE)).toBe(false);
  });

  it('makes the customer wait before another code', async () => {
    await t.service.requestCode(PHONE, client);
    await expect(t.service.requestCode(PHONE, client)).rejects.toMatchObject({
      code: ErrorCode.RATE_LIMITED,
      details: { retryAfterSeconds: 60 },
    });
  });

  it('gives up on a code the gateway refused in production', async () => {
    t = setup({ production: true, smsOk: false });
    await expect(t.service.requestCode(PHONE, client)).rejects.toMatchObject({
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
    expect(t.codes.challenges.has(PHONE)).toBe(false);
  });

  it('keeps the code usable without an SMS gateway in development', async () => {
    t = setup({ production: false, smsOk: false });
    await t.service.requestCode(PHONE, client);
    await expect(t.service.verifyCode(PHONE, t.lastCode(), client)).resolves.toMatchObject({
      phone: PHONE,
    });
  });

  it('hands the code to the screen under the development SMS bypass, and still checks it', async () => {
    t = setup({ smsBypass: true });
    const sent = await t.service.requestCode(PHONE, client);
    expect(sent.devCode).toMatch(/^\d{6}$/);
    expect(sent.devCode).toBe(t.lastCode());

    const wrong = sent.devCode === '000000' ? '111111' : '000000';
    await expect(t.service.verifyCode(PHONE, wrong, client)).rejects.toMatchObject({
      details: { reason: 'MISMATCH' },
    });
    await expect(t.service.verifyCode(PHONE, sent.devCode!, client)).resolves.toMatchObject({
      phone: PHONE,
    });
  });

  it('never hands out the code without the bypass', async () => {
    const sent = await t.service.requestCode(PHONE, client);
    expect(sent).not.toHaveProperty('devCode');
  });
});
