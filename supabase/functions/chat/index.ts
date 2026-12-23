import Anthropic from 'npm:@anthropic-ai/sdk';

import { adminClient, isEvalRequest, json, maybeCleanupUsage, userFromRequest } from '../_shared/auth.ts';
import { available, CREDIT_MICROS, freeLeft, modelCostMicros, PAYWALL_ON, proForAi, spend, spendFree } from '../_shared/wallet.ts';
import { LOOSE_TOOLS, MORE_PROMPT, MORE_TOOLS, SYSTEM_PROMPT, TOOLS } from './prompt.ts';

/**
 * Planner chat: one model turn per request. The app owns the conversation and the tasks:
 *
 * POST application/json  { messages: MessageParam[] }   (Authorization: Bearer <user access token>)
 *   Accept: text/event-stream → server-sent events:
 *       event: text   data: {"t": "<text delta>"}          (as the reply is written)
 *       event: done   data: {"content": [...], "stop_reason": "...", "remaining": <turns left today>, "credits": <AI credits left>}
 *       event: error  data: {"error": "<code>"}
 *   otherwise → JSON { content, stop_reason, remaining }
 *
 * When the turn ends in tool calls, the app runs them against its local database, appends the
 * assistant content UNCHANGED (thinking blocks included) plus one user message with all tool results,
 * and calls again. The system prompt and tools are fixed here, so a client cannot change them.
 *
 * Who may use it: Pro, or anyone with bought AI credits (_shared/wallet.ts). Every turn is charged
 * what it cost us; with nothing left the request is refused: 402 pro_required on the free plan,
 * 429 monthly_limit on Pro (the app then offers packs).
 *
 * Abuse guard (the chat is for the planner, not a free general-purpose AI):
 *   - every model turn counts against a daily per-user budget (table chat_usage, migrations
 *     20261211120000_chat_usage.sql and 20261212120000_chat_usage_remaining.sql):
 *     CHAT_DAILY_TURNS_FREE / CHAT_DAILY_TURNS_PRO. A turn, not a typed message, because a modified
 *     client could hide questions inside tool results. A turn whose model call fails is given back;
 *   - and a daily budget of cost units (tokens weighted by price, see costUnits), so a few
 *     oversized turns can't add up to a big bill: CHAT_DAILY_UNITS_FREE / CHAT_DAILY_UNITS_PRO;
 *   - the request size is capped (MAX_BODY); assistant turns may hold only what the model writes
 *     (text, thinking, tool calls) within size limits, so a client can't forge a long history;
 *   - only text and tool results from the user: no images, files or documents;
 *     the app's <context> block is allowed once, as the first block of a message;
 *   - typed text is capped (MAX_TYPED), so whole documents cannot be pasted in;
 *   - the reply is capped (max_tokens) and the system prompt keeps the topic to plans and memory.
 *
 * Every model turn logs one JSON line `{"ev":"chat_usage",...}` with its token counts (cache hits
 * included), for cost tracking in the function logs.
 *
 * Eval: `x-planner-token: <PLANNER_TOKEN>` instead of a user token (scripts/ai-eval/chat.ts);
 * that secret is never in the app, and eval turns do not touch any user's budget. An eval request
 * may pick the model with `x-eval-model` (one of EVAL_MODELS), to compare models before switching.
 *
 * Secrets: ANTHROPIC_API_KEY; optional CHAT_MODEL, CHAT_EFFORT, CHAT_DAILY_TURNS_FREE,
 * CHAT_DAILY_TURNS_PRO, CHAT_DAILY_UNITS_FREE, CHAT_DAILY_UNITS_PRO, CHAT_CACHE_TTL, PLANNER_TOKEN;
 * the wallet's AI_PRO_MONTHLY_MICROS and REVENUECAT_* (see _shared/wallet.ts).
 */
