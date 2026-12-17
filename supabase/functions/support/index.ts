import { adminClient, json, userFromRequest } from '../_shared/auth.ts';
import { replyEmail, subjectFor } from './email.ts';
import { bareAddress, forwardEmail, htmlToText, type ReceivedEmail, stripQuoted, ticketFromSubject, ticketIdRange, verifyWebhook } from './inbound.ts';
import { type Category, type Lang, replyDrafts, replyKinds, replyLabel, replyPageLink, ticketHtml, ticketLang } from './templates.ts';

/**
 * Support tickets: the app sends them, the support inbox gets them, the reply page answers them.
 *
 * New ticket, from the app (Settings → Contact support). Signed-in or not.
 * POST { category, message, email?, meta?, website? }
 *  → 200 { ticket: 'AB12CD34' }
 *  → 400 { error: 'bad_email' | 'bad_message' | 'bad_request' }, 413 { error: 'too_large' },
 *    429 { error: 'too_many' }, 502 { error: 'send_failed' }, 500 { error: 'server_misconfigured' }.
 * The ticket is saved (support_tickets) and e-mailed through Resend to SUPPORT_TO, with Reply-To set
 * to the user's address, so answering the e-mail answers the user.
 * `website` is a honeypot: people leave it empty; a filled one gets a fake «ok» and nothing is sent.
 *
 * Reply, from landing/support-reply.html (opened by a button in the ticket e-mail). Every call
 * carries { id, k }: k is an HMAC of the ticket id, so only someone holding the ticket e-mail can reply.
 * POST { action: 'ticket', id, k }               → { ticket, category, email, message, lang, meta, created_at, drafts, replies }
 * POST { action: 'preview', id, k, text, lang }  → { html, subject }
 * POST { action: 'reply', id, k, text, lang }    → { ok: true } — the reply e-mail goes to the user
 *   through Resend, in the Daily style (email.ts), with Reply-To = SUPPORT_TO; it is saved in support_replies.
 *  → 403 { error: 'bad_key' }, 404 { error: 'not_found' }, 400 { error: 'bad_text' }.
 * The ticket's history (`replies`) holds both sides: { from: 'support' | 'user', created_at, lang, text }.
 *
 * Received e-mail, from Resend (webhook `email.received` for the SUPPORT_TO inbox, Resend Receiving).
 * Recognised by its `svix-id` header and checked against RESEND_WEBHOOK_SECRET. The e-mail is fetched
 * from Resend, saved in support_inbound and forwarded to SUPPORT_FORWARD_TO with Reply-To = its sender.
 * One whose subject holds a ticket number and that comes from that ticket's address is the user's
 * answer: it joins the ticket's history. → 200 { ok }, 401 { error: 'bad_signature' };
 * 502 when Resend cannot be reached, so Resend retries the webhook (support_inbound keeps it single).
 *
 * Secrets: RESEND_API_KEY (required), SUPPORT_TO (default hello@dailyplannerai.site),
 * RESEND_WEBHOOK_SECRET (the webhook's signing secret, whsec_...; received e-mail is refused without it),
 * SUPPORT_FORWARD_TO (the support person's own mailbox; unset: received e-mail is only saved),
 * SUPPORT_FROM (default «Daily Support <support@dailyplannerai.site>», a verified Resend domain),
 * SUPPORT_SITE (default https://dailyplannerai.site, where the reply page lives),
 * SUPPORT_REPLY_SECRET (signs reply links; the service role key when unset).
 */

