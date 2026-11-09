/**
 * Checks for files people upload, shared by every route that takes one:
 *
 *  - what a file is comes from its first bytes (its signature), never from
 *    its name or the type the browser claims;
 *  - base64 content must be well-formed, not merely decodable;
 *  - a name hiding a script, executable or markup extension in front of its
 *    last one ("invoice.php.jpg") is refused;
 *  - the name kept is the client's base name, made safe, with the extension
 *    of what the file really is ("photo.v2.jpeg" → "photo_v2.jpg").
 *
 * Uploads are stored in the database and served with their checked type and
 * `nosniff`, never from a web root, so nothing uploaded is ever executed.
 */

export const UPLOAD_KINDS = {
  pdf: { mime: 'application/pdf', extensions: ['pdf'], label: 'PDF' },
  jpeg: { mime: 'image/jpeg', extensions: ['jpg', 'jpeg'], label: 'JPEG' },
  png: { mime: 'image/png', extensions: ['png'], label: 'PNG' },
  gif: { mime: 'image/gif', extensions: ['gif'], label: 'GIF' },
  webp: { mime: 'image/webp', extensions: ['webp'], label: 'WebP' },
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extensions: ['xlsx'],
    label: 'Excel (.xlsx)',
  },
} as const;

export type UploadKind = keyof typeof UPLOAD_KINDS;

export const IMAGE_KINDS: readonly UploadKind[] = ['jpeg', 'png', 'gif', 'webp'];

const startsWith = (bytes: Uint8Array, prefix: readonly number[], offset = 0): boolean =>
  bytes.length >= offset + prefix.length && prefix.every((b, i) => bytes[offset + i] === b);

/** What a file is, read from its first bytes; null when it is none of UPLOAD_KINDS. */
export function sniffUpload(bytes: Uint8Array): UploadKind | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // %PDF-
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  // GIF87a / GIF89a
  if (
    startsWith(bytes, [0x47, 0x49, 0x46, 0x38]) &&
    [0x37, 0x39].includes(bytes[4]!) &&
    bytes[5] === 0x61
  )
    return 'gif';
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8))
    return 'webp'; // RIFF....WEBP
  // A ZIP container: the workbook reader rejects one that is not a workbook.
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return 'xlsx';
  return null;
}

/**
 * Extensions of files that run or render as active content somewhere (server
 * scripts, executables, markup). Kept in step with the web app's pickers
 * (frontend shared/lib/file-names.ts).
 */
const ACTIVE_EXTENSIONS = new Set(
  [
    'php php3 php4 php5 php7 php8 phtml pht phar phps asp aspx ascx ashx asmx axd cer asa',
    'jsp jspx jsw jsv jspf cfm cfml cgi pl py pyc rb sh bash zsh ksh csh ps1 psm1 psd1',
    'bat cmd exe dll msi msp scr pif vb vbs vbe js mjs cjs jse wsf wsh wsc hta jar war',
    'html htm xhtml shtml shtm stm svg svgz xml xsl xslt swf lnk reg cpl scf htaccess',
  ]
    .join(' ')
    .split(' '),
);

/** The last path segment of a client's file name. */
const baseNameOf = (name: string): string => name.split(/[\\/]/).pop() ?? '';

/** The extensions of a name, lower-case ("a.tar.gz" → ["tar", "gz"]). */
const extensionsOf = (name: string): string[] => baseNameOf(name).toLowerCase().split('.').slice(1);

/** Whether a script, executable or markup extension hides in front of the last one. */
export function hasHiddenActiveExtension(name: string): boolean {
  return extensionsOf(name)
    .slice(0, -1)
    .some((ext) => ACTIVE_EXTENSIONS.has(ext));
}

/**
 * The name to keep for an upload whose content is `kind`: the client's base
 * name without its extensions and unsafe characters, plus the extension of
 * what the file really is. "test.php.jpg" → "test_php.jpg".
 */