const MODEL = Deno.env.get('CHAT_MODEL') ?? 'claude-opus-5-5';
const EVAL_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
const EFFORT = (Deno.env.get('CHAT_EFFORT') ?? 'low') as 'low' | 'medium' | 'high';
/** A long chat with tool rounds stays well under this; the app starts a new chat after a pause. */
const MAX_BODY = 300_000;
const MAX_MESSAGES = 240;
/** What a user may type in one message (the app stops at 2000; a little slack for its trimming). */
const MAX_TYPED = 2200;
/** The app's <context> block (time, lists, up to 45 task lines). */
const MAX_CONTEXT = 16_000;
/** One tool result (JSON from the phone's database). */
const MAX_TOOL_RESULT = 40_000;
const DAILY_FREE = Number(Deno.env.get('CHAT_DAILY_TURNS_FREE') ?? 60);
const DAILY_PRO = Number(Deno.env.get('CHAT_DAILY_TURNS_PRO') ?? 300);
/** Daily cost units (see costUnits). An ordinary turn is ~5-10k; the free budget is ~60 such turns. */
const UNITS_FREE = Number(Deno.env.get('CHAT_DAILY_UNITS_FREE') ?? 800_000);
const UNITS_PRO = Number(Deno.env.get('CHAT_DAILY_UNITS_PRO') ?? 4_000_000);
/** One assistant text block / tool call input, as the model writes them for a phone reply. */
const MAX_ASSISTANT_TEXT = 12_000;
const MAX_TOOL_INPUT = 8_000;
/**
 * Cache lifetime of the fixed prefix (tools + system prompt). It is the same for every user, so one
 * write serves everybody's requests until it expires; at 1h it stays warm between sparse chat
 * messages instead of being written again (at 1.25x) after every 5-minute gap. '5m' turns that off.
 */
const PREFIX_TTL = (Deno.env.get('CHAT_CACHE_TTL') === '5m' ? '5m' : '1h') as '5m' | '1h';

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY

/**
 * Tokens already checked with the auth server, until min(token expiry, 5 min). A tool round trip
 * makes several requests in a row; checking each one again would add a network hop every time.
 */
const verified = new Map<string, { until: number; userId: string; pro: boolean }>();
const VERIFY_TTL = 5 * 60_000;

function tokenExpiry(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

/** The caller's id and plan, or null when not signed in. Cached per token (see `verified`). */
async function caller(req: Request): Promise<{ userId: string; pro: boolean } | null> {
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return null;
  const now = Date.now();
  const hit = verified.get(token);
  // Free is checked again every time: a purchase must work at once, without a new token.
  if (hit && hit.until > now) return hit.pro ? hit : { userId: hit.userId, pro: await proForAi(hit.userId) };
  const user = await userFromRequest(req);
  if (!user) return null;
  const entry = { until: Math.min(tokenExpiry(token) || now + VERIFY_TTL, now + VERIFY_TTL), userId: user.id, pro: await proForAi(user.id) };
  if (verified.size > 1000) verified.clear();
  verified.set(token, entry);
  return entry;
}

/** Takes one turn from today's budget: the turns left after it, or -1 when used up. Throws when the database is not migrated. */
async function takeTurn(userId: string, pro: boolean): Promise<number> {
  const { data, error } = await adminClient().rpc('chat_take_units', {
    p_user: userId,
    p_limit: pro ? DAILY_PRO : DAILY_FREE,
    p_unit_limit: pro ? UNITS_PRO : UNITS_FREE,
  });
  if (error) throw new Error(`chat_take: ${error.message}`);
  return typeof data === 'number' ? data : -1;
}

/** The model call failed: the user got nothing, so the turn goes back. Never throws. */
async function refundTurn(userId: string): Promise<void> {
  const { error } = await adminClient().rpc('chat_refund_turn', { p_user: userId });
  if (error) console.error('[quota] refund', error.message);
}

/**
 * What a turn cost, in «input-token equivalents» at this model's prices: fresh input 1, cache
 * writes 1.25 (5 min) or 2 (1 h; we only cache the prefix that long, so 1.25 is close enough),
 * cache reads 0.05, output 5.
 */
function costUnits(m: Anthropic.Beta.BetaMessage): number {
  const u = m.usage;
  return Math.round(u.input_tokens + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.05 + u.output_tokens * 5);
}

async function addUnits(userId: string, m: Anthropic.Beta.BetaMessage): Promise<void> {
  const { error } = await adminClient().rpc('chat_add_units', { p_user: userId, p_units: costUnits(m) });
  if (error) console.error('[quota] units', error.message);
}

/** One log line per model turn: what it cost, cache hits included. Ids are shortened. */
function logUsage(userId: string | null, m: Anthropic.Beta.BetaMessage) {
  const u = m.usage;
  console.log(
    JSON.stringify({
      ev: 'chat_usage',
      user: userId ? userId.slice(0, 8) : 'eval',
      model: m.model,
      stop: m.stop_reason,
      in: u.input_tokens,
      cache_read: u.cache_read_input_tokens ?? 0,
      cache_write: u.cache_creation_input_tokens ?? 0,
      out: u.output_tokens,
      units: costUnits(m),
      micros: modelCostMicros(m.model, m.usage),
    }),
  );
}

type Block = { type?: unknown; text?: unknown; content?: unknown; input?: unknown };

/** What the model itself writes; anything else in an «assistant» turn came from a modified client. */
const ASSISTANT_BLOCKS = new Set(['text', 'thinking', 'redacted_thinking', 'tool_use']);

/**
 * Checks what a client may send. Returns an error code or null. User turns carry only text (the
 * app's <context> block and the typed words) and tool results; assistant turns are passed back as
 * the model wrote them (the API itself checks their thinking blocks).
 */
function invalid(messages: unknown[]): string | null {
  for (const m of messages) {
    if (!m || typeof m !== 'object') return 'bad_request';
    const { role, content } = m as { role?: unknown; content?: unknown };
    if (role === 'assistant') {
      if (typeof content === 'string') {
        if (content.length > MAX_ASSISTANT_TEXT) return 'bad_request';
        continue;
      }
      if (!Array.isArray(content)) return 'bad_request';
      for (const b of content as Block[]) {
        if (!b || typeof b.type !== 'string' || !ASSISTANT_BLOCKS.has(b.type)) return 'bad_request';
        if (b.type === 'text' && (typeof b.text !== 'string' || b.text.length > MAX_ASSISTANT_TEXT)) return 'bad_request';
        if (b.type === 'tool_use' && JSON.stringify(b.input ?? null).length > MAX_TOOL_INPUT) return 'bad_request';
        // thinking blocks carry the API's signature; the API itself rejects a forged one.
      }
      continue;
    }
    if (role !== 'user') return 'bad_request'; // «system» turns come from this server alone
    const blocks: Block[] = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
    if (blocks.length === 0) return 'bad_request';
    const texts = blocks.filter((b) => b?.type === 'text');
    if (texts.length > 2) return 'bad_request';
    for (const [i, b] of blocks.entries()) {
      if (b?.type === 'text') {
        if (typeof b.text !== 'string') return 'bad_request';
        // The app's context block comes first; only there does it get the larger limit.
        const isContext = i === 0 && texts.length === 2 && b.text.startsWith('<context>');
        if (isContext ? b.text.length > MAX_CONTEXT : b.text.length > MAX_TYPED) return isContext ? 'bad_request' : 'message_too_long';
      } else if (b?.type === 'tool_result') {
        if (typeof b.content !== 'string' || b.content.length > MAX_TOOL_RESULT) return 'bad_request';
      } else {
        return 'bad_request'; // images, documents, anything else
      }
    }
  }
  return null;
}

/**
 * Set once the API has rejected the strict tool grammar as too large (see the note above TOOLS):
 * from then on this instance sends the tools without strict, so no user is left without an answer.
 */
let looseTools = false;

function grammarTooLarge(e: unknown): boolean {
  return e instanceof Anthropic.BadRequestError && /grammar is too large/i.test(e.message);
}

/** Runs a model call; on the grammar error it switches to LOOSE_TOOLS and tries once more. */
async function withToolsFallback<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (looseTools || !grammarTooLarge(e)) throw e;
    console.error('[chat] strict tool grammar too large, retrying without strict');
    looseTools = true;
    return await call();
  }
}

