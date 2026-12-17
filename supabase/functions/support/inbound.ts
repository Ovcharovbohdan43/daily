/**
 * PURE helpers for e-mails received at the support inbox (Resend Receiving, `email.received` webhook).
 * No Deno or database here, so tests/support-inbound.test.ts runs them under Node.
 */

/** Webhooks older or newer than this are refused (replays). Svix leaves the number to us. */
export const SIGNATURE_TOLERANCE_S = 5 * 60;

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * Resend signs webhooks the Svix way: HMAC-SHA256 over `${svix-id}.${svix-timestamp}.${raw body}`,
 * keyed with the base64 part of the `whsec_…` secret; `svix-signature` holds space-separated
 * `v1,<base64>` entries, any of which may match. `raw` must be the body exactly as received.
 */
export async function verifyWebhook(
  raw: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  secret: string,
  nowS = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !secret) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowS - ts) > SIGNATURE_TOLERANCE_S) return false;
  let keyBytes: Uint8Array<ArrayBuffer>;
  try {
    keyBytes = base64ToBytes(secret.startsWith('whsec_') ? secret.slice(6) : secret);
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${raw}`)));
  for (const entry of signature.split(' ')) {
    const [version, value] = entry.split(',', 2);
    if (version !== 'v1' || !value) continue;
    try {
      if (sameBytes(base64ToBytes(value), expected)) return true;
    } catch {
      // not base64: try the next one
    }
  }
  return false;
}

/** The ticket number from a subject: «[Daily #AB12CD34]», «обращение #AB12CD34», «Re: …#ab12cd34». */
export function ticketFromSubject(subject: string): string | null {
  const m = subject.match(/#([0-9a-f]{8})(?![0-9a-z])/i);
  return m ? m[1].toUpperCase() : null;
}

/**
 * Ticket numbers are the first 8 hex digits of the ticket's uuid: the uuid range that holds them,
 * for a lookup without a text column.
 */
export function ticketIdRange(ticket: string): [string, string] {
  const p = ticket.toLowerCase();
  return [`${p}-0000-0000-0000-000000000000`, `${p}-ffff-ffff-ffff-ffffffffffff`];
}

/** The bare address from «Name <a@b.c>» or «a@b.c», lower-cased. */
export function bareAddress(value: string): string {
  const m = value.match(/<([^>]+)>/);
  return (m ? m[1] : value).trim().toLowerCase();
}

/** Lines that start the quoted earlier message in replies from common mail apps. */
const QUOTE_START = [
  /^On .+wrote:\s*$/i, // Gmail, Apple Mail (en)
  // «чт, 17 дек. 2026 г. в 12:00, Daily <a@b.c>:», «17.12.2026, 12:00, "Daily" <a@b.c> написал(а):»:
  // a date and an address, ending with a colon (Gmail, Apple Mail, Yandex in Russian and others).
  /^.*\d.*[^\s<>@]+@[^\s<>@]+.*:\s*$/,
  /^-{2,}\s*(Original Message|Исходное сообщение|Пересылаемое сообщение|Forwarded message)\s*-{2,}/i,
  /^_{5,}\s*$/, // Outlook separator
  /^(From|От):\s.+/i, // Outlook header block
];

/** The new part of a reply: everything before the quoted history. Falls back to the whole text. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('>') || QUOTE_START.some((re) => re.test(line))) {
      end = i;
      break;
    }
  }
  const fresh = lines.slice(0, end).join('\n').trim();
  return fresh || text.trim();
}

/** Plain text from HTML, for e-mails that come without a text part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface ReceivedEmail {
  from: string;
  to: string[];
  subject: string;
  html: string | null;
  text: string | null;
  replyTo: string[];
  attachments: { filename: string; size?: number }[];
}

/**
 * The copy sent to the support person's own mailbox: a short header (who wrote, to which address,
 * which ticket), then the original message. Reply-To is the original sender, so «Reply» in the
 * mailbox answers them directly.
 */
export function forwardEmail(input: { mail: ReceivedEmail; ticket: string | null; isUserReply: boolean; replyPage: string | null }): {
  subject: string;
  html: string;
  text: string;
  replyTo: string;
} {
  const { mail, ticket, isUserReply, replyPage } = input;
  const replyTo = mail.replyTo[0] || mail.from;
  const subject = isUserReply && ticket ? `[Daily #${ticket}] User replied: ${mail.subject}` : `Fwd: ${mail.subject || '(no subject)'}`;
  const files = mail.attachments.map((a) => a.filename).filter(Boolean);
  const rows: [string, string][] = [
    ['From', mail.from],
    ['To', mail.to.join(', ')],
    ...(ticket ? ([['Ticket', `#${ticket}${isUserReply ? ' (reply from the user)' : ''}`]] as [string, string][]) : []),
    ...(files.length ? ([['Attachments', `${files.join(', ')} (open in Resend: Emails, Receiving)`]] as [string, string][]) : []),
  ];
  const body = mail.html ?? `<pre style="white-space:pre-wrap;font:14px/1.5 -apple-system,Segoe UI,sans-serif">${esc(mail.text ?? '')}</pre>`;
  const html = [
    '<div style="font:13px/1.5 -apple-system,Segoe UI,sans-serif;color:#6B6F78;border:1px solid #E2E2E8;border-radius:10px;padding:12px 14px;margin:0 0 16px">',
    ...rows.map(([k, v]) => `<div><b style="color:#111114">${esc(k)}:</b> ${esc(v)}</div>`),
    replyPage ? `<div style="margin-top:8px"><a href="${esc(replyPage)}" style="color:#2F6BFF">Answer in the Daily style</a></div>` : '',
    '</div>',
    body,
  ].join('\n');
  const text = [
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(replyPage ? [`Answer in the Daily style: ${replyPage}`] : []),
    '',
    '---',
    '',
    mail.text ?? htmlToText(mail.html ?? ''),
  ].join('\n');
  return { subject: subject.slice(0, 250), html, text, replyTo };
}
