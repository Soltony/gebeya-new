/**
 * Known-breached password lookup. Gebeya checked every new staff password
 * against HaveIBeenPwned (k-anonymity range API); an unavailable lookup never
 * blocks the change (fails open).
 */
export interface PasswordBreachCheck {
  isBreached(password: string): Promise<boolean>;
}

export const PASSWORD_BREACH_CHECK = Symbol('PasswordBreachCheck');
