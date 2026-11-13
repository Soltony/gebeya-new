import { Inject, Injectable } from '@nestjs/common';
import { KEY_VALUE_STORE, type KeyValueStore } from '#core/infrastructure/kv/key-value-store.js';
import type { PasswordResetCode, PasswordResetCodeStore } from '../application/ports/auth.ports.js';

const code = (userId: string): string => `pwd-reset:code:${userId}`;
const failures = (userId: string): string => `pwd-reset:code-failures:${userId}`;
const sends = (userId: string): string => `pwd-reset:code-sends:${userId}`;

/** SMS password reset codes: one per user, stored as a salted hash. */
@Injectable()
export class KeyValuePasswordResetCodeStore implements PasswordResetCodeStore {
  constructor(@Inject(KEY_VALUE_STORE) private readonly kv: KeyValueStore) {}

  async save(userId: string, value: PasswordResetCode, ttlSeconds: number): Promise<void> {
    await this.kv.delete(failures(userId));
    await this.kv.set(code(userId), JSON.stringify(value), { ttlSeconds });
  }

  async find(userId: string): Promise<PasswordResetCode | null> {
    const raw = await this.kv.get(code(userId));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<PasswordResetCode>;
      return typeof parsed.codeHash === 'string' && typeof parsed.salt === 'string'
        ? { codeHash: parsed.codeHash, salt: parsed.salt }
        : null;
    } catch {
      return null;
    }
  }

  async recordFailure(userId: string, ttlSeconds: number): Promise<number> {
    return (await this.kv.increment(failures(userId), ttlSeconds)).value;
  }

  async consume(userId: string): Promise<boolean> {
    const removed = await this.kv.delete(code(userId));
    await this.kv.delete(failures(userId));
    return removed > 0;
  }

  async countSend(userId: string): Promise<number> {
    return (await this.kv.increment(sends(userId), 3600)).value;
  }
}