/** `more`: the app sent «x-app-tools: 2», so it can run MORE_TOOLS. Older builds get exactly what they always got. */
function params(messages: Anthropic.Beta.BetaMessageParam[], model: string, more: boolean) {
  const base = looseTools ? LOOSE_TOOLS : TOOLS;
  return {
    model,
    max_tokens: 8000, // thinking plus a short phone reply; long texts are out of scope
    betas: ['server-side-fallback-2026-07-01', 'thinking-binding-controls-2026-08-01'],
    fallbacks: 'default' as const,
    // Thinking blocks are bound to the system prompt and tools they were written under. A chat saved
    // on the phone before a prompt or tool change would otherwise fail with 400 on every request;
    // with drop_block the API drops those old blocks and answers (the reasoning in them is lost, the
    // conversation itself is kept).
    thinking: { type: 'adaptive' as const, block_binding: { prefix_mismatch_behavior: 'drop_block' as const } },
    output_config: { effort: EFFORT },
    cache_control: { type: 'ephemeral' as const }, // caches the growing conversation between tool rounds
    system: [{ type: 'text' as const, text: more ? `${SYSTEM_PROMPT}\n\n${MORE_PROMPT}` : SYSTEM_PROMPT, cache_control: { type: 'ephemeral' as const, ttl: PREFIX_TTL } }],
    tools: (more ? [...base, ...MORE_TOOLS] : base) as unknown as Anthropic.Beta.BetaToolUnion[],
    messages,
  };
}

