/**
 * One-time codes that verify a web shopper's phone number — the web shop's
 * only sign-in. Customers browse and fill their cart freely; the code is asked
 * for at checkout (and to see their orders), because the order is tied to the
 * phone and the payment prompt is sent to it.
 */

export const OTP_LENGTH = 6;
export const OTP_TTL_SECONDS = 5 * 60;
/** A new code can be sent this long after the previous one. */
export const OTP_RESEND_AFTER_SECONDS = 60;
/** Codes sent to one phone number per hour. */
export const OTP_SENDS_PER_HOUR = 5;
/** Wrong guesses before the code is discarded and a new one must be requested. */
export const OTP_MAX_ATTEMPTS = 5;

/** The code sent to a phone, kept as a salted hash until it is used or expires. */
export interface OtpChallenge {
  id: string;
  codeHash: string;
  salt: string;
  /** Epoch milliseconds. */
  sentAt: number;
  expiresAt: number;
}

/** Why a code was refused (the web shop words each one for the customer). */
export type OtpRefusal = 'EXPIRED' | 'MISMATCH' | 'LOCKED';

export const isWellFormedOtp = (code: string): boolean =>
  new RegExp(`^\\d{${OTP_LENGTH}}$`).test(code);

export const isOtpExpired = (challenge: OtpChallenge, now: number): boolean =>
  now >= challenge.expiresAt;

/** Seconds before another code may be sent to the phone (0 = now). */
export function resendWaitSeconds(challenge: OtpChallenge | null, now: number): number {
  if (!challenge) return 0;
  return Math.max(0, Math.ceil((challenge.sentAt + OTP_RESEND_AFTER_SECONDS * 1000 - now) / 1000));
}

/**
 * The SMS. With the site's host, the last line lets the browser offer the
 * code itself (WebOTP on Android, one-time-code autofill on iOS).
 */
export function otpSmsText(code: string, host: string | null): string {
  const text =
    `Your Gebeya code is ${code}. It expires in ${OTP_TTL_SECONDS / 60} minutes. ` +
    'Never share this code with anyone.';
  return host ? `${text}\n\n@${host} #${code}` : text;
}
