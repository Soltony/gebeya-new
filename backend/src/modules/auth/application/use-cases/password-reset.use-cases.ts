import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppEvents, type PasswordChangedEvent } from '#core/application/events/app-events.js';
import { EVENT_BUS, type EventBus } from '#core/application/ports/event-bus.port.js';
import { MAILER, type Mailer } from '#core/application/ports/mail.port.js';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '#core/application/ports/password-hasher.port.js';
import {
  SESSION_TERMINATOR,
  type SessionTerminator,
} from '#core/application/ports/session-terminator.port.js';
import { SMS_SENDER, type SmsSender } from '#core/application/ports/sms.port.js';
import { AuthenticationError } from '#core/domain/errors/app-error.js';
import { ErrorCode } from '#core/domain/errors/error-codes.js';
import { PasswordPolicyService } from '#modules/users/application/password-policy.service.js';
import type { User } from '#modules/users/domain/user.entity.js';
import { USER_REPOSITORY, type UserRepository } from '#modules/users/domain/user.repository.js';
import {
  AUTH_SETTINGS,
  PASSWORD_RESET_CODE_STORE,
  PASSWORD_RESET_STORE,
  type AuthSettings,
  type PasswordResetChannel,
  type PasswordResetCode,
  type PasswordResetCodeStore,
  type PasswordResetStore,
} from '../ports/auth.ports.js';

/** Only the SHA-256 of a reset token is stored: a store dump cannot reset a password. */
export const hashResetToken = (token: string): string =>
  createHash('sha256').update(token).digest('base64url');

export const RESET_CODE_LENGTH = 6;
/** SMS codes sent to one account per hour (on top of the per-request cooldown). */
export const RESET_CODES_PER_HOUR = 5;
const RESET_CODE = new RegExp(`^\\d{${RESET_CODE_LENGTH}}$`);

const hashResetCode = (userId: string, salt: string, code: string): string =>
  createHash('sha256').update(`${userId}:${salt}:${code}`).digest('hex');

function codeMatches(saved: PasswordResetCode, userId: string, code: string): boolean {
  const expected = Buffer.from(saved.codeHash);
  const actual = Buffer.from(hashResetCode(userId, saved.salt, code));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const newResetToken = (): string => randomBytes(32).toString('base64url');

/**
 * Self-service recovery applies to accounts that sign in with a local
 * password and are not switched off. A temporary lock (too many wrong
 * passwords) is exactly what the user is trying to get out of; an
 * administrative lock is not theirs to lift.
 */
function canRecover(user: User | null): user is User {
  if (!user?.passwordHash) return false;
  const block = user.loginBlock(new Date());
  if (block === 'DISABLED') return false;
  return !(block === 'LOCKED' && !user.lockedUntil);
}

/** The account a sign-in name (the phone number in Gebeya) or e-mail address belongs to. */
async function findRecoverable(users: UserRepository, identifier: string): Promise<User | null> {
  const user = identifier.includes('@')
    ? await users.findByEmail(identifier)
    : await users.findByUsername(identifier);
  return canRecover(user) ? user : null;
}

/**
 * "Forgot password", step 1. Two channels:
 *
 *   sms    (primary)   a 6-digit code to the account's phone number; the user
 *                      types it in and gets the new-password form.
 *   email  (secondary) a single-use link to the account's e-mail address.
 */
@Injectable()
export class RequestPasswordResetUseCase {
  private readonly logger = new Logger('PasswordReset');

  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_RESET_STORE) private readonly resets: PasswordResetStore,
    @Inject(PASSWORD_RESET_CODE_STORE) private readonly codes: PasswordResetCodeStore,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
  ) {}

  /**
   * Always resolves the same way and at once: whether the account exists, can
   * be recovered or was just sent something is never visible to the caller (no
   * user enumeration by response or by timing). The work continues in the background.
   */
  execute(input: { identifier: string; channel?: PasswordResetChannel }): Promise<void> {
    const channel = input.channel ?? 'sms';
    if (this.settings.passwordReset.enabled) {
      void this.deliver(input.identifier, channel).catch((error: unknown) =>
        this.logger.warn({ err: error, channel }, 'Password reset could not be sent'),
      );
    }
    return Promise.resolve();
  }

  private async deliver(identifier: string, channel: PasswordResetChannel): Promise<void> {
    const user = await findRecoverable(this.users, identifier);
    if (!user) return;
    if (channel === 'sms' && !user.phoneNumber) return;

    // One message per cooldown and channel: the form cannot be used to flood someone.
    const { cooldownSeconds } = this.settings.passwordReset;
    if (!(await this.resets.acquireCooldown(user.id, cooldownSeconds, channel))) return;

    if (channel === 'sms') await this.sendCode(user, user.phoneNumber!);
    else await this.sendLink(user);
  }

  private async sendCode(user: User, phoneNumber: string): Promise<void> {
    if ((await this.codes.countSend(user.id)) > RESET_CODES_PER_HOUR) {
      this.logger.warn({ userId: user.id }, 'Password reset SMS limit reached for this hour');
      return;
    }
    const { codeTtlSeconds } = this.settings.passwordReset;
    const code = String(randomInt(0, 10 ** RESET_CODE_LENGTH)).padStart(RESET_CODE_LENGTH, '0');
    const salt = randomBytes(16).toString('base64url');
    await this.codes.save(
      user.id,
      { codeHash: hashResetCode(user.id, salt, code), salt },
      codeTtlSeconds,
    );
    const minutes = Math.round(codeTtlSeconds / 60);
    const result = await this.sms.send(
      phoneNumber,
      `Your Gebeya password reset code is ${code}. It expires in ${minutes} minutes. ` +
        'Never share this code with anyone. If you did not ask for it, ignore this message.',
      { purpose: 'password_reset', userId: user.id },
    );
    if (!result.ok) {
      this.logger.warn({ userId: user.id, error: result.error }, 'Password reset SMS not sent');
    }
  }

  private async sendLink(user: User): Promise<void> {
    const { ttlSeconds, publicUrl } = this.settings.passwordReset;
    const token = newResetToken();
    await this.resets.issue(user.id, hashResetToken(token), ttlSeconds);
    const minutes = Math.round(ttlSeconds / 60);
    await this.mailer.send({
      to: user.email,
      toName: user.fullName,
      subject: 'Reset your password',
      paragraphs: [
        `We received a request to reset the password of your account (${user.username}).`,
        'Use the button below to choose a new password. Your current password keeps working until you do.',
      ],
      action: {
        label: 'Choose a new password',
        url: `${publicUrl}/reset-password?token=${token}`,
      },
      note: `The link can be used once and expires in ${minutes} minutes. If you did not ask for it, ignore this e-mail and tell the security team.`,
    });
  }
}

