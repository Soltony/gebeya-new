import { Inject, Injectable } from '@nestjs/common';
import {
  MAIL_TRANSPORT,
  type MailAttachment,
  type MailDraft,
  type Mailer,
  type MailTransport,
} from '#core/application/ports/mail.port.js';
import {
  SETTINGS,
  type Settings,
  type SettingValue,
} from '#core/application/ports/settings.port.js';
import { DEFAULT_MAIL_LOGO_PNG } from './mail-logo.js';

const escapeHtml = (text: string): string =>
  text.replaceAll(/[&<>"']/g, (c) => `&#${c.codePointAt(0)};`);

/** Escaped text with its line breaks kept. */
const lines = (text: string): string => escapeHtml(text).replaceAll('\n', '<br>');

/** Content-ID of the logo embedded in every e-mail. */
export const MAIL_LOGO_CID = 'logo@nibtera-gebeya';

// The sign-in page's palette (frontend globals.css brand tokens).
const GOLD = '#feb914';
const GOLD_SOFT = '#fff8e5';
const INK = '#1b1a19';
const TEXT = '#3b3a39';
const MUTED = '#8a8886';
const LINE = '#efe6da';
const PAGE = '#f6f1ea';
const FONT = "'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export interface MailBranding {
  /** Product the e-mail comes from ("Nibtera Gebeya"), shown above the company name. */
  productName?: string;
  companyName: string;
  footer: string;
  accentColor: string;
  /** Source of the logo at the top (a `cid:` reference to an embedded image); none when empty. */
  logoSrc?: string;
}

/** Plain-text version: every mail client can read it and it is what gets logged in development. */
export function renderMailText(draft: MailDraft, brand: MailBranding): string {
  const signature = [brand.productName, brand.companyName]
    .filter((name, i, all) => name && all.indexOf(name) === i)
    .join(', ');
  return [
    draft.toName ? `Hello ${draft.toName},` : 'Hello,',
    '',
    ...draft.paragraphs.flatMap((p) => [p, '']),
    ...(draft.action ? [`${draft.action.label}: ${draft.action.url}`, ''] : []),
    ...(draft.note ? [draft.note, ''] : []),
    `— ${signature}`,
    ...(brand.footer ? ['', brand.footer] : []),
  ].join('\n');
}

/**
 * HTML version, in the look of the sign-in page: gold top strip, the logo and
 * product name over the company name, a gold button. Tables, inline styles and
 * bgcolor attributes only: that is what mail clients (Outlook included) render
 * reliably. All text is escaped.
 */
export function renderMailHtml(draft: MailDraft, brand: MailBranding): string {
  const accent = brand.accentColor;
  const title = brand.productName || brand.companyName;
  const byline = brand.productName && brand.companyName !== title ? brand.companyName : '';
  const paragraph = (text: string): string =>
    `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${TEXT}">${lines(text)}</p>`;

  const preheader = draft.paragraphs[0]
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${PAGE}">${escapeHtml(draft.paragraphs[0])}</div>`
    : '';
  const logo = brand.logoSrc
    ? `<img src="${escapeHtml(brand.logoSrc)}" width="56" height="56" alt="" style="display:block;margin:0 auto 12px;width:56px;height:56px;border:0;outline:none">`
    : '';
  const url = draft.action ? escapeHtml(draft.action.url) : '';
  const action = draft.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px"><tr>
<td align="center" bgcolor="${GOLD}" style="background:${GOLD};border-radius:8px"><a href="${url}" target="_blank" style="display:inline-block;padding:13px 28px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:600;color:${INK};text-decoration:none;border-radius:8px">${escapeHtml(draft.action.label)}</a></td>
</tr></table>
<p style="margin:0 0 20px;font-size:12px;line-height:18px;color:${MUTED}">Button not working? Copy this link into your browser:<br><a href="${url}" target="_blank" style="color:${accent};word-break:break-all">${url}</a></p>`
    : '';
  const note = draft.note
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 12px"><tr>
<td bgcolor="${GOLD_SOFT}" style="background:${GOLD_SOFT};border-left:3px solid ${GOLD};border-radius:6px;padding:12px 16px;font-size:13px;line-height:20px;color:#5c4813">${lines(draft.note)}</td>
</tr></table>`
    : '';

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(draft.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${PAGE};-webkit-text-size-adjust:100%">
${preheader}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background:${PAGE}"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:12px;font-family:${FONT}">
<tr><td height="6" bgcolor="${GOLD}" style="height:6px;line-height:6px;font-size:0;background:${GOLD};border-radius:12px 12px 0 0">&nbsp;</td></tr>
<tr><td align="center" style="padding:28px 32px 22px;border-bottom:1px solid ${LINE}">
${logo}
<div style="font-size:20px;line-height:26px;font-weight:700;color:${accent}">${escapeHtml(title)}</div>
${byline ? `<div style="margin-top:2px;font-size:13px;line-height:18px;color:#9b7b5b">${escapeHtml(byline)}</div>` : ''}
</td></tr>
<tr><td style="padding:28px 32px 12px">
<h1 style="margin:0 0 20px;font-size:22px;line-height:30px;font-weight:700;color:${INK}">${escapeHtml(draft.heading ?? draft.subject)}</h1>
${paragraph(draft.toName ? `Hello ${draft.toName},` : 'Hello,')}
${draft.paragraphs.map((p) => paragraph(p)).join('\n')}
${action}
${note}
</td></tr>
<tr><td bgcolor="#faf7f2" style="padding:18px 32px 22px;background:#faf7f2;border-top:1px solid ${LINE};border-radius:0 0 12px 12px;font-size:12px;line-height:18px;color:${MUTED}">
${brand.footer ? `<p style="margin:0 0 6px">${lines(brand.footer)}</p>` : ''}
<p style="margin:0">&copy; ${new Date().getFullYear()} ${escapeHtml(brand.companyName)}</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

/** The uploaded Logo setting (a PNG or JPEG data URI), if there is one. */
function uploadedLogo(value: SettingValue | undefined): Omit<MailAttachment, 'cid'> | null {
  if (typeof value !== 'string') return null;
  const match = /^data:image\/(png|jpeg);base64,(.+)$/.exec(value);
  if (!match) return null;
  return {
    filename: match[1] === 'png' ? 'logo.png' : 'logo.jpg',
    content: Buffer.from(match[2]!, 'base64'),
    contentType: `image/${match[1]}`,
  };
}

/**
 * Renders a MailDraft in the product layout and hands it to the transport.
 * Product and company name, logo, sender name, reply-to, footer and accent
 * colour come from the runtime settings, so an administrator changes them
 * without a deployment. The logo travels inside the message (Content-ID).
 */
@Injectable()
export class BrandedMailer implements Mailer {
  constructor(
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
    @Inject(SETTINGS) private readonly settings: Settings,
  ) {}

  async send(draft: MailDraft): Promise<void> {
    const values = await this.settings.all();
    const text = (key: string): string => {
      const value = values[key];
      return typeof value === 'string' ? value : '';
    };
    const brand: MailBranding = {
      productName: text('company.productName'),
      companyName: text('company.name'),
      footer: text('mail.footer'),
      accentColor: text('documents.accentColor') || '#8B4E20',
      logoSrc: `cid:${MAIL_LOGO_CID}`,
    };
    const logo = uploadedLogo(values['company.logo']) ?? {
      filename: 'logo.png',
      content: DEFAULT_MAIL_LOGO_PNG,
      contentType: 'image/png',
    };
    await this.transport.send({
      to: draft.to,
      toName: draft.toName,
      subject: draft.subject,
      text: renderMailText(draft, brand),
      html: renderMailHtml(draft, brand),
      fromName: text('mail.fromName') || undefined,
      replyTo: text('mail.replyTo') || undefined,
      attachments: [{ ...logo, cid: MAIL_LOGO_CID }, ...(draft.attachments ?? [])],
    });
  }
}
