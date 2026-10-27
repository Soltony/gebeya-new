import { Inject, Injectable } from '@nestjs/common';
import { KEY_VALUE_STORE, type KeyValueStore } from '#core/infrastructure/kv/key-value-store.js';
import type { BorrowerCredentialVault } from '../application/borrower-credentials.port.js';

/** borrower-cred:<sessionId> → super-app token, expiring with the session. */
@Injectable()
export class KeyValueBorrowerCredentialVault implements BorrowerCredentialVault {
  constructor(@Inject(KEY_VALUE_STORE) private readonly kv: KeyValueStore) {}

  async save(sessionId: string, superAppToken: string, ttlSeconds: number): Promise<void> {
    await this.kv.set(`borrower-cred:${sessionId}`, superAppToken, {
      ttlSeconds: Math.max(1, ttlSeconds),
    });
  }

  find(sessionId: string): Promise<string | null> {
    return this.kv.get(`borrower-cred:${sessionId}`);
  }

  async delete(sessionId: string): Promise<void> {
    await this.kv.delete(`borrower-cred:${sessionId}`);
  }
}
