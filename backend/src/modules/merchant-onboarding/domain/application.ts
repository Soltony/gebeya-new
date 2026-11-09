/**
 * A merchant application's life:
 *
 *   DRAFT ──submit──► IN_REVIEW ──approve──► APPROVAL_PENDING ──checker──► APPROVED
 *     │                 │  ▲  │                    │ checker rejects
 *     │                 │  │  └──► APPROVED        └──────────► IN_REVIEW
 *     │                 │  │       (no dual control)
 *     │       ask info  ▼  │ resubmit
 *     │           INFO_REQUESTED
 *     │
 *     └──submit──► DECLINED / APPROVED (decided on their own, as the policy says)
 *
 * Staff decline from IN_REVIEW or INFO_REQUESTED; the applicant withdraws an
 * open application (not while a checker is deciding it).
 */

export const APPLICATION_STATUSES = [
  'DRAFT',
  'IN_REVIEW',
  'INFO_REQUESTED',
  'APPROVAL_PENDING',
  'APPROVED',
  'DECLINED',
  'WITHDRAWN',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** One open application per phone: a new one can start only when none of these exists. */
export const OPEN_STATUSES: readonly ApplicationStatus[] = [
  'DRAFT',
  'IN_REVIEW',
  'INFO_REQUESTED',
  'APPROVAL_PENDING',
];

/** The applicant may change answers and files. */
export const EDITABLE_STATUSES: readonly ApplicationStatus[] = ['DRAFT', 'INFO_REQUESTED'];

/** The applicant may withdraw. */
export const WITHDRAWABLE_STATUSES: readonly ApplicationStatus[] = [
  'DRAFT',
  'IN_REVIEW',
  'INFO_REQUESTED',
];

/** A reviewer may decline. */
export const DECLINABLE_STATUSES: readonly ApplicationStatus[] = ['IN_REVIEW', 'INFO_REQUESTED'];

export const isOpen = (status: string) => (OPEN_STATUSES as readonly string[]).includes(status);
export const isEditable = (status: string) =>
  (EDITABLE_STATUSES as readonly string[]).includes(status);

/** Who did something to an application. */
export type ActorType = 'APPLICANT' | 'STAFF' | 'SYSTEM';

/** The id recorded when the system decides on its own. */
export const SYSTEM_ACTOR = 'SYSTEM';

export const EVENT_TYPES = [
  'CREATED',
  'SUBMITTED',
  'RESUBMITTED',
  'INFO_REQUESTED',
  'REEVALUATED',
  'NOTE',
  'APPROVAL_SUBMITTED',
  'APPROVAL_REJECTED',
  'APPROVED',
  'DECLINED',
  'WITHDRAWN',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Characters of application references: no 0/O or 1/I to misread. */
const REFERENCE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** MA-XXXXXX from six random bytes. */
export function referenceFrom(bytes: Uint8Array): string {
  let code = '';
  for (const byte of bytes.slice(0, 6))
    code += REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length];
  return `MA-${code}`;
}

/** 251XXXXXXXXX → 0XXXXXXXXX, the form staff accounts and merchants keep phone numbers in. */
export function localPhone(phone: string): string {
  return phone.startsWith('251') ? `0${phone.slice(3)}` : phone;
}

/** The spellings a phone number may be stored under elsewhere (users, borrowers, accounts). */
export function phoneSpellings(phone: string): string[] {
  const national = phone.startsWith('251') ? phone.slice(3) : phone.replace(/^0/, '');
  return [`251${national}`, `+251${national}`, `0${national}`, national];
}

// ── Uploaded files ──────────────────────────────────────────────────────────

export const CONTENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

/** The kind of file a policy question accepts (policy.ts FILE_KINDS) for a content type. */
export function fileKindOf(type: ContentType): 'pdf' | 'image' {
  return type === 'application/pdf' ? 'pdf' : 'image';
}

const startsWith = (bytes: Uint8Array, prefix: number[], offset = 0) =>
  prefix.every((b, i) => bytes[offset + i] === b);

/** What a file really is, read from its first bytes (never from its name or the browser's word). */
export function sniffContentType(bytes: Uint8Array): ContentType | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8))
    return 'image/webp'; // RIFF....WEBP
  return null;
}

/**
 * A file name safe to show and to send back as a download name: one
 * extension, the file's real one ("scan.final.png" holding a PDF → "scan_final.pdf").
 */
export function cleanFileName(name: string, type: ContentType): string {
  const extension = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  }[type];
  const base = name
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/\.+/g, '_')
    .trim()
    .slice(0, 120);
  return `${base || 'document'}.${extension}`;
}

/** Every file of one application together. */
export const MAX_APPLICATION_FILES = 40;
export const MAX_APPLICATION_BYTES = 60 * 1024 * 1024;
