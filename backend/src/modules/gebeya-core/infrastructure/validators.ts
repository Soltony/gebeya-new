/* Moved from gebeya/src/lib/validators.ts; the image checks now use core/domain/uploads. */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { z, ZodError, type ZodSchema } from 'zod';
import {
  checkUpload,
  IMAGE_KINDS,
  isInertSvg,
  parseDataUri,
  UPLOAD_KINDS,
  type UploadKind,
} from '#core/domain/uploads.js';


// Minimal list of common/compromised passwords to block locally.
const COMMON_PASSWORDS = new Set([
  '123456','123456789','qwerty','password','1234567','12345678','12345','111111','123123','password1','1234567890','1234','welcome','letmein','admin','iloveyou'
]);

// Check password against HaveIBeenPwned Pwned Passwords API.
// Fails open: if the API is unreachable (offline, TLS-intercepting proxy, HIBP
// outage) we must not block the user — the local policy checks still apply.
export async function isPwnedPassword(password: string): Promise<boolean> {
  try {
    const sha1 = await import('crypto').then(c => c.createHash('sha1').update(password).digest('hex').toUpperCase());
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);
    // A slow lookup must not hold the request: it gives up after 5 s (fails open, as below).
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return false; // If API fails, do not block
    const text = await res.text();
    return text.split('\n').some(line => line.startsWith(suffix));
  } catch (err) {
    // Network/TLS failure rejects before the res.ok check above.
    console.warn('Pwned password check unavailable, skipping', err);
    return false;
  }
}

export function isCommonPassword(pw: string) {
  return COMMON_PASSWORDS.has(pw.toLowerCase());
}

export async function validateBody<T>(req: NextRequest, schema: ZodSchema<T>) {
  try {
    const body = await req.json();
    const parsed = await schema.parseAsync(body);
    return { ok: true as const, data: parsed };
  } catch (err) {
    if (err instanceof ZodError) {
      return {
        ok: false as const,
        errorResponse: NextResponse.json({ error: 'Invalid request', issues: err.issues }, { status: 400 }),
      };
    }
    console.error('Unexpected validation error', err);
    return {
      ok: false as const,
      errorResponse: NextResponse.json({ error: 'Invalid request body' }, { status: 400 }),
    };
  }
}

// Common schemas
// Password policy:
// - Minimum length: 8
// - Must contain uppercase, lowercase, digit and symbol
// - Must not be a common password

// Phone number policy (Ethiopia-local formats used in this app):
// - Accept either:
//   - 10 digits starting with 09 (e.g., 0912345678)
//   - 9 digits starting with 9 (e.g., 912345678)
// - Reject any non-digit characters and overly long inputs.
export const phoneNumberSchema = z
  .string()
  .trim()
  .regex(/^(09\d{8}|9\d{8})$/, 'Invalid phone number format. Use 0912345678 or 912345678.');


// Login schema: only basic password requirements (no breach check)
// Login schema:
// - Validate phone format
// - Accept any non-empty password (do NOT enforce password policy at login)
//   so we don't leak password requirements via validation errors.
export const loginSchema = z.object({
  phoneNumber: phoneNumberSchema,
  password: z.string().min(1).max(256),
});

// Password schema for registration/change: includes breach check
export const passwordSchema = z.string().min(8)
  .regex(/(?=.*[a-z])/, 'must contain a lowercase letter')
  .regex(/(?=.*[A-Z])/, 'must contain an uppercase letter')
  .regex(/(?=.*\d)/, 'must contain a number')
  .regex(/(?=.*[^A-Za-z0-9])/, 'must contain a symbol')
  .refine((pw) => !isCommonPassword(pw), { message: 'password is too common or compromised' })
  .superRefine(async (pw, ctx) => {
    if (await isPwnedPassword(pw)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password has been found in a data breach. Please choose a more secure password.'
      });
    }
  });

