import { adminClient } from '../_shared/auth.ts';

/**
 * Waitlist sign-up from the landing page (landing/). Public: no user token.
 * POST { email, platform: 'ios'|'android', locale: 'ru'|'en', source?, utm?, website? }
 *  → 200 { status: 'ok' | 'already' }, 400 { error: 'bad_email' }, 429 { error: 'too_many' }.
 * `website` is a honeypot: real people leave it empty; a filled one gets a fake «ok» and is not saved.
 * Signing up again after unsubscribing puts the address back on the list.
 *
 * POST { action: 'unsubscribe', token } (landing/unsubscribe.html, the link in the launch e-mail)
 *  → 200 { status: 'ok' } whether or not the token exists, so it tells nothing about who is on the list.
 * GET → 200 { count }: how many are waiting (not unsubscribed), for «Уже N в листе ожидания». Cached 5 min.
 */

/** Pages allowed to post here. Extra ones (a preview deploy) go in WAITLIST_ORIGINS, comma-separated. */
const ORIGINS = new Set([
  'https://dailyplannerai.site',
  'https://www.dailyplannerai.site',
  ...(Deno.env.get('WAITLIST_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
]);
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
/** Sign-ups from one address per hour. */
const PER_IP_HOUR = 8;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cors(origin: string | null): Record<string, string> {
  const allowed = origin && (ORIGINS.has(origin) || LOCAL.test(origin)) ? origin : 'https://dailyplannerai.site';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

const clip = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

Deno.serve(async (req) => {
  const headers = cors(req.headers.get('origin'));
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  if (req.method === 'GET') {
    const { count, error } = await adminClient()
      .from('waitlist')
      .select('id', { count: 'exact', head: true })
      .is('unsubscribed_at', null);
    if (error) {
      console.error('[waitlist] count', error);
      return reply({ error: 'server_error' }, 500);
    }
    return new Response(JSON.stringify({ count: count ?? 0 }), {
      headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
    });
  }
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  try {
    const raw = await req.text();
    if (raw.length > 2000) return reply({ error: 'too_large' }, 413);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return reply({ error: 'bad_json' }, 400);
    }

    if (body.action === 'unsubscribe') {
      const token = typeof body.token === 'string' ? body.token.trim() : '';
      if (!UUID.test(token)) return reply({ error: 'bad_token' }, 400);
      const { error } = await adminClient()
        .from('waitlist')
        .update({ unsubscribed_at: new Date().toISOString() })
        .eq('unsubscribe_token', token)
        .is('unsubscribed_at', null);
      if (error) throw error;
      return reply({ status: 'ok' });
    }

    if (typeof body.website === 'string' && body.website.trim()) return reply({ status: 'ok' }); // bot

    const email = typeof body.email === 'string' ? body.email.trim() : '';
    if (email.length > 254 || !EMAIL.test(email)) return reply({ error: 'bad_email' }, 400);

    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
    const salt = Deno.env.get('WAITLIST_SALT') ?? Deno.env.get('SUPABASE_URL') ?? '';
    const ipHash = await sha256(`${salt}|${ip}`);

    const db = adminClient();
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db.from('waitlist').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', since);
    if ((count ?? 0) >= PER_IP_HOUR) return reply({ error: 'too_many' }, 429);

    const { data, error } = await db
      .from('waitlist')
      .upsert(
        {
          email,
          platform: body.platform === 'android' ? 'android' : 'ios',
          locale: body.locale === 'en' ? 'en' : 'ru',
          source: clip(body.source, 40),
          utm: clip(body.utm, 80),
          ip_hash: ipHash,
        },
        { onConflict: 'email_norm', ignoreDuplicates: true },
      )
      .select('id');
    if (error) throw error;
    // ignoreDuplicates returns no row for an address that is already there.
    if (data && data.length > 0) return reply({ status: 'ok' });
    // Already there. If it had unsubscribed, signing up again is a clear «yes»: back on the list.
    const { data: back, error: backError } = await db
      .from('waitlist')
      .update({ unsubscribed_at: null })
      .eq('email_norm', email.toLowerCase())
      .not('unsubscribed_at', 'is', null)
      .select('id');
    if (backError) throw backError;
    return reply({ status: back && back.length > 0 ? 'ok' : 'already' });
  } catch (e) {
    console.error('[waitlist]', e);
    return reply({ error: 'server_error' }, 500);
  }
});
