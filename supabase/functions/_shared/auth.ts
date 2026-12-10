import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';

/** First value of a JSON object env var such as SUPABASE_SECRET_KEYS ({"default": "sb_secret_..."}). */
function firstKey(name: string): string | undefined {
  try {
    const v = Object.values(JSON.parse(Deno.env.get(name) ?? '{}'))[0];
    return typeof v === 'string' ? v : undefined;
  } catch {
    return undefined;
  }
}

let admin: SupabaseClient | null = null;

/** Server-side client with full rights. Never leaves the function. */
export function adminClient(): SupabaseClient {
  if (admin) return admin;
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? firstKey('SUPABASE_SECRET_KEYS') ?? Deno.env.get('SUPABASE_SECRET_KEY');
  if (!url || !key) throw new Error('server_misconfigured');
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

/** The signed-in user behind `Authorization: Bearer <access token>`, checked with the auth server; null if missing or invalid. */
export async function userFromRequest(req: Request): Promise<User | null> {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '');
  if (!m) return null;
  const { data, error } = await adminClient().auth.getUser(m[1]);
  return error || !data.user ? null : data.user;
}

/** Pro is active while profiles.pro_until is in the future. */
export async function isPro(userId: string): Promise<boolean> {
  const { data } = await adminClient().from('profiles').select('pro_until').eq('id', userId).maybeSingle();
  return !!data?.pro_until && Date.parse(data.pro_until) > Date.now();
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
