import { adminClient, isPro } from './auth.ts';

/**
 * AI wallet (migration 20261214120000_ai_wallet.sql): every AI call is charged what it really cost
 * us, in micro-dollars (1 USD = 1,000,000 µ$).
 *   - Pro: a monthly allowance, AI_PRO_MONTHLY_MICROS (default $3), reset each UTC month;
 *   - bought packs (App Store consumables through RevenueCat) add credits that never expire;
 *   - the free plan has no allowance: the assistant needs Pro or credits, and voice/text parsing
 *     has a small daily number of free calls (parse-tasks), then uses credits.
 * The app shows all of this in «AI credits»: 1000 of them = one Pro month (CREDIT_MICROS each).
 *
 * Secrets: AI_PAYWALL, AI_PRO_MONTHLY_MICROS; RevenueCat ones at syncFromRevenueCat.
 */
/**
 * AI_PAYWALL=on turns the limits on: until then every call is still charged and counted (so costs can
 * be watched), but nobody is refused for lack of Pro or credits. Switch it on together with the app
 * version that has the paywall; older apps would only show a generic error.
 */
export const PAYWALL_ON = (Deno.env.get('AI_PAYWALL') ?? 'off') === 'on';
export const PRO_MONTHLY_MICROS = Number(Deno.env.get('AI_PRO_MONTHLY_MICROS') ?? 3_000_000);
export const CREDIT_MICROS = PRO_MONTHLY_MICROS / 1000;
export const CREDITS_PER_MONTH = 1000;

/** App Store consumable product id → credits it adds. Keep in step with the app (features/account/purchases.ts). */
export const PACKS: Record<string, number> = {
  daily_ai_pack_500: 500,
  daily_ai_pack_1500: 1500,
};

/** List prices, USD per 1M tokens = µ$ per token: input, output, cache read, cache write 5 min, cache write 1 h. */
const PRICES: Record<string, [number, number, number, number, number]> = {
  'claude-opus-5-5': [4, 20, 0.2, 5, 8],
  'claude-opus-5': [5, 25, 0.5, 6.25, 10],
  'claude-opus-4-8': [5, 25, 0.5, 6.25, 10],
  'claude-sonnet-5-5': [2, 10, 0.1, 2.5, 4],
  'claude-sonnet-5': [2, 10, 0.2, 2.5, 4],
  'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125, 0.2],
};

interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number } | null;
}

/** What one model response cost, in µ$. An unknown model (a new fallback) is priced as Opus 5, on the safe side. */
export function modelCostMicros(model: string, u: Usage): number {
  const [inp, out, read, write5, write1h] = PRICES[model] ?? PRICES['claude-opus-5'];
  const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const w5 = u.cache_creation ? (u.cache_creation.ephemeral_5m_input_tokens ?? 0) : (u.cache_creation_input_tokens ?? 0);
  return Math.ceil(u.input_tokens * inp + u.output_tokens * out + (u.cache_read_input_tokens ?? 0) * read + w5 * write5 + w1h * write1h);
}

/** Speech recognition: ~$0.006 a minute = 100 µ$ a second. m4a from the app is about 16 KB a second. */
export function transcriptionCostMicros(audioBytes: number): number {
  return Math.ceil((audioBytes / 16_000) * 100);
}

export function allowanceFor(pro: boolean): number {
  return pro ? PRO_MONTHLY_MICROS : 0;
}

/** µ$ the user may still spend (allowance left + credits). Throws when the database is not migrated. */
export async function available(userId: string, pro: boolean): Promise<number> {
  const { data, error } = await adminClient().rpc('ai_available', { p_user: userId, p_allowance: allowanceFor(pro) });
  if (error) throw new Error(`ai_available: ${error.message}`);
  return Number(data ?? 0);
}

/**
 * Free-plan cost cap (migration 20261221120000_ai_free_cap.sql): what one user's free AI calls may
 * cost us in a UTC month, AI_FREE_MONTHLY_MICROS (default $2). It covers the free daily parses and,
 * while AI_PAYWALL is off, the assistant. Checked before a call, so the last call may go over it by
 * the cost of that one call (cents at most).
 */
export const FREE_MONTHLY_MICROS = Number(Deno.env.get('AI_FREE_MONTHLY_MICROS') ?? 2_000_000);

/** µ$ left of the free cap this month. Throws when the database is not migrated. */
export async function freeLeft(userId: string): Promise<number> {
  const { data, error } = await adminClient().rpc('ai_free_left', { p_user: userId, p_cap: FREE_MONTHLY_MICROS });
  if (error) throw new Error(`ai_free_left: ${error.message}`);
  return Number(data ?? 0);
}

