import { z } from 'zod';
import { EntityIdSchema } from '#core/presentation/http/entity-id.js';

/**
 * Request contracts for the users API (validated before any processing and
 * reused to generate the OpenAPI documentation).
 */
/**
 * Transport bounds only. The configurable account security policy (length,
 * composition, history, personal info, common passwords) is enforced by
 * PasswordPolicyService so every entry point applies the same rules.
 */
export const PASSWORD_POLICY = z.string().min(1).max(256);

/** Gebeya staff sign in with their phone number (the original phoneNumberSchema). */
const GEBEYA_PHONE = /^(09\d{8}|9\d{8})$/;
const PHONE_MESSAGE = 'Invalid phone number format. Use 0912345678 or 912345678.';
const username = z.string().trim().regex(GEBEYA_PHONE, PHONE_MESSAGE);
const phone = z.string().trim().regex(GEBEYA_PHONE, PHONE_MESSAGE);
/** A Gebeya Branch id (User.branchId). */
const branch = EntityIdSchema;
const roles = z.array(z.string().trim().min(1).max(64)).min(1).max(20);
/** Loan provider / merchant ids: the Gebeya affiliations of a staff account. */
const affiliation = EntityIdSchema.nullish();

export const CreateUserSchema = z.strictObject({
  /** The sign-in name: the phone number (send it as phoneNumber too). */
  username,
  email: z.email().max(254),
  fullName: z.string().trim().min(2).max(160),
  phoneNumber: phone.nullish(),
  password: PASSWORD_POLICY,
  branchCode: branch.nullish(),
  loanProviderId: affiliation,
  merchantId: affiliation,
  roles,
});
export type CreateUserBody = z.infer<typeof CreateUserSchema>;

export const UpdateUserSchema = z
  .strictObject({
    version: z.int().min(1),
    fullName: z.string().trim().min(2).max(160).optional(),
    email: z.email().max(254).optional(),
    phoneNumber: phone.nullish(),
    branchCode: branch.nullish(),
    loanProviderId: affiliation,
    merchantId: affiliation,
    status: z.enum(['ACTIVE', 'LOCKED', 'DISABLED']).optional(),
    roles: roles.optional(),
  })
  .refine((v) => Object.keys(v).length > 1, { message: 'Nothing to update' });
export type UpdateUserBody = z.infer<typeof UpdateUserSchema>;

/** Self-service: display name and phone only (e-mail changes need verification). */
export const UpdateMyProfileSchema = z
  .strictObject({
    version: z.int().min(1),
    fullName: z.string().trim().min(2).max(160).optional(),
    phoneNumber: phone.nullish(),
  })
  .refine((v) => Object.keys(v).length > 1, { message: 'Nothing to update' });
export type UpdateMyProfileBody = z.infer<typeof UpdateMyProfileSchema>;

export const UserIdParamSchema = EntityIdSchema;

export const VersionQuerySchema = z.object({ version: z.coerce.number().int().min(1).optional() });

/** Without a password one is generated; either way it goes to the user's phone by SMS. */
export const ResetPasswordSchema = z.strictObject({ newPassword: PASSWORD_POLICY.nullish() });
