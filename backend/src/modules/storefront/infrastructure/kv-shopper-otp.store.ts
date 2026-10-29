import { Inject, Injectable } from '@nestjs/common';
import { KEY_VALUE_STORE, type KeyValueStore } from '#core/infrastructure/kv/key-value-store.js';
import type { ShopperOtpStore } from '../application/storefront.ports.js';
import { OTP_TTL_SECONDS, type OtpChallenge } from '../domain/shopper-otp.js';

const challengeKey = (phone: string) => `shopper-otp:${phone}`;
const sendsKey = (phone: string) => `shopper-otp:sends:${phone}`;
const attemptsKey = (phone: string, challengeId: string) =>
  `shopper-otp:attempts:${phone}:${challengeId}`;

/** One-time codes in the key/value store (Redis in production), expiring with the code. */
@Injectable()
export class KvShopperOtpStore implements ShopperOtpStore {
  constructor(@Inject(KEY_VALUE_STORE) private readonly kv: KeyValueStore) {}

  async find(phone: string): Promise<OtpChallenge | null> {
    const raw = await this.kv.get(challengeKey(phone));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as OtpChallenge;
    } catch {
      return null;
    }
  }

  async save(phone: string, challenge: OtpChallenge): Promise<void> {
    const ttlSeconds = Math.max(1, Math.ceil((challenge.expiresAt - Date.now()) / 1000));
    await this.kv.set(challengeKey(phone), JSON.stringify(challenge), { ttlSeconds });
  }

  async delete(phone: string): Promise<void> {
    await this.kv.delete(challengeKey(phone));
  }

  async countSend(phone: string): Promise<number> {
    return (await this.kv.increment(sendsKey(phone), 3600)).value;
  }

  async countAttempt(phone: string, challengeId: string): Promise<number> {
    return (await this.kv.increment(attemptsKey(phone, challengeId), OTP_TTL_SECONDS)).value;
  }
}