/** Typed API errors → short codes for the app (never raw provider messages). */
function errorCode(e: unknown): { code: string; status: number } {
  if (e instanceof Anthropic.BadRequestError) {
    console.error('anthropic 400', e.message);
    return { code: 'bad_request', status: 400 };
  }
  if (e instanceof Anthropic.RateLimitError) return { code: 'rate_limited', status: 429 };
  if (e instanceof Anthropic.AuthenticationError) {
    console.error('anthropic auth', e.message);
    return { code: 'server_misconfigured', status: 500 };
  }
  if (e instanceof Anthropic.APIError) {
    console.error('anthropic', e.status, e.message);
    return { code: 'ai_failed', status: 502 };
  }
  console.error('chat', e);
  return { code: 'ai_failed', status: 502 };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const isEval = isEvalRequest(req);
  let who: { userId: string; pro: boolean } | null = null;
  try {
    if (!isEval) {
      who = await caller(req);
      if (!who) return json({ error: 'unauthorized' }, 401);
    }
  } catch (e) {
    console.error('[auth]', e);
    return json({ error: 'server_misconfigured' }, 500);
  }

  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return json({ error: 'conversation_too_long' }, 413);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: 'conversation_too_long' }, 413);
  let messages: Anthropic.Beta.BetaMessageParam[];
  try {
    const body = JSON.parse(raw) as { messages?: unknown };
    if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > MAX_MESSAGES) throw new Error();
    if ((body.messages[0] as { role?: string })?.role !== 'user') throw new Error();
    const problem = invalid(body.messages);
    if (problem) return json({ error: problem }, problem === 'message_too_long' ? 413 : 400);
    messages = body.messages as Anthropic.Beta.BetaMessageParam[];
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  const more = Number(req.headers.get('x-app-tools') ?? 1) >= 2;
  const evalModel = req.headers.get('x-eval-model') ?? '';
  const model = isEval && EVAL_MODELS.has(evalModel) ? evalModel : MODEL;

  /** Turns left today after this one; null for eval requests. */
  let remaining: number | null = null;
  /** AI credits left after this turn (see _shared/wallet.ts); null for eval requests or when unknown. */
  let credits: number | null = null;
  /** Paid by us, not by the user: the free plan without credits while AI_PAYWALL is off. Capped monthly. */
  let free = false;
  if (who) {
    try {
      const left = await available(who.userId, who.pro);
      if (left <= 0 && PAYWALL_ON) return who.pro ? json({ error: 'monthly_limit', credits: 0 }, 429) : json({ error: 'pro_required', credits: 0 }, 402);
      free = !who.pro && left <= 0;
      if (free && (await freeLeft(who.userId)) <= 0) return json({ error: 'pro_required', credits: 0 }, 402);
      credits = Math.floor(left / CREDIT_MICROS);
    } catch (e) {
      console.error('[wallet]', e);
      return json({ error: 'server_misconfigured' }, 500);
    }
    try {
      remaining = await takeTurn(who.userId, who.pro);
      if (remaining < 0) return json({ error: 'daily_limit', remaining: 0 }, 429);
      maybeCleanupUsage();
    } catch (e) {
      console.error('[quota]', e);
      return json({ error: 'server_misconfigured' }, 500);
    }
  }
  const userId = who?.userId ?? null;
  const charge = async (m: Anthropic.Beta.BetaMessage) => {
    if (!who) return;
    if (free) return spendFree(who.userId, modelCostMicros(m.model, m.usage));
    const left = await spend(who.userId, who.pro, modelCostMicros(m.model, m.usage));
    if (left != null) credits = Math.floor(left / CREDIT_MICROS);
  };
  const failed = async (e: unknown) => {
    if (userId) await refundTurn(userId);
    if (remaining != null) remaining++;
    return errorCode(e);
  };

  if (!(req.headers.get('accept') ?? '').includes('text/event-stream')) {
    try {
      const response = await withToolsFallback(() => anthropic.beta.messages.create(params(messages, model, more)));
      logUsage(userId, response);
      if (userId) await Promise.all([addUnits(userId, response), charge(response)]);
      return json({ content: response.content, stop_reason: response.stop_reason, remaining, credits });
    } catch (e) {
      const { code, status } = await failed(e);
      return json({ error: code, remaining }, status);
    }
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        // The grammar error comes before any text, so a retry never repeats streamed words.
        const final = await withToolsFallback(() => {
          const stream = anthropic.beta.messages.stream(params(messages, model, more));
          stream.on('text', (t) => send('text', { t }));
          return stream.finalMessage();
        });
        logUsage(userId, final);
        if (userId) await Promise.all([addUnits(userId, final), charge(final)]);
        send('done', { content: final.content, stop_reason: final.stop_reason, remaining, credits });
      } catch (e) {
        send('error', { error: (await failed(e)).code, remaining });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  });
});
