import { z } from 'zod';
import type { PasswordRulesConfig } from '@/shared/lib/password-rules';

/**
 * Validation shared by the form (client) and the BFF route (server).
 * `t` supplies translated messages; the server passes an identity function.
 *
 * Gebeya staff sign in with their phone number (it is the username) and hold
 * exactly one role. The forms ask for the phone and the role once; the API
 * schemas carry the backend's shape (`username` = phone, `roles` = [role]).
 */
type T = (key: string) => string;
const id: T = (k) => k;

/**
 * Password field schema. With `rules` (the backend policy, in forms) the
 * composition rules give instant feedback; without (BFF) only transport bounds
 * apply — the backend enforces the configurable policy for every entry point.
 */
export const passwordPolicy = (t: T = id, rules?: PasswordRulesConfig) => {
  if (!rules) return z.string().min(1, t('validation.passwordLength')).max(256);
  let schema = z.string().min(rules.minLength, t('validation.passwordLength')).max(rules.maxLength);
  if (rules.requireLowercase) schema = schema.regex(/[a-z]/, t('validation.passwordLower'));
  if (rules.requireUppercase) schema = schema.regex(/[A-Z]/, t('validation.passwordUpper'));
  if (rules.requireDigit) schema = schema.regex(/\d/, t('validation.passwordDigit'));
  if (rules.requireSymbol) schema = schema.regex(/[^A-Za-z0-9]/, t('validation.passwordSymbol'));
  return schema;
};

const optionalText = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullish();

/** 0912345678 or 912345678 (the original phoneNumberSchema). */
export const GEBEYA_PHONE = /^(09\d{8}|9\d{8})$/;
const phone = (t: T) => z.string().trim().regex(GEBEYA_PHONE, t('validation.phone'));

/** The fields of a staff account both forms edit. */
const accountFields = (t: T) => ({
  fullName: z.string().trim().min(2, t('validation.fullName')).max(160),
  email: z.email(t('validation.email')).max(254),
  phoneNumber: phone(t),
  /** Gebeya branch, loan provider and merchant the account belongs to. */
  branchCode: optionalText,
  loanProviderId: optionalText,
  merchantId: optionalText,
});

const oneRole = (t: T) => z.array(z.string()).length(1, t('validation.roles'));

/** POST /api/users body (BFF validation; the backend's create contract). */
export const createUserSchema = (t: T = id, rules?: PasswordRulesConfig) =>
  z
    .object({
      username: phone(t),
      ...accountFields(t),
      password: passwordPolicy(t, rules),
      roles: oneRole(t),
    })
    .refine((v) => v.username === v.phoneNumber, {
      path: ['phoneNumber'],
      message: t('validation.signInPhone'),
    });

/**
 * The "new user" FORM: one phone field (the sign-in name), one role and a
 * password confirmation, which never leaves the browser. Its output is the
 * create body.
 */
export const createUserFormSchema = (t: T = id, rules?: PasswordRulesConfig) =>
  z
    .object({
      ...accountFields(t),
      password: passwordPolicy(t, rules),
      confirmPassword: z.string().min(1, t('validation.confirmPassword')),
      role: z.string().min(1, t('validation.roles')),
    })
    .refine((v) => v.password === v.confirmPassword, {
      path: ['confirmPassword'],
      message: t('validation.passwordMismatch'),
    })
    .transform(({ confirmPassword: _confirmation, role, ...v }) => ({
      ...v,
      username: v.phoneNumber,
      roles: [role],
    }));

/** PATCH /api/users/:id body. */
export const updateUserSchema = (t: T = id) =>
  z.object({
    version: z.number().int().min(1),
    ...accountFields(t),
    status: z.enum(['ACTIVE', 'LOCKED', 'DISABLED']),
    roles: oneRole(t),
  });

/** The edit FORM (one role); its output is the update body. */
export const updateUserFormSchema = (t: T = id) =>
  z
    .object({
      version: z.number().int().min(1),
      ...accountFields(t),
      status: z.enum(['ACTIVE', 'LOCKED', 'DISABLED']),
      role: z.string().min(1, t('validation.roles')),
    })
    .transform(({ role, ...v }) => ({ ...v, roles: [role] }));

export type CreateUserInput = z.input<ReturnType<typeof createUserSchema>>;
export type CreateUserValues = z.output<ReturnType<typeof createUserSchema>>;
export type CreateUserFormInput = z.input<ReturnType<typeof createUserFormSchema>>;
export type CreateUserFormValues = z.output<ReturnType<typeof createUserFormSchema>>;
export type UpdateUserInput = z.input<ReturnType<typeof updateUserSchema>>;
export type UpdateUserValues = z.output<ReturnType<typeof updateUserSchema>>;
export type UpdateUserFormInput = z.input<ReturnType<typeof updateUserFormSchema>>;
export type UpdateUserFormValues = z.output<ReturnType<typeof updateUserFormSchema>>;

/**
 * One CSV row of the bulk user import: the phone number signs in, one role code
 * (e.g. MERCHANT). No password column: the BFF generates a strong random one —
 * issue credentials with "Reset password", which sends one by SMS.
 */
export const importUserSchema = (t: T = id) =>
  z.object({
    ...accountFields(t),
    role: z
      .string()
      .trim()
      .min(1, t('validation.roles'))
      .transform((v) => v.toUpperCase()),
  });
export type ImportUserValues = z.output<ReturnType<typeof importUserSchema>>;
