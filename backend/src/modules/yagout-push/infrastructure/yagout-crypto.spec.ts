import { createCipheriv, createDecipheriv } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import {
  decryptYagout,
  encryptYagout,
  isValidYagoutKey,
  YagoutCryptoError,
} from './yagout-crypto.js';

/** The test key printed in the YagoutPay integration document. */
const DOC_KEY = 'SjgTPThS1TWrD06ElFjRC3BoIgOXEh/xJ2IC+k+tVVM=';
const IV = Buffer.from('0123456789abcdef', 'utf8');

/** The document's PHP encrypt(), step for step: manual padding, OpenSSL padding off. */
function phpEncrypt(text: string, keyB64: string): string {
  const bytes = Buffer.from(text, 'utf8');
  const pad = 16 - (bytes.length % 16);
  const padded = Buffer.concat([bytes, Buffer.alloc(pad, pad)]);
  const cipher = createCipheriv('aes-256-cbc', Buffer.from(keyB64, 'base64'), IV);
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(padded), cipher.final()]).toString('base64');
}

/** The document's PHP decrypt(): raw decrypt, then strip the pad bytes. */
function phpDecrypt(crypt: string, keyB64: string): string {
  const decipher = createDecipheriv('aes-256-cbc', Buffer.from(keyB64, 'base64'), IV);
  decipher.setAutoPadding(false);
  const padded = Buffer.concat([decipher.update(Buffer.from(crypt, 'base64')), decipher.final()]);
  const pad = padded[padded.length - 1]!;
  return padded.subarray(0, padded.length - pad).toString('utf8');
}

const SAMPLES = [
  '',
  'a',
  '0123456789abcde',
  '0123456789abcdef',
  '0123456789abcdef0',
  'ቴሌብር ክፍያ', // multi-byte: the pad is counted in bytes, not characters
  JSON.stringify({ txn_details: { agId: 'yagout', meId: '202505060003', amount: '1.00' } }),
];

describe('YagoutPay AES-256-CBC', () => {
  test.each(SAMPLES)('encrypts exactly like the document’s PHP: %j', (text) => {
    expect(encryptYagout(text, DOC_KEY)).toBe(phpEncrypt(text, DOC_KEY));
  });

  test.each(SAMPLES)('decrypts what the document’s PHP encrypts, and the reverse: %j', (text) => {
    expect(decryptYagout(phpEncrypt(text, DOC_KEY), DOC_KEY)).toBe(text);
    expect(phpDecrypt(encryptYagout(text, DOC_KEY), DOC_KEY)).toBe(text);
  });

  test('a block-aligned plaintext gets a whole block of padding', () => {
    const ciphertext = Buffer.from(encryptYagout('0123456789abcdef', DOC_KEY), 'base64');
    expect(ciphertext.length).toBe(32);
  });

  test('the fixed IV makes equal plaintexts encrypt equally (YagoutPay’s protocol)', () => {
    expect(encryptYagout('same', DOC_KEY)).toBe(encryptYagout('same', DOC_KEY));
  });

  test('keys must decode to 32 bytes', () => {
    expect(isValidYagoutKey(DOC_KEY)).toBe(true);
    expect(isValidYagoutKey(Buffer.alloc(32, 1).toString('base64'))).toBe(true);
    expect(isValidYagoutKey('SjgTPThS1TWrD06ElFjRC3BoIgOXEh')).toBe(false);
    expect(isValidYagoutKey(Buffer.alloc(16).toString('base64'))).toBe(false);
    expect(isValidYagoutKey('')).toBe(false);
    expect(() => encryptYagout('x', 'short')).toThrow(YagoutCryptoError);
  });

  test('another key does not open a message', () => {
    const message = encryptYagout('{"txn_response":{"status":"Successful"}}', DOC_KEY);
    const otherKey = Buffer.alloc(32, 7).toString('base64');
    expect(() => decryptYagout(message, otherKey)).toThrow(YagoutCryptoError);
  });
});