/** Photos the free plan may have read before its one free photo counts as used even with no tasks found. */
export const PHOTO_TRIES = 5;

/** Records what a free call cost us. Never throws (the user already got the answer). */
export async function spendFree(userId: string, micros: number): Promise<void> {
  if (micros <= 0) return;
  const { error } = await adminClient().rpc('ai_free_spend', { p_user: userId, p_cost: Math.ceil(micros) });
  if (error) console.error('[wallet] free spend', error.message);
}

/** Charges a finished call. Never throws (the user already got the answer); returns µ$ left, or null on error. */
export async function spend(userId: string, pro: boolean, micros: number): Promise<number | null> {
  if (micros <= 0) return null;
  const { data, error } = await adminClient().rpc('ai_spend', { p_user: userId, p_allowance: allowanceFor(pro), p_cost: Math.ceil(micros) });
  if (error) {
    console.error('[wallet] spend', error.message);
    return null;
  }
  return Number(data ?? 0);
}

export interface AiStatus {
  pro: boolean;
  proUntil: string | null;
  /** Credits left of this month's Pro allowance (0 on the free plan), out of CREDITS_PER_MONTH. */
  monthLeft: number;
  monthTotal: number;
  /** Bought credits left. */
  bought: number;
  /** When the monthly allowance resets (start of next UTC month). */
  resetsAt: string;
  /** The free plan's one photo is still there (tasks from a photo are part of Pro). */
  photoTrial: boolean;
}

/** What the app shows on the account and paywall screens. */
export async function aiStatus(userId: string): Promise<AiStatus> {
  const admin = adminClient();
  const [{ data: profile }, { data: wallet, error }, photo] = await Promise.all([
    admin.from('profiles').select('pro_until').eq('id', userId).maybeSingle(),
    admin.rpc('ai_wallet_current', { p_user: userId }),
    admin.rpc('ai_photo_left', { p_user: userId, p_max: PHOTO_TRIES }),
  ]);
  if (photo.error) console.error('[wallet] photo', photo.error.message);
  if (error) throw new Error(`ai_wallet_current: ${error.message}`);
  const proUntil = (profile?.pro_until as string | null) ?? null;
  const pro = !!proUntil && Date.parse(proUntil) > Date.now();
  const w = (wallet ?? {}) as { spent_micros?: number; credits_micros?: number };
  const now = new Date();
  return {
    pro,
    proUntil,
    monthLeft: pro ? Math.floor(Math.max(PRO_MONTHLY_MICROS - Number(w.spent_micros ?? 0), 0) / CREDIT_MICROS) : 0,
    monthTotal: CREDITS_PER_MONTH,
    bought: Math.floor(Number(w.credits_micros ?? 0) / CREDIT_MICROS),
    resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString(),
    // Unknown counts as «still there»: parse-tasks decides anyway.
    photoTrial: photo.data !== false,
  };
}

// ---------- RevenueCat (REST API v2) ----------

const RC_BASE = 'https://api.revenuecat.com';
/** Found with GET /v2/projects when REVENUECAT_PROJECT_ID is not set (the key must see one project). */
let projectId: string | null = Deno.env.get('REVENUECAT_PROJECT_ID') ?? null;
/** RevenueCat product id (prod...) → store product id, e.g. daily_ai_pack_500. Reloaded when an unknown id shows up. */
let storeIds = new Map<string, string>();
let storeIdsLoadedAt = 0;

class RcError extends Error {}

