import { createCipheriv, createDecipheriv } from 'node:crypto';

/**
 * AES-256-CBC as the YagoutPay integration document specifies (section 3):
 * the merchant's encryption key base64-decoded, and one fixed IV — the ASCII
 * text "0123456789abcdef" — for every message.
 *
 * A fixed IV means equal plaintexts give equal ciphertexts. That is
 * YagoutPay's protocol, not a choice available to us (their gateway decrypts
 * nothing else), so nothing here is for our own data: see
 * nib-push/infrastructure/crypto.ts for how we encrypt.
 *
 * The document's PHP pads by hand (pad = 16 − len % 16 bytes, each of value
 * pad, a whole block when already aligned) and switches OpenSSL's padding off.
 * That is PKCS#7, which Node applies by default, so the bytes are the same.
 */

export class YagoutCryptoError extends Error {}

/** The IV is literal ASCII in the document, not hex or base64. */
const IV = Buffer.from('0123456789abcdef', 'utf8');

const ALGORITHM = 'aes-256-cbc';

function cipherKey(encryptionKeyB64: string): Buffer {
  const key = Buffer.from(encryptionKeyB64.trim(), 'base64');
  if (key.length !== 32) {
    throw new YagoutCryptoError(
      `The YagoutPay encryption key must be 32 bytes in base64, got ${key.length} bytes.`,
    );
  }
  return key;
}

/** Whether a key YagoutPay issued can be used (a truncated key otherwise fails at the first payment). */
export function isValidYagoutKey(encryptionKeyB64: string): boolean {
  try {
    cipherKey(encryptionKeyB64);
    return true;
  } catch {
    return false;
  }
}

/** Plaintext → the base64 ciphertext YagoutPay expects (e.g. in merchantRequest). */
export function encryptYagout(plaintext: string, encryptionKeyB64: string): string {
  const cipher = createCipheriv(ALGORITHM, cipherKey(encryptionKeyB64), IV);
  return Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]).toString('base64');
}

/** A base64 ciphertext from YagoutPay → plaintext. Throws YagoutCryptoError when the key does not open it. */
export function decryptYagout(ciphertextB64: string, encryptionKeyB64: string): string {
  const key = cipherKey(encryptionKeyB64);
  try {
    const decipher = createDecipheriv(ALGORITHM, key, IV);
    const input = Buffer.from(ciphertextB64.trim(), 'base64');
    return Buffer.concat([decipher.update(input), decipher.final()]).toString('utf8');
  } catch (error) {
    throw new YagoutCryptoError(
      `Could not decrypt the YagoutPay message: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