export const scoringRulesSchema = z.object({
  providerId: z.string().min(1),
  parameters: z.array(z.object({
    name: z.string().min(1),
    weight: z.number(),
    rules: z.array(z.object({
      field: z.string().min(1),
      condition: z.string().min(1),
      value: z.any(),
      score: z.number(),
    }))
  }))
});

// ---------------------------------------------------------------------------
// Image data-URI validation (used for merchant icons & item images)
// ---------------------------------------------------------------------------

const ALLOWED_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set(
  IMAGE_KINDS.map((kind) => UPLOAD_KINDS[kind].mime),
);

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per image

/**
 * Validate a single base64 data-URI string: well-formed base64, an allowed
 * image type, and content whose signature is that type (core/domain/uploads).
 * Returns `null` on success or an error message string.
 */
export function validateImageDataUri(
  dataUri: string,
  allowed: readonly UploadKind[] = IMAGE_KINDS,
): string | null {
  if (!dataUri || typeof dataUri !== 'string') {
    return 'Invalid image data.';
  }

  const parsed = parseDataUri(dataUri);
  if (!parsed) {
    return 'Invalid image format. Please upload a valid image file.';
  }
  const allowedMimes: ReadonlySet<string> = new Set(allowed.map((kind) => UPLOAD_KINDS[kind].mime));
  if (!allowedMimes.has(parsed.mime) || !ALLOWED_IMAGE_MIME_TYPES.has(parsed.mime)) {
    const labels = allowed.map((kind) => UPLOAD_KINDS[kind].label).join(', ');
    return `File type "${parsed.mime}" is not allowed. Please upload a ${labels} image.`;
  }

  const check = checkUpload({
    bytes: parsed.bytes,
    allowed,
    maxBytes: MAX_IMAGE_SIZE_BYTES,
    claimedType: parsed.mime,
  });
  if (!check.ok) {
    return check.message === 'The file content does not match its type.'
      ? 'File content does not match the declared image type. Please upload a valid image file.'
      : check.message;
  }
  return null; // valid
}

/**
 * A provider or product icon: the name of a built-in icon, or an uploaded
 * PNG/JPEG/WebP/GIF image or an SVG that can only draw (no scripts, handlers
 * or outside references). Returns `null` when acceptable, else the reason.
 */
export function validateIconValue(value: unknown, fieldLabel = 'Icon'): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return `${fieldLabel}: invalid value.`;
  if (!value.startsWith('data:')) {
    return /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(value) ? null : `${fieldLabel}: unknown icon.`;
  }
  const parsed = parseDataUri(value);
  if (parsed?.mime === 'image/svg+xml') {
    return parsed.bytes.length <= MAX_IMAGE_SIZE_BYTES && isInertSvg(parsed.bytes.toString('utf8'))
      ? null
      : `${fieldLabel}: the SVG must be a plain drawing (no scripts, event handlers or links).`;
  }
  const error = validateImageDataUri(value);
  return error ? `${fieldLabel}: ${error}` : null;
}

/**
 * Validate either a single image data-URI or a JSON-stringified array of them.
 * Returns `null` on success or an error message string.
 */
export function validateImageField(value: string | null | undefined, fieldLabel = 'Image'): string | null {
  if (!value) return null; // optional field

  // Try JSON array first (item images are stored as JSON arrays of data URIs)
  let uris: string[];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) {
      uris = parsed;
    } else {
      uris = [value];
    }
  } catch {
    uris = [value];
  }

  if (uris.length > 10) {
    return `${fieldLabel}: a maximum of 10 images is allowed.`;
  }

  for (let i = 0; i < uris.length; i++) {
    const err = validateImageDataUri(uris[i]!);
    if (err) {
      return uris.length > 1 ? `${fieldLabel} #${i + 1}: ${err}` : `${fieldLabel}: ${err}`;
    }
  }

  return null;
}

export default {
  validateBody,
  loginSchema,
  phoneNumberSchema,
  scoringRulesSchema,
};
