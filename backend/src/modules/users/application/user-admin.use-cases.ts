import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AppEvents, type PasswordResetEvent } from '#core/application/events/app-events.js';
import { EVENT_BUS, type EventBus } from '#core/application/ports/event-bus.port.js';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '#core/application/ports/password-hasher.port.js';
import {
  SESSION_TERMINATOR,
  type SessionTerminator,
} from '#core/application/ports/session-terminator.port.js';
import type { Principal } from '#core/application/security/principal.js';
import { BusinessRuleError } from '#core/domain/errors/app-error.js';
import { AuthorizationService } from '#modules/authorization/application/authorization.service.js';
import type { User } from '../domain/user.entity.js';
import { USER_REPOSITORY, type UserRepository } from '../domain/user.repository.js';
import { PasswordPolicyService } from './password-policy.service.js';
import { assertManageable } from './staff-account.rules.js';
import { StaffCredentialsNotifier } from './staff-credentials.notifier.js';
import { UserPermissions, userResource } from './user-resource.js';

/** Administrator actions on another user's account. */

@Injectable()
export class UnlockUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    private readonly authz: AuthorizationService,
  ) {}

  async execute(principal: Principal, id: string): Promise<User> {
    const user = await this.users.getById(id);
    this.authz.assert(principal, UserPermissions.update, userResource(user));
    assertManageable(principal, user);
    if (user.status !== 'LOCKED' && !user.lockedUntil) {
      throw new BusinessRuleError('The account is not locked.', 'NOT_LOCKED');
    }
    user.changeStatus('ACTIVE', principal.userId);
    return this.users.update(user);
  }
}

const PASSWORD_SETS = [
  'abcdefghijkmnopqrstuvwxyz',
  'ABCDEFGHJKLMNPQRSTUVWXYZ',
  '23456789',
  '!@#$%&*?',
];

/** 16 characters with every character class (no look-alikes such as l/1, O/0). */
export function generateTemporaryPassword(length = 16): string {
  const all = PASSWORD_SETS.join('');
  const chars = PASSWORD_SETS.map((set) => set[randomInt(set.length)]!);
  while (chars.length < length) chars.push(all[randomInt(all.length)]!);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

export interface PasswordResetResult {
  user: User;
  /** The new password went out by SMS (Gebeya sends it to the user's phone). */
  smsSent: boolean;
}

@Injectable()
export class ResetUserPasswordUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(SESSION_TERMINATOR) private readonly sessions: SessionTerminator,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    private readonly authz: AuthorizationService,
    private readonly passwords: PasswordPolicyService,
    private readonly credentials: StaffCredentialsNotifier,
  ) {}

  /**
   * Sets a temporary password (policy-checked), ends the user's sessions and,
   * per policy, forces a new password at their next sign-in. Without a password
   * one is generated (the original "reset password"); either way it is sent to
   * the user's phone by SMS.
   */
  async execute(
    principal: Principal,
    id: string,
    newPassword?: string | null,
  ): Promise<PasswordResetResult> {
    const user = await this.users.getById(id);
    this.authz.assert(principal, UserPermissions.resetPassword, userResource(user));
    assertManageable(principal, user);
    if (user.id === principal.userId) {
      throw new BusinessRuleError('Use "Change password" for your own account.', 'SELF_RESET');
    }
    if (!newPassword && !user.phoneNumber) {
      throw new BusinessRuleError(
        'The user has no phone number to receive a generated password.',
        'NO_PHONE',
      );
    }
    const password = newPassword || generateTemporaryPassword();
    await this.passwords.assertAcceptable(password, 'newPassword', user);
    const outgoing = user.passwordHash;
    user.replacePasswordHash(await this.hasher.hash(password), principal.userId, {
      mustChange: this.passwords.policy.password.changeOnFirstLogin,
    });
    const saved = await this.users.update(user);
    await this.passwords.remember(saved, outgoing);
    await this.sessions.terminateAllForUser(id, 'password_reset');
    await this.events.publish<PasswordResetEvent>({
      name: AppEvents.PasswordReset,
      payload: { userId: id, byName: principal.username },
    });
    return { user: saved, smsSent: await this.credentials.passwordReset(saved, password) };
  }
}

@Injectable()
export class EndUserSessionsUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(SESSION_TERMINATOR) private readonly sessions: SessionTerminator,
    private readonly authz: AuthorizationService,
  ) {}

  async execute(principal: Principal, id: string): Promise<{ terminated: number }> {
    const user = await this.users.getById(id);
    this.authz.assert(principal, UserPermissions.update, userResource(user));
    assertManageable(principal, user);
    return { terminated: await this.sessions.terminateAllForUser(id, 'admin_request') };
  }
}

/** Gebeya's "Resend SMS": the sign-in link and e-mail again, never the password. */
@Injectable()
export class ResendCredentialsUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    private readonly authz: AuthorizationService,
    private readonly credentials: StaffCredentialsNotifier,
  ) {}

  async execute(principal: Principal, id: string): Promise<{ sent: boolean }> {
    const user = await this.users.getById(id);
    this.authz.assert(principal, UserPermissions.update, userResource(user));
    assertManageable(principal, user);
    if (!user.phoneNumber) {
      throw new BusinessRuleError('User has no phone number', 'NO_PHONE');
    }
    return { sent: await this.credentials.resend(user) };
  }
}
