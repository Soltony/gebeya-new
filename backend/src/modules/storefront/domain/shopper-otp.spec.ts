import { describe, expect, it } from 'vitest';
import {
  isOtpExpired,
  isWellFormedOtp,
  OTP_RESEND_AFTER_SECONDS,
  otpSmsText,
  resendWaitSeconds,
  type OtpChallenge,
} from './shopper-otp.js';

const challenge = (sentAt: number): OtpChallenge => ({
  id: 'c1',
  codeHash: 'h',
  salt: 's',
  sentAt,
  expiresAt: sentAt + 300_000,
});

describe('shopper one-time codes', () => {
  it('accepts six digits only', () => {
    expect(isWellFormedOtp('012345')).toBe(true);
    expect(isWellFormedOtp('12345')).toBe(false);
    expect(isWellFormedOtp('1234567')).toBe(false);
    expect(isWellFormedOtp('12a456')).toBe(false);
    expect(isWellFormedOtp(' 123456')).toBe(false);
  });

  it('expires at expiresAt', () => {
    expect(isOtpExpired(challenge(0), 299_999)).toBe(false);
    expect(isOtpExpired(challenge(0), 300_000)).toBe(true);
  });

  it('waits out the resend window', () => {
    expect(resendWaitSeconds(null, 0)).toBe(0);
    expect(resendWaitSeconds(challenge(0), 0)).toBe(OTP_RESEND_AFTER_SECONDS);
    expect(resendWaitSeconds(challenge(0), 59_001)).toBe(1);
    expect(resendWaitSeconds(challenge(0), 60_000)).toBe(0);
  });

  it('ends the SMS with the WebOTP line when the host is known', () => {
    expect(otpSmsText('123456', 'shop.example.com')).toMatch(/\n\n@shop\.example\.com #123456$/);
    expect(otpSmsText('123456', null)).not.toContain('@');
    expect(otpSmsText('123456', null)).toContain('123456');
  });
});
