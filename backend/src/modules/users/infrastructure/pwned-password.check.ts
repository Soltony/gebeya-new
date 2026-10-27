import { Injectable } from '@nestjs/common';
import { isPwnedPassword } from '#modules/gebeya-core/infrastructure/validators.js';
import type { PasswordBreachCheck } from '../application/password-breach.port.js';

/** HaveIBeenPwned range lookup, as the original passwordSchema (gebeya/src/lib/validators.ts). */
@Injectable()
export class PwnedPasswordCheck implements PasswordBreachCheck {
  isBreached(password: string): Promise<boolean> {
    return isPwnedPassword(password);
  }
}
