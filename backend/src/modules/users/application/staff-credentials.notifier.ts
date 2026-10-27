import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import { SMS_SENDER, type SmsSender } from '#core/application/ports/sms.port.js';
import type { User } from '../domain/user.entity.js';

/**
 * Staff sign-in details by SMS, as the original Access Control sent them
 * (gebeya/src/app/api/users/route.ts): the account of a new merchant user,
 * a "resend" on request and a password an administrator reset. The texts are
 * the original ones.
 */
@Injectable()
export class StaffCredentialsNotifier {
  private readonly logger = new Logger(StaffCredentialsNotifier.name);

  constructor(
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get loginUrl(): string {
    return `${this.config.app.publicUrl}/admin/login`;
  }

  /** New merchant-role accounts only (the original sent nothing to other roles). */
  async accountCreated(user: User, password: string): Promise<void> {
    if (user.roleName !== 'Merchant' || !user.phoneNumber) return;
    const text = `Welcome to NIB BNPL. Your merchant account has been created.\nLogin: ${this.loginUrl}\nEmail: ${user.email}\nPassword: ${password}\nPlease change your password on first login.`;
    const result = await this.sms.send(user.phoneNumber, text, { userId: user.id });
    if (!result.ok)
      this.logger.error(`[merchant-user] SMS send failed: ${result.error ?? result.status}`);
  }

  /** True when the gateway accepted the message. */
  async resend(user: User): Promise<boolean> {
    if (!user.phoneNumber) return false;
    const text = `NIB BNPL: Your account credentials.\nLogin: ${this.loginUrl}\nEmail: ${user.email}\nPlease use your existing password or contact admin if you forgot it.`;
    return (await this.sms.send(user.phoneNumber, text, { userId: user.id })).ok;
  }

  async passwordReset(user: User, password: string): Promise<boolean> {
    if (!user.phoneNumber) return false;
    const text = `NIB BNPL: Your password has been reset.\nLogin: ${this.loginUrl}\nEmail: ${user.email}\nNew Password: ${password}\nPlease change your password on first login.`;
    return (await this.sms.send(user.phoneNumber, text, { userId: user.id })).ok;
  }
}