const CATEGORIES = new Set(['question', 'bug', 'idea', 'billing', 'account']);
const LABEL: Record<string, string> = { question: 'Question', bug: 'Bug', idea: 'Idea', billing: 'Billing', account: 'Account' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Tickets per hour from one address or one account: enough for a person, too few for a spammer. */
const PER_HOUR = 5;
/** A ticket (5k chars) or a reply (10k chars) with room for JSON escaping. */
const MAX_BODY = 40_000;
/** Technical details the app may attach; anything else in `meta` is dropped. */
const META_KEYS = ['app', 'build', 'os', 'device', 'locale', 'timezone', 'pro', 'sync'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SITE = () => Deno.env.get('SUPPORT_SITE') || 'https://dailyplannerai.site';
const SUPPORT_TO = () => Deno.env.get('SUPPORT_TO') || 'hello@dailyplannerai.site';
const SUPPORT_FROM = () => Deno.env.get('SUPPORT_FROM') || 'Daily Support <support@dailyplannerai.site>';
/** A received e-mail with its metadata: Resend sends only metadata, so this is plenty. */
const MAX_WEBHOOK_BODY = 256_000;

/** The reply page is on the site; the app calls without an Origin. */
const ORIGINS = new Set(['https://dailyplannerai.site', 'https://www.dailyplannerai.site']);
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function cors(origin: string | null): Record<string, string> {
  if (!origin || !(ORIGINS.has(origin) || LOCAL.test(origin))) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

/** Proof that a reply link came from our ticket e-mail: HMAC-SHA256 of the ticket id, 32 hex chars. */
async function replyKey(id: string): Promise<string> {
  const secret = Deno.env.get('SUPPORT_REPLY_SECRET') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_URL') || '';
  if (!secret) throw new Error('no secret for reply links');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`support-reply|${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(id));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const ticketNo = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase();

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

async function resend(payload: Record<string, unknown>): Promise<void> {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`resend ${res.status} ${(await res.text()).slice(0, 300)}`);
}

/** The new ticket to the support inbox, with buttons that open the reply page. */
async function sendTicket(input: { id: string; ticket: string; category: string; message: string; email: string; userId: string | null; meta: Record<string, string> }) {
  const k = await replyKey(input.id);
  const link = (kind: Parameters<typeof replyPageLink>[3]) => replyPageLink(SITE(), input.id, k, kind);
  const lang = ticketLang(input.meta, input.message);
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
    '',
    'Reply in the Daily style:',
    ...replyKinds(input.category as Category).map((kind) => `${replyLabel(kind, lang)}: ${link(kind)}`),
  ].join('\n');
  const html = ticketHtml({
    ticket: input.ticket,
    category: input.category as Category,
    categoryLabel: LABEL[input.category],
    message: input.message,
    email: input.email,
    userId: input.userId,
    meta: input.meta,
    link,
  });
  await resend({
    from: SUPPORT_FROM(),
    to: [SUPPORT_TO()],
    reply_to: input.email,
    subject: `[Daily #${input.ticket}] ${LABEL[input.category]}: ${preview(input.message)}`,
    text,
    html,
  });
}

interface TicketRow {
  id: string;
  created_at: string;
  email: string;
  category: Category;
  message: string;
  meta: Record<string, string>;
}

/** Reply page calls: check the link, then load, preview or send. */
async function replyAction(body: Record<string, unknown>, headers: Record<string, string>): Promise<Response> {
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
  const id = typeof body.id === 'string' ? body.id : '';
  const k = typeof body.k === 'string' ? body.k : '';
  if (!UUID.test(id) || !sameText(k, await replyKey(id))) return reply({ error: 'bad_key' }, 403);

  const db = adminClient();
  const { data: row, error } = await db.from('support_tickets').select('id, created_at, email, category, message, meta').eq('id', id).maybeSingle<TicketRow>();
  if (error) throw error;
  if (!row) return reply({ error: 'not_found' }, 404);
  const ticket = ticketNo(row.id);
  const meta = row.meta ?? {};

  if (body.action === 'ticket') {
    const lang = ticketLang(meta, row.message);
    const [{ data: sentReplies }, { data: received }] = await Promise.all([
      db.from('support_replies').select('created_at, lang, text').eq('ticket_id', id).order('created_at'),
      db.from('support_inbound').select('received_at, text').eq('ticket_id', id).order('received_at'),
    ]);
    const replies = [
      ...(sentReplies ?? []).map((r) => ({ from: 'support', created_at: r.created_at, lang: r.lang, text: r.text })),
      ...(received ?? []).map((r) => ({ from: 'user', created_at: r.received_at, lang: '', text: r.text })),
    ].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    return reply({
      ticket,
      category: row.category,
      email: row.email,
      message: row.message,
      created_at: row.created_at,
      meta,
      lang,
      drafts: { ru: replyDrafts(row.category, 'ru'), en: replyDrafts(row.category, 'en') },
      replies,
    });
  }

  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (text.length < 2 || text.length > 10000) return reply({ error: 'bad_text' }, 400);
  const lang: Lang = body.lang === 'en' ? 'en' : 'ru';
  const mail = replyEmail({ lang, ticket, text, original: row.message, email: row.email });
  const subject = subjectFor(lang, ticket);
  if (body.action === 'preview') return reply({ html: mail.html, subject });
  if (body.action !== 'reply') return reply({ error: 'bad_request' }, 400);

  try {
    await resend({ from: SUPPORT_FROM(), to: [row.email], reply_to: SUPPORT_TO(), subject, html: mail.html, text: mail.text });
  } catch (e) {
    console.error('[support] reply send', e);
    return reply({ error: 'send_failed' }, 502);
  }
  const { error: saveError } = await db.from('support_replies').insert({ ticket_id: id, lang, text });
  if (saveError) console.error('[support] reply save', saveError); // sent anyway: do not make the agent send twice
  return reply({ ok: true });
}

/** The received e-mail itself: the webhook carries only its id and metadata. */
async function fetchReceived(emailId: string): Promise<ReceivedEmail> {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`resend receiving ${res.status} ${(await res.text()).slice(0, 300)}`);
  const m = (await res.json()) as {
    from?: string;
    to?: string[];
    subject?: string;
    html?: string | null;
    text?: string | null;
    reply_to?: string[] | null;
    headers?: Record<string, string>;
    attachments?: { filename?: string; size?: number }[];
  };
  return {
    // The display name is only in the headers.
    from: m.headers?.from || m.from || '',
    to: m.to ?? [],
    subject: m.subject ?? '',
    html: m.html || null,
    text: m.text || null,
    replyTo: m.reply_to ?? [],
    attachments: (m.attachments ?? []).map((a) => ({ filename: a.filename ?? '', size: a.size })),
  };
}

/**
 * Where received e-mail is forwarded. Never to an address of the inbox's own domain: that would
 * come back as received e-mail and forward again, forever.
 */
function forwardTarget(): string | null {
  const to = (Deno.env.get('SUPPORT_FORWARD_TO') ?? '').trim();
  if (!to) return null;
  const domain = (a: string) => bareAddress(a).split('@')[1] ?? '';
  if (domain(to) === domain(SUPPORT_TO())) {
    console.error('[support] SUPPORT_FORWARD_TO is on the inbox domain: not forwarding, it would loop');
    return null;
  }
  return to;
}

async function inbound(req: Request, raw: string): Promise<Response> {
  const secret = Deno.env.get('RESEND_WEBHOOK_SECRET') ?? '';
  if (!secret) {
    console.error('[support] RESEND_WEBHOOK_SECRET is not set: received e-mail refused');
    return json({ error: 'server_misconfigured' }, 500);
  }
  const signed = await verifyWebhook(
    raw,
    { id: req.headers.get('svix-id'), timestamp: req.headers.get('svix-timestamp'), signature: req.headers.get('svix-signature') },
    secret,
  );
  if (!signed) return json({ error: 'bad_signature' }, 401);

  let event: { type?: string; data?: { email_id?: string } };
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  if (event.type !== 'email.received') return json({ ok: true, ignored: event.type ?? null });
  const emailId = typeof event.data?.email_id === 'string' ? event.data.email_id : '';
  if (!emailId) return json({ error: 'bad_request' }, 400);

  const db = adminClient();
  const { data: seen, error: seenError } = await db.from('support_inbound').select('forwarded_at').eq('email_id', emailId).maybeSingle<{ forwarded_at: string | null }>();
  if (seenError) throw seenError;
  if (seen?.forwarded_at) return json({ ok: true, duplicate: true }); // a webhook retry

  let mail: ReceivedEmail;
  try {
    mail = await fetchReceived(emailId);
  } catch (e) {
    console.error('[support] inbound fetch', e);
    return json({ error: 'fetch_failed' }, 502);
  }

  const ticket = ticketFromSubject(mail.subject);
  let row: TicketRow | null = null;
  if (ticket) {
    const [lo, hi] = ticketIdRange(ticket);
    const { data } = await db
      .from('support_tickets')
      .select('id, created_at, email, category, message, meta')
      .gte('id', lo)
      .lte('id', hi)
      .limit(1)
      .maybeSingle<TicketRow>();
    row = data ?? null;
  }
  const sender = bareAddress(mail.from);
  const isUserReply = !!row && bareAddress(row.email) === sender;

  if (!seen) {
    const { error } = await db.from('support_inbound').upsert(
      {
        email_id: emailId,
        ticket_id: isUserReply && row ? row.id : null,
        from_email: sender.slice(0, 254),
        subject: mail.subject.slice(0, 500),
        // Only a user's answer to a ticket is kept as text: it is shown in the ticket's history.
        text: isUserReply ? stripQuoted(mail.text ?? htmlToText(mail.html ?? '')).slice(0, 10000) : '',
      },
      { onConflict: 'email_id', ignoreDuplicates: true },
    );
    if (error) throw error;
  }

  const to = forwardTarget();
  if (!to) return json({ ok: true, forwarded: false });
  const replyPage = row ? replyPageLink(SITE(), row.id, await replyKey(row.id), row.category) : null;
  const copy = forwardEmail({ mail, ticket, isUserReply, replyPage });
  try {
    await resend({ from: SUPPORT_FROM(), to: [to], reply_to: copy.replyTo, subject: copy.subject, html: copy.html, text: copy.text });
  } catch (e) {
    console.error('[support] inbound forward', e);
    return json({ error: 'send_failed' }, 502);
  }
  await db.from('support_inbound').update({ forwarded_at: new Date().toISOString() }).eq('email_id', emailId);
  return json({ ok: true, forwarded: true });
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  try {
    const raw = await req.text();
    if (req.headers.has('svix-id')) {
      if (raw.length > MAX_WEBHOOK_BODY) return json({ error: 'too_large' }, 413);
      return await inbound(req, raw);
    }
    if (raw.length > MAX_BODY) return json({ error: 'too_large' }, 413);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: 'bad_request' }, 400);
    }
    if (body.action === 'ticket' || body.action === 'preview' || body.action === 'reply') return await replyAction(body, headers);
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
    const ticket = ticketNo(String(data.id));

    try {
      await sendTicket({ id: String(data.id), ticket, category, message, email, userId: user?.id ?? null, meta });
    } catch (e) {
      console.error('[support] send', e);
      return json({ error: 'send_failed' }, 502);
    }
    await db.from('support_tickets').update({ sent_at: new Date().toISOString() }).eq('id', data.id);
    return json({ ticket });
  } catch (e) {
    console.error('[support]', e);
    return new Response(JSON.stringify({ error: 'server_misconfigured' }), { status: 500, headers: { ...headers, 'Content-Type': 'application/json' } });
  }
});
