import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Proof that YagoutPay sent a webhook: X-YagoutPay-Signature is
 * "t=<unix seconds>,v1=<hex>", where v1 = HMAC-SHA256(secret, "<t>.<raw body>").
 * The body must be the text exactly as it arrived: parsing it and writing it out
 * again changes it.
 */

const HEADER = /^t=(\d{1,12}),v1=([a-f0-9]{64})$/i;

/** Older deliveries are refused, so a captured one cannot be sent again later. */
const MAX_AGE_SECONDS = 5 * 60;

export function yagoutSignature(rawBody: string, timestamp: string, secret: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
}

export function isYagoutSignature(
  rawBody: string,
  header: string,
  secret: string,
  now = new Date(),
): boolean {
  const [, timestamp, sent] = HEADER.exec(header.trim()) ?? [];
  if (!timestamp || !sent) return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) return false;
  const expected = yagoutSignature(rawBody, timestamp, secret);
  return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sent.toLowerCase(), 'utf8'));
}