/**
 * "Forgot password" by SMS, step 2: a correct code is exchanged for a
 * single-use reset token, which the new-password step (ResetPasswordUseCase)
 * accepts exactly like the token of an e-mailed link.
 */
@Injectable()
export class VerifyPasswordResetCodeUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_RESET_STORE) private readonly resets: PasswordResetStore,
    @Inject(PASSWORD_RESET_CODE_STORE) private readonly codes: PasswordResetCodeStore,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
  ) {}

  /**
   * Unknown accounts, missing, expired and wrong codes all fail the same way.
   * After `codeMaxAttempts` wrong guesses the code is discarded.
   */
  async execute(input: { identifier: string; code: string }): Promise<{ token: string }> {
    const invalid = (): AuthenticationError =>
      new AuthenticationError(ErrorCode.AUTH_PASSWORD_RESET_CODE_INVALID);
    const { enabled, codeTtlSeconds, codeMaxAttempts } = this.settings.passwordReset;
    const code = input.code.trim();
    if (!enabled || !RESET_CODE.test(code)) throw invalid();

    const user = await findRecoverable(this.users, input.identifier);
    if (!user) throw invalid();
    const saved = await this.codes.find(user.id);
    if (!saved) throw invalid();

    if (!codeMatches(saved, user.id, code)) {
      const failures = await this.codes.recordFailure(user.id, codeTtlSeconds);
      if (failures >= codeMaxAttempts) await this.codes.consume(user.id);
      throw invalid();
    }
    // Single use: only the request that removes the code may go on.
    if (!(await this.codes.consume(user.id))) throw invalid();

    const token = newResetToken();
    await this.resets.issue(user.id, hashResetToken(token), codeTtlSeconds);
    return { token };
  }
}

@Injectable()
export class ResetPasswordUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_RESET_STORE) private readonly resets: PasswordResetStore,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(SESSION_TERMINATOR) private readonly sessions: SessionTerminator,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
    private readonly passwords: PasswordPolicyService,
  ) {}

  /**
   * Sets the new password for the account the token was issued to (by e-mailed
   * link or verified SMS code), ends every session of that account and lifts a
   * temporary lock. No session is issued: the user signs in normally
   * afterwards, so MFA still applies.
   */
  async execute(input: { token: string; newPassword: string }): Promise<{ userId: string }> {
    const invalid = (): AuthenticationError =>
      new AuthenticationError(ErrorCode.AUTH_PASSWORD_RESET_INVALID);
    if (!this.settings.passwordReset.enabled) throw invalid();

    const tokenHash = hashResetToken(input.token);
    const userId = await this.resets.find(tokenHash);
    if (!userId) throw invalid();
    const user = await this.users.findById(userId);
    if (!canRecover(user)) {
      await this.resets.revoke(userId);
      throw invalid();
    }

    // A rejected password (policy) leaves the token usable for another try.
    await this.passwords.assertAcceptable(input.newPassword, 'newPassword', user, user);
    // Single use: only the request that removes the token may go on.
    if (!(await this.resets.consume(tokenHash))) throw invalid();

    const outgoing = user.passwordHash;
    user.replacePasswordHash(await this.hasher.hash(input.newPassword), user.id);
    if (user.lockedUntil) user.changeStatus('ACTIVE', user.id);
    const saved = await this.users.update(user);
    await this.passwords.remember(saved, outgoing);
    await this.resets.revoke(user.id);
    await this.sessions.terminateAllForUser(user.id, 'password_reset');
    await this.events.publish<PasswordChangedEvent>({
      name: AppEvents.PasswordChanged,
      payload: { userId: user.id, via: 'recovery' },
      actorId: user.id,
    });
    return { userId: user.id };
  }
}