/** One GET; null on 404 (a customer RevenueCat has never seen). */
async function rcGet<T>(key: string, path: string): Promise<T | null> {
  const res = await fetch(path.startsWith('http') ? path : `${RC_BASE}${path}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new RcError(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** All items of a list endpoint, following next_page (at most 10 pages). */
async function rcList<T>(key: string, path: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null | undefined = path;
  for (let page = 0; next && page < 10; page++) {
    const body: { items?: T[]; next_page?: string | null } | null = await rcGet(key, next);
    if (!body) break;
    out.push(...(body.items ?? []));
    next = body.next_page;
  }
  return out;
}

async function project(key: string): Promise<string> {
  if (projectId) return projectId;
  const items = await rcList<{ id: string }>(key, '/v2/projects');
  if (items.length !== 1) throw new RcError(`expected one project, got ${items.length}: set REVENUECAT_PROJECT_ID`);
  projectId = items[0].id;
  return projectId;
}

async function storeId(key: string, pid: string, productId: string): Promise<string | undefined> {
  if (!storeIds.has(productId) && Date.now() - storeIdsLoadedAt > 60_000) {
    const items = await rcList<{ id: string; store_identifier: string }>(key, `/v2/projects/${pid}/products?limit=100`);
    storeIds = new Map(items.map((p) => [p.id, p.store_identifier]));
    storeIdsLoadedAt = Date.now();
  }
  return storeIds.get(productId);
}

type Inline<T> = T[] | { items?: T[] } | null | undefined;
const itemsOf = <T>(x: Inline<T>): T[] => (Array.isArray(x) ? x : (x?.items ?? []));

interface RcSubscription {
  gives_access: boolean;
  current_period_ends_at: number | null;
  ends_at: number | null;
  environment?: string;
  store?: string;
  entitlements?: Inline<{ lookup_key?: string }>;
}
interface RcPurchase {
  id: string;
  product_id: string;
  quantity?: number;
  status?: string;
  environment?: string;
  store?: string;
}

/**
 * Brings Pro and bought packs in line with RevenueCat (the app identifies the user there with the
 * Supabase user id). Safe to call any number of times: Pro is set, not extended; each pack purchase is
 * credited once and taken back once if refunded (iap_grants). Returns false when RevenueCat is not set
 * up or unreachable.
 *
 * Secrets: REVENUECAT_SECRET_KEY (a v2 key that can read customers, subscriptions, purchases and
 * products), optional REVENUECAT_PROJECT_ID, REVENUECAT_ENTITLEMENT (default «daily_pro»),
 * REVENUECAT_ALLOW_SANDBOX (default «true»: TestFlight and App Review buy in the sandbox),
 * REVENUECAT_ALLOW_TEST_STORE (default: only while AI_PAYWALL is off; Test Store purchases are free
 * simulations, so they must not count in production).
 */
export async function syncFromRevenueCat(userId: string): Promise<boolean> {
  const key = Deno.env.get('REVENUECAT_SECRET_KEY');
  if (!key) return false;
  const entitlement = Deno.env.get('REVENUECAT_ENTITLEMENT') ?? 'daily_pro';
  const allowSandbox = (Deno.env.get('REVENUECAT_ALLOW_SANDBOX') ?? 'true') !== 'false';
  const allowTest = (Deno.env.get('REVENUECAT_ALLOW_TEST_STORE') ?? (PAYWALL_ON ? 'false' : 'true')) === 'true';
  const counts = (x: { environment?: string; store?: string }) =>
    x.store === 'test_store' ? allowTest : x.environment === 'sandbox' ? allowSandbox : true;

  const admin = adminClient();
  try {
    const pid = await project(key);
    const customer = `/v2/projects/${pid}/customers/${encodeURIComponent(userId)}`;
    const [subs, purchases] = await Promise.all([
      rcList<RcSubscription>(key, `${customer}/subscriptions?limit=100`),
      rcList<RcPurchase>(key, `${customer}/purchases?limit=100`),
    ]);

    // Pro: the latest end among subscriptions that give the entitlement. With none giving access any
    // more (expired, refunded), the latest past end is written, which takes Pro away.
    const relevant = subs.filter((s) => counts(s) && itemsOf(s.entitlements).some((e) => e.lookup_key === entitlement));
    if (relevant.length) {
      const live = relevant.filter((s) => s.gives_access);
      const ends = (live.length ? live : relevant).map((s) => s.current_period_ends_at ?? s.ends_at ?? (s.gives_access ? Date.parse('2999-12-31') : 0));
      const until = new Date(Math.max(...ends)).toISOString();
      const { error } = await admin.rpc('set_store_pro', { p_user: userId, p_until: until });
      if (error) console.error('[revenuecat] set_store_pro', error.message);
    }

    for (const p of purchases) {
      if (!counts(p)) continue;
      const sid = await storeId(key, pid, p.product_id);
      const credits = sid ? PACKS[sid] : undefined;
      if (!credits) continue;
      const id = `rc:${p.id}`;
      const { error } =
        p.status === 'refunded'
          ? await admin.rpc('ai_revoke', { p_id: id })
          : await admin.rpc('ai_grant', {
              p_id: id,
              p_user: userId,
              p_product: sid,
              p_micros: credits * Math.max(p.quantity ?? 1, 1) * CREDIT_MICROS,
              p_sandbox: p.environment === 'sandbox' || p.store === 'test_store',
            });
      if (error) console.error('[revenuecat] pack', error.message);
    }
    return true;
  } catch (e) {
    console.error('[revenuecat]', e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * Pro for an AI request. When the stored Pro has run out but came from the App Store, asks RevenueCat
 * first: a renewal may have happened while the app was closed.
 */
export async function proForAi(userId: string): Promise<boolean> {
  if (await isPro(userId)) return true;
  const { data } = await adminClient().from('profiles').select('pro_source').eq('id', userId).maybeSingle();
  if (data?.pro_source !== 'appstore') return false;
  if (!(await syncFromRevenueCat(userId))) return false;
  return isPro(userId);
}