export function safeUploadName(
  name: string | null | undefined,
  kind: UploadKind,
  fallback = 'file',
) {
  const parts = baseNameOf(name ?? '')
    // eslint-disable-next-line no-control-regex -- control characters are what is removed
    .replace(/[\u0000-\u001f\u007f]+/g, '')
    .replace(/[<>:"|?*;=]+/g, ' ')
    .split('.');
  if (parts.length > 1) parts.pop(); // the client's extension: replaced below
  const stem = parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('_')
    .replace(/\s+/g, ' ')
    .slice(0, 100)
    .trim();
  return `${stem || fallback}.${UPLOAD_KINDS[kind].extensions[0]}`;
}

/** A MIME type as clients write it, compared form: lower-case, no parameters, jpg → jpeg. */
export function normalizeMime(type: string): string {
  const mime = type.split(';')[0]!.trim().toLowerCase();
  return mime === 'image/jpg' || mime === 'image/pjpeg' ? 'image/jpeg' : mime;
}

/** Strict base64 (as browsers' FileReader writes it); null for anything else. */
export function decodeBase64(text: string): Buffer | null {
  const compact = text.replace(/\s+/g, '');
  if (!compact || compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null;
  return Buffer.from(compact, 'base64');
}

/** A `data:<type>;base64,<content>` URI, decoded; null when it is not one. */
export function parseDataUri(value: string): { mime: string; bytes: Buffer } | null {
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,(.*)$/is.exec(value);
  if (!match) return null;
  const bytes = decodeBase64(match[2]!);
  return bytes ? { mime: normalizeMime(match[1]!), bytes } : null;
}

export type UploadCheck =
  | { ok: true; kind: UploadKind; mime: string; name: string; size: number }
  | { ok: false; message: string };

const megabytes = (bytes: number) => `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;

/**
 * Checks an uploaded file: size, content signature among `allowed`, the
 * client's name (allowed last extension, nothing hidden in front of it) and,
 * when the client claimed a type, that the content agrees with it.
 */
export function checkUpload(input: {
  bytes: Uint8Array;
  allowed: readonly UploadKind[];
  maxBytes: number;
  name?: string | null;
  claimedType?: string | null;
}): UploadCheck {
  const { bytes, allowed, maxBytes, name, claimedType } = input;
  const refuse = (message: string): UploadCheck => ({ ok: false, message });
  if (bytes.length === 0) return refuse('The file is empty.');
  if (bytes.length > maxBytes) return refuse(`The file is larger than ${megabytes(maxBytes)}.`);
  const labels = allowed.map((kind) => UPLOAD_KINDS[kind].label).join(', ');
  const kind = sniffUpload(bytes);
  if (!kind || !allowed.includes(kind)) return refuse(`Upload a ${labels} file.`);
  if (name) {
    if (hasHiddenActiveExtension(name)) {
      return refuse(
        'The file name has more than one extension. Rename it so it ends in a single extension.',
      );
    }
    const extension = extensionsOf(name).at(-1);
    const extensions = allowed.flatMap((k) => UPLOAD_KINDS[k].extensions);
    if (!extension || !(extensions as readonly string[]).includes(extension)) {
      return refuse(`The file name must end in ${extensions.map((e) => `.${e}`).join(', ')}.`);
    }
  }
  if (claimedType && normalizeMime(claimedType) !== UPLOAD_KINDS[kind].mime) {
    return refuse('The file content does not match its type.');
  }
  return {
    ok: true,
    kind,
    mime: UPLOAD_KINDS[kind].mime,
    name: safeUploadName(name, kind),
    size: bytes.length,
  };
}

/**
 * An SVG icon that can only draw: no scripts, event handlers, embedded
 * documents, entity declarations or references outside the file. (Icons are
 * shown through <img>, which runs nothing; this keeps them inert anywhere.)
 */
export function isInertSvg(markup: string): boolean {
  if (!/<svg[\s>]/i.test(markup)) return false;
  // An href may only point inside the file: quoted or not, it must start with "#".
  return !/<script|<foreignobject|<iframe|<embed|<object|<!entity|\bon[a-z]+\s*=|javascript:|href\s*=\s*(?:["'](?!#)|[^"'#\s>])/i.test(
    markup,
  );
}
