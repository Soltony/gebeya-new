import { Inject, Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import bcrypt from 'bcryptjs';
import type { PasswordHasher } from '#core/application/ports/password-hasher.port.js';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';

/** OWASP-recommended Argon2id parameters (19 MiB, t=2, p=1). */
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

const BCRYPT = /^\$2[aby]\$(\d{2})\$/;
const isBcrypt = (hash: string): boolean => BCRYPT.test(hash);
const isArgon2 = (hash: string): boolean => hash.startsWith('$argon2');

/**
 * Verifies both bcrypt (every account created by the original Gebeya
 * application) and Argon2id hashes, and hashes new passwords with the
 * configured algorithm:
 *
 *   • bcrypt (default) — the original application can still verify passwords
 *     set here, so both can run on the same database during a migration;
 *   • argon2 — AppCore's default; bcrypt hashes are upgraded at the next
 *     successful sign-in (needsRehash), Argon2 hashes are never downgraded.
 */
@Injectable()
export class CompatiblePasswordHasher implements PasswordHasher {
  private readonly algorithm: 'bcrypt' | 'argon2';
  private readonly bcryptRounds: number;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.algorithm = config.auth.passwordHash.algorithm;
    this.bcryptRounds = config.auth.passwordHash.bcryptRounds;
  }

  hash(plain: string): Promise<string> {
    return this.algorithm === 'argon2'
      ? argon2.hash(plain, ARGON2_OPTIONS)
      : bcrypt.hash(plain, this.bcryptRounds);
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      if (isBcrypt(hash)) return await bcrypt.compare(plain, hash);
      if (isArgon2(hash)) return await argon2.verify(hash, plain);
      return false;
    } catch {
      return false;
    }
  }

  needsRehash(hash: string): boolean {
    if (this.algorithm === 'argon2') {
      return isBcrypt(hash) || (isArgon2(hash) && argon2.needsRehash(hash, ARGON2_OPTIONS));
    }
    const rounds = BCRYPT.exec(hash)?.[1];
    return rounds !== undefined && Number(rounds) < this.bcryptRounds;
  }
}
