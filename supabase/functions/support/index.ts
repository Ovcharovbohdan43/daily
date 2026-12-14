import { adminClient, json, userFromRequest } from '../_shared/auth.ts';

/**
 * Support ticket from the app (Settings → Contact support). Signed-in or not.
 * POST { category, message, email?, meta?, website? }
 *  → 200 { ticket: 'AB12CD34' }
 *  → 400 { error: 'bad_email' | 'bad_message' | 'bad_request' }, 413 { error: 'too_large' },
 *    429 { error: 'too_many' }, 502 { error: 'send_failed' }, 500 { error: 'server_misconfigured' }.
 * The ticket is saved (support_tickets) and e-mailed through Resend to SUPPORT_TO, with Reply-To set
 * to the user's address, so answering the e-mail answers the user.
 * `website` is a honeypot: people leave it empty; a filled one gets a fake «ok» and nothing is sent.
 *
 * Secrets: RESEND_API_KEY (required), SUPPORT_TO (default hello@dailyplannerai.site),
 * SUPPORT_FROM (default «Daily Support <support@dailyplannerai.site>», a verified Resend domain).
 */

const CATEGORIES = new Set(['question', 'bug', 'idea', 'billing', 'account']);
const LABEL: Record<string, string> = { question: 'Question', bug: 'Bug', idea: 'Idea', billing: 'Billing', account: 'Account' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Tickets per hour from one address or one account: enough for a person, too few for a spammer. */
const PER_HOUR = 5;
const MAX_BODY = 12_000;
/** Technical details the app may attach; anything else in `meta` is dropped. */
const META_KEYS = ['app', 'build', 'os', 'device', 'locale', 'timezone', 'pro', 'sync'] as const;

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function cleanMeta(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object') return out;
  for (const k of META_KEYS) {
    const x = (v as Record<string, unknown>)[k];
    if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') out[k] = String(x).slice(0, 80);
  }
  return out;
}

/** One line for the subject: the start of the message, without line breaks. */
function preview(message: string): string {
  const line = message.replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${line.slice(0, 57)}...` : line;
}

async function sendEmail(input: { ticket: string; category: string; message: string; email: string; userId: string | null; meta: Record<string, string> }) {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const to = Deno.env.get('SUPPORT_TO') || 'hello@dailyplannerai.site';
  const from = Deno.env.get('SUPPORT_FROM') || 'Daily Support <support@dailyplannerai.site>';
  const details = Object.entries(input.meta).map(([k, v]) => `${k}: ${v}`);
  const text = [
    input.message,
    '',
    '---',
    `Ticket: ${input.ticket}`,
    `Category: ${LABEL[input.category]}`,
    `From: ${input.email}`,
    `Account: ${input.userId ?? 'not signed in'}`,
    ...details,
  ].join('\n');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [to],
      reply_to: input.email,
      subject: `[Daily #${input.ticket}] ${LABEL[input.category]}: ${preview(input.message)}`,
      text,
    }),
  });
  if (!res.ok) throw new Error(`resend ${res.status} ${(await res.text()).slice(0, 300)}`);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ error: 'too_large' }, 413);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: 'bad_request' }, 400);
    }
    if (typeof body.website === 'string' && body.website.trim()) return json({ ticket: 'OK' }); // bot

    const category = typeof body.category === 'string' && CATEGORIES.has(body.category) ? body.category : null;
    if (!category) return json({ error: 'bad_request' }, 400);
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (message.length < 5 || message.length > 5000) return json({ error: 'bad_message' }, 400);

    const user = await userFromRequest(req).catch(() => null);
    const typed = typeof body.email === 'string' ? body.email.trim() : '';
    const email = typed || user?.email || '';
    if (email.length > 254 || !EMAIL.test(email)) return json({ error: 'bad_email' }, 400);

    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
    const salt = Deno.env.get('WAITLIST_SALT') ?? Deno.env.get('SUPABASE_URL') ?? '';
    const ipHash = await sha256(`support|${salt}|${ip}`);

    const db = adminClient();
    const since = new Date(Date.now() - 3600_000).toISOString();
    const recent = db.from('support_tickets').select('id', { count: 'exact', head: true }).gte('created_at', since);
    const { count, error: countError } = await (user ? recent.or(`ip_hash.eq.${ipHash},user_id.eq.${user.id}`) : recent.eq('ip_hash', ipHash));
    if (countError) throw countError;
    if ((count ?? 0) >= PER_HOUR) return json({ error: 'too_many' }, 429);

    const meta = cleanMeta(body.meta);
    const { data, error } = await db
      .from('support_tickets')
      .insert({ user_id: user?.id ?? null, email, category, message, meta, ip_hash: ipHash })
      .select('id')
      .single();
    if (error) throw error;
    const ticket = String(data.id).replace(/-/g, '').slice(0, 8).toUpperCase();

    try {
      await sendEmail({ ticket, category, message, email, userId: user?.id ?? null, meta });
    } catch (e) {
      console.error('[support] send', e);
      return json({ error: 'send_failed' }, 502);
    }
    await db.from('support_tickets').update({ sent_at: new Date().toISOString() }).eq('id', data.id);
    return json({ ticket });
  } catch (e) {
    console.error('[support]', e);
    return json({ error: 'server_misconfigured' }, 500);
  }
});
