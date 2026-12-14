/**
 * The support reply e-mail the user receives: the same look as the auth e-mails (cream page, white
 * card with a pink top, Daily the mascot; see scripts/emails/render.ts), with the agent's text, the
 * user's original message quoted, and a footer. Pure, so tests can import it.
 */
import type { Lang } from './templates.ts';

/** Public bucket `email` (migration 20261216120000_email_assets.sql), same files as the auth e-mails. */
export const ASSETS_URL = 'https://pcrlfulofryrayvywbzl.supabase.co/storage/v1/object/public/email';
const MASCOT = { file: 'mascot.png', width: 140, height: 175 };

const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const C = { page: '#FBF7E6', card: '#FFFFFF', pink: '#F7487A', text: '#1C1C1E', body: '#3A3A40', muted: '#8A8A92', footer: '#9A9AA2', quoteBg: '#FBF1B4', quoteBorder: '#F2C94C' };

const T = {
  ru: {
    title: 'Ответ поддержки Daily',
    yours: (n: string) => `Ваше обращение #${n}`,
    note: 'Нужно что-то ещё? Просто ответьте на это письмо.',
    footer: (email: string) => `Daily, ежедневник с ассистентом. Письмо отправлено на ${email}.`,
  },
  en: {
    title: 'Daily support',
    yours: (n: string) => `Your request #${n}`,
    note: 'Need anything else? Just reply to this e-mail.',
    footer: (email: string) => `Daily, the planner with an assistant. Sent to ${email}.`,
  },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Paragraphs from blank lines, line breaks inside them kept. */
function paragraphs(text: string, style: string): string {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;${style}">${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function subjectFor(lang: Lang, ticket: string): string {
  return lang === 'ru' ? `Ответ поддержки Daily · обращение #${ticket}` : `Daily support · request #${ticket}`;
}

/** The reply as HTML and as plain text (for clients that show text only). */
export function replyEmail(input: { lang: Lang; ticket: string; text: string; original: string; email: string }): { html: string; text: string } {
  const t = T[input.lang];
  const original = input.original.length > 1500 ? `${input.original.slice(0, 1497)}...` : input.original;
  const preheader = input.text.trim().split('\n').find((l) => l.trim()) ?? t.title;
  const row = (style: string, html: string, align = 'left') => `<tr><td align="${align}" style="${style}">${html}</td></tr>`;
  const html = `<!DOCTYPE html>
<html lang="${input.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>Daily</title></head>
<body style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.page};opacity:0">${esc(preheader)}&#8203;&#847;&#8203;&#847;&#8203;&#847;&#8203;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:${C.card};border-radius:24px;border-top:6px solid ${C.pink}">
${row('padding:28px 32px 4px', `<img src="${ASSETS_URL}/${MASCOT.file}" width="${MASCOT.width}" height="${MASCOT.height}" alt="Daily" style="display:block;border:0;width:${MASCOT.width}px;max-width:100%;height:auto">`, 'center')}
${row(`padding:8px 32px 18px;font:700 22px/1.3 ${SANS};color:${C.text}`, esc(t.title), 'center')}
${row(`padding:0 32px 4px;font:400 16px/1.55 ${SANS};color:${C.body}`, paragraphs(input.text, ''))}
${row(
  'padding:8px 32px 0',
  `<div style="background:${C.quoteBg};border-left:4px solid ${C.quoteBorder};border-radius:12px;padding:12px 16px">
<div style="font:600 12px/1.4 ${SANS};color:${C.muted};margin-bottom:6px">${esc(t.yours(input.ticket))}</div>
<div style="font:400 14px/1.5 ${SANS};color:${C.body};white-space:pre-wrap">${esc(original)}</div></div>`,
)}
${row(`padding:18px 32px 28px;font:400 14px/1.5 ${SANS};color:${C.muted}`, esc(t.note), 'center')}
</table>
<p style="margin:20px 0 0;font:400 12px/1.5 ${SANS};color:${C.footer}">${esc(t.footer(input.email))}</p>
</td></tr></table>
</body></html>
`;
  const text = `${input.text.trim()}\n\n${t.note}\n\n— ${t.yours(input.ticket)}\n${original
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n')}\n\n${t.footer(input.email)}`;
  return { html, text };
}
