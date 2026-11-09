import { describe, expect, it } from 'vitest';
import {
  checkUpload,
  decodeBase64,
  hasHiddenActiveExtension,
  isInertSvg,
  parseDataUri,
  safeUploadName,
  sniffUpload,
} from './uploads.js';

const bytes = (...values: number[]) => Uint8Array.from(values);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00);
const PDF = new TextEncoder().encode('%PDF-1.7\n');
const WEBP = new TextEncoder().encode('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ');
const RIFF_WAVE = new TextEncoder().encode('RIFF\u0000\u0000\u0000\u0000WAVEfmt ');
const GIF = new TextEncoder().encode('GIF89a..');
const XLSX = bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00);
const PHP = new TextEncoder().encode('<?php system($_GET["c"]); ?>');

describe('upload signatures', () => {
  it('tells a file from its first bytes', () => {
    expect(sniffUpload(JPEG)).toBe('jpeg');
    expect(sniffUpload(PNG)).toBe('png');
    expect(sniffUpload(PDF)).toBe('pdf');
    expect(sniffUpload(WEBP)).toBe('webp');
    expect(sniffUpload(GIF)).toBe('gif');
    expect(sniffUpload(XLSX)).toBe('xlsx');
  });

  it('knows nothing of scripts, other RIFF files or short garbage', () => {
    expect(sniffUpload(PHP)).toBeNull();
    expect(sniffUpload(RIFF_WAVE)).toBeNull();
    expect(sniffUpload(bytes(0xff, 0xd8))).toBeNull();
    expect(sniffUpload(bytes())).toBeNull();
  });
});

describe('upload names', () => {
  it('spots an executable or markup extension hidden in front of the last one', () => {
    expect(hasHiddenActiveExtension('test.php.jpg')).toBe(true);
    expect(hasHiddenActiveExtension('INVOICE.ASPX.pdf')).toBe(true);
    expect(hasHiddenActiveExtension('logo.svg.png')).toBe(true);
    expect(hasHiddenActiveExtension('IMG_2026.11.09.jpg')).toBe(false);
    expect(hasHiddenActiveExtension('www.nibbank.com.et.png')).toBe(false);
    expect(hasHiddenActiveExtension('test.jpg.php')).toBe(false); // last extension: refused elsewhere
  });

  it('keeps one extension, the real one, and no path or unsafe characters', () => {
    expect(safeUploadName('test.php.jpg', 'jpeg')).toBe('test_php.jpg');
    expect(safeUploadName('scan.final.PNG', 'pdf')).toBe('scan_final.pdf');
    expect(safeUploadName('..\\..\\etc\\passwd', 'pdf')).toBe('passwd.pdf');
    expect(safeUploadName('../../a<b>"c".jpeg', 'jpeg')).toBe('a b c.jpg');
    expect(safeUploadName('.htaccess', 'png')).toBe('file.png');
    expect(safeUploadName(null, 'xlsx')).toBe('file.xlsx');
    expect(safeUploadName('report\r\n.pdf', 'pdf')).toBe('report.pdf');
  });
});

describe('checkUpload', () => {
  const images = { allowed: ['jpeg', 'png'] as const, maxBytes: 1024 };

  it('accepts an allowed file and names it by what it is', () => {
    expect(
      checkUpload({ ...images, bytes: JPEG, name: 'photo.jpeg', claimedType: 'image/jpeg' }),
    ).toEqual({ ok: true, kind: 'jpeg', mime: 'image/jpeg', name: 'photo.jpg', size: JPEG.length });
  });

  it('refuses the double extension the assessment uploaded (VA-003)', () => {
    const check = checkUpload({
      ...images,
      bytes: JPEG,
      name: 'test.php.jpg',
      claimedType: 'image/jpeg',
    });
    expect(check).toMatchObject({
      ok: false,
      message: expect.stringContaining('more than one extension'),
    });
  });

  it('refuses a script dressed as an image, whatever its name and claimed type', () => {
    expect(
      checkUpload({ ...images, bytes: PHP, name: 'shell.jpg', claimedType: 'image/jpeg' }).ok,
    ).toBe(false);
  });

  it('refuses content that does not match the claimed type, or a wrong extension', () => {
    expect(checkUpload({ ...images, bytes: PNG, claimedType: 'image/jpeg' }).ok).toBe(false);
    expect(checkUpload({ ...images, bytes: PNG, name: 'logo.gif' }).ok).toBe(false);
    expect(checkUpload({ ...images, bytes: PDF, name: 'doc.png' }).ok).toBe(false);
  });

  it('refuses empty and oversized files', () => {
    expect(checkUpload({ ...images, bytes: bytes() }).ok).toBe(false);
    expect(checkUpload({ ...images, bytes: new Uint8Array(2048).fill(0xff) }).ok).toBe(false);
  });
});

describe('base64 and data URIs', () => {
  it('decodes well-formed base64 only', () => {
    expect(decodeBase64('aGVsbG8=')?.toString()).toBe('hello');
    expect(decodeBase64('aGVs\nbG8=')?.toString()).toBe('hello');
    expect(decodeBase64('aGVsbG8')).toBeNull(); // not padded to a multiple of 4
    expect(decodeBase64('<?php?>=')).toBeNull();
    expect(decodeBase64('')).toBeNull();
  });

  it('reads the declared type and the content of a data URI', () => {
    const uri = `data:image/JPG;base64,${Buffer.from(JPEG).toString('base64')}`;
    expect(parseDataUri(uri)).toEqual({ mime: 'image/jpeg', bytes: Buffer.from(JPEG) });
    expect(parseDataUri('data:image/png,not-base64')).toBeNull();
    expect(parseDataUri('https://example.com/x.png')).toBeNull();
  });
});

describe('SVG icons', () => {
  it('accepts a plain drawing, internal references included', () => {
    expect(
      isInertSvg(
        '<?xml version="1.0"?><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"><use href="#a"/><path d="M0 0h24v24H0z"/></svg>',
      ),
    ).toBe(true);
  });

  it('refuses scripts, handlers, embedded documents and outside references', () => {
    for (const svg of [
      '<svg><script>alert(1)</script></svg>',
      '<svg onload="alert(1)"></svg>',
      '<svg><foreignObject><iframe src="x"/></foreignObject></svg>',
      '<svg><a href="javascript:alert(1)"><path/></a></svg>',
      '<svg><image xlink:href="https://evil.example/x.png"/></svg>',
      '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg>&x;</svg>',
      '<html><body>no svg</body></html>',
    ]) {
      expect(isInertSvg(svg), svg).toBe(false);
    }
  });
});
