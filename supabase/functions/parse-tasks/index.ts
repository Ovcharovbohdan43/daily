import Anthropic from 'npm:@anthropic-ai/sdk';

import { adminClient, isEvalRequest, maybeCleanupUsage, userFromRequest } from '../_shared/auth.ts';
import { available, freeLeft, modelCostMicros, PAYWALL_ON, PHOTO_TRIES, proForAi, spend, spendFree, transcriptionCostMicros } from '../_shared/wallet.ts';
import { MAX_PHOTO_CHARS, MAX_PHOTO_SIDE, orientationHint, readPhoto } from './photo.ts';
import { listsBlock, PHOTO_PROMPT, SYSTEM_PROMPT, type PromptList } from './prompt.ts';
import { TASKS_SCHEMA } from './schema.ts';

/**
 * POST multipart/form-data
 *   audio    (optional) recorded speech, m4a
 *   text     (optional) typed or already recognised text
 *   image    (optional) a photo to find tasks in: base64 JPEG, instead of audio and text
 *   context  JSON: { now: "YYYY-MM-DDTHH:MM", weekday, timezone, lists: [{ id, name }], memory?: string[] }
 *            memory: the few facts from the assistant's memory that this text is about (picked on the phone)
 *   mode     (optional) "transcribe": only speech to text, no tasks (voice input in the assistant chat)
 *                       "brief": Pro only; `text` holds the day's tasks («09:00 Title» lines) and the
 *                       answer is { brief }: a short morning text for the digest notification.
 *                       context may add lang ("ru" | "en") and day (the date in words).
 * Header: Authorization: Bearer <user access token>  (the app, signed-in users only)
 *     or x-planner-token: <PLANNER_TOKEN>             (eval script; this secret is never in the app)
 * → { transcript, tasks }
 *
 * Who pays (_shared/wallet.ts):
 *   - free plan: PARSE_DAILY_FREE calls a day are free (table ai_usage, migration
 *     20261213120000_ai_limits.sql); after that a call is charged to bought AI credits, and with none
 *     left: 429 { error: "daily_limit", offer: "pro" } (the app offers Pro or a pack);
 *   - Pro: every call is charged to the monthly allowance, then to credits; nothing left:
 *     429 { error: "monthly_limit", offer: "pack" }. PARSE_DAILY_PRO calls a day stay as an abuse cap
 *     (429 daily_limit).
 *   - a photo needs Pro; the free plan gets one, once (migration 20261225120000_ai_photo_trial.sql),
 *     outside the daily number; after it 403 { error: "pro_required", offer: "photo" }.
 * A failed call is given back and costs nothing beyond the speech recognition already done.
 * Eval requests may pick the model with `x-eval-model` (one of EVAL_MODELS).
 *
 * Secrets (supabase secrets set ...): ANTHROPIC_API_KEY, OPENAI_API_KEY, PLANNER_TOKEN,
 * optional CLAUDE_MODEL, CLAUDE_EFFORT, TRANSCRIBE_MODEL, PARSE_DAILY_FREE, PARSE_DAILY_PRO.
 */
const MODEL = Deno.env.get('CLAUDE_MODEL') ?? 'claude-opus-5-5';
const EVAL_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
const EFFORT = (Deno.env.get('CLAUDE_EFFORT') ?? 'low') as 'low' | 'medium' | 'high';
const TRANSCRIBE_MODEL = Deno.env.get('TRANSCRIBE_MODEL') ?? 'gpt-transcribe';
/** Tried in order when a model is rejected (400/404), e.g. retired or not enabled for the account. */
const TRANSCRIBE_FALLBACKS = [TRANSCRIBE_MODEL, 'gpt-4o-transcribe'].filter((m, i, a) => a.indexOf(m) === i);
/** The app stops recording at 3 minutes (about 3 MB in m4a); a little slack. */
const MAX_AUDIO_BYTES = 6 * 1024 * 1024;
/** The whole multipart request: a photo or audio, plus small text fields. Checked before it is read. */
const MAX_REQUEST_BYTES = Math.max(MAX_AUDIO_BYTES, MAX_PHOTO_CHARS) + 64 * 1024;
/** Free daily parses: 5 with the paywall on, the old 40 before (see PAYWALL_ON). */
const DAILY_FREE = Number(Deno.env.get('PARSE_DAILY_FREE') ?? (PAYWALL_ON ? 5 : 40));
const DAILY_PRO = Number(Deno.env.get('PARSE_DAILY_PRO') ?? 200);
const MAX_TEXT = 6000;

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY

interface Context {
  now: string;
  weekday: string;
  timezone: string;
  lists: PromptList[];
  memory?: unknown;
  lang?: unknown;
  day?: unknown;
}

const BRIEF_MODEL = Deno.env.get('BRIEF_MODEL') ?? 'claude-haiku-5-5';
const BRIEF_SYSTEM = `You write the morning notification of a daily planner app. The notification title already says how many tasks the day has; you write its body.

Given the day's tasks (time and title) and sometimes a few facts the person asked the assistant to remember, write one or two short, warm, plain sentences, at most 160 characters in total:
- name the first or the most important thing and its time;
- mention anything notable: a birthday, a deadline, a trip, something that needs preparing;
- if there are many tasks, say so lightly instead of listing them.
Use only the tasks and facts given; never invent people, times or details. No greeting, no emoji, no lists, no quotes, no exclamation marks in a row, no em dashes. Answer with the text only.`;

/** At most this many facts of this length are read from the request (the app sends up to 6). */
const MAX_FACTS = 8;
const MAX_FACT_CHARS = 300;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const isEval = isEvalRequest(req);
  let userId: string | null = null;
  if (!isEval) {
    try {
      const user = await userFromRequest(req);
      if (!user) return json({ error: 'unauthorized' }, 401);
      userId = user.id;
    } catch (e) {
      console.error('[auth]', e);
      return json({ error: 'server_misconfigured' }, 500);
    }
  }
  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > MAX_REQUEST_BYTES) return json({ error: 'audio_too_large' }, 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  let context: Context;
  try {
    context = JSON.parse(String(form.get('context') ?? ''));
    if (!context.now || !Array.isArray(context.lists)) throw new Error();
  } catch {
    return json({ error: 'bad_context' }, 400);
  }

  // The morning brief is part of Pro: decline before any counter or wallet is touched.
  const mode = String(form.get('mode') ?? '');
  if (mode === 'brief' && userId) {
    try {
      if (!(await proForAi(userId))) return json({ error: 'pro_required' }, 403);
    } catch (e) {
      console.error('[brief] pro', e);
      return json({ error: 'server_misconfigured' }, 500);
    }
  }

  const evalModel = req.headers.get('x-eval-model') ?? '';
  const model = isEval && EVAL_MODELS.has(evalModel) ? evalModel : MODEL;

  // A photo: checked before any counter is touched.
  const image = form.get('image');
  let photo: Photo | null = null;
  if (typeof image === 'string' && image) {
    if (image.length > MAX_PHOTO_CHARS) return json({ error: 'photo_too_large' }, 413);
    const info = readPhoto(image);
    if (!info) return json({ error: 'bad_photo' }, 400);
    if (info.width > MAX_PHOTO_SIDE || info.height > MAX_PHOTO_SIDE) return json({ error: 'photo_too_large' }, 413);
    photo = { data: image, orientation: info.orientation };
  }

  // Budget: a free daily call, or one charged to the wallet (see the header comment).
  let pro = false;
  /** True when this call is charged to the wallet; false for the free daily calls and eval. */
  let paid = false;
  /** Whether a daily counter was taken (and is given back on failure). */
  let counted = false;
  /** The free plan's one photo: no daily counter, no wallet. */
  let trial = false;
  if (userId && photo) {
    try {
      if (!(await proForAi(userId))) {
        const { data, error } = await adminClient().rpc('ai_photo_take', { p_user: userId, p_max: PHOTO_TRIES });
        if (error) throw new Error(error.message);
        if (data !== true) return json({ error: 'pro_required', offer: 'photo' }, 403);
        trial = true;
      }
    } catch (e) {
      console.error('[photo] trial', e);
      return json({ error: 'server_misconfigured' }, 500);
    }
  }
  if (userId && !trial) {
    try {
      pro = await proForAi(userId);
      const { data, error } = await adminClient().rpc('ai_take', { p_user: userId, p_limit: pro ? DAILY_PRO : DAILY_FREE });
      if (error) throw new Error(error.message);
      counted = typeof data === 'number' && data >= 0;
      if (pro) {
        if (!counted) return json({ error: 'daily_limit' }, 429);
        paid = true;
      } else {
        // A free daily call only while this month's free calls cost us less than the cap.
        if (counted && (await freeLeft(userId)) <= 0) {
          await adminClient().rpc('ai_refund', { p_user: userId });
          counted = false;
        }
        // Before the paywall the free plan simply stops at its daily number, as it always did.
        if (!counted && !PAYWALL_ON) return json({ error: 'daily_limit' }, 429);
        paid = !counted;
      }
      if (paid && PAYWALL_ON && (await available(userId, pro)) <= 0) {
        if (counted) await adminClient().rpc('ai_refund', { p_user: userId });
        return pro ? json({ error: 'monthly_limit', offer: 'pack' }, 429) : json({ error: 'daily_limit', offer: 'pro' }, 429);
      }
    } catch (e) {
      console.error('[quota]', e);
      return json({ error: 'server_misconfigured' }, 500);
    }
    maybeCleanupUsage();
  }
  /** `ours`: our side failed. Otherwise the AI did its work, but there was nothing in the photo for the user. */
  const refundTrial = async (ours: boolean) => {
    if (!userId || !trial) return;
    const { error } = await adminClient().rpc('ai_photo_refund', { p_user: userId, p_failed: ours });
    if (error) console.error('[photo] refund', error.message);
  };
  const refund = async () => {
    if (!userId || !counted) return;
    const { error } = await adminClient().rpc('ai_refund', { p_user: userId });
    if (error) console.error('[quota] refund', error.message);
  };
  const charge = async (micros: number) => {
    if (!userId) return;
    if (paid) await spend(userId, pro, micros);
    else if (counted || trial) await spendFree(userId, micros);
  };

  if (photo) {
    try {
      const { tasks, micros } = await extractTasks({ photo }, context, model);
      await charge(micros);
      if (!tasks.length) await refundTrial(false);
      // The cost is for the eval script only.
      return json({ transcript: '', tasks, ...(isEval ? { micros } : {}) });
    } catch (e) {
      await refund();
      await refundTrial(!(e instanceof RefusalError));
      return aiError(e, '');
    }
  }

  // 1. Speech → text
  let transcript = String(form.get('text') ?? '').trim();
  const audio = form.get('audio');
  if (audio instanceof File && audio.size > 0) {
    if (audio.size > MAX_AUDIO_BYTES) return json({ error: 'audio_too_large' }, 413);
    try {
      transcript = await transcribe(audio, context.lists);
      await charge(transcriptionCostMicros(audio.size));
    } catch (e) {
      console.error('transcribe', e);
      await refund();
      return json({ error: 'transcription_failed' }, 502);
    }
  }
  transcript = transcript.slice(0, MAX_TEXT);
  if (mode === 'brief') {
    if (!transcript) {
      await refund();
      return json({ error: 'bad_request' }, 400);
    }
    try {
      const { brief, micros } = await writeBrief(transcript, context);
      await charge(micros);
      return json({ brief });
    } catch (e) {
      console.error('[brief]', e);
      await refund();
      return json({ error: 'ai_failed' }, 502);
    }
  }
  if (!transcript || mode === 'transcribe') return json({ transcript, tasks: [] });

  // 2. Text → tasks
  try {
    const { tasks, micros } = await extractTasks({ transcript }, context, model);
    await charge(micros);
    return json({ transcript, tasks });
  } catch (e) {
    await refund();
    return aiError(e, transcript);
  }
});

function aiError(e: unknown, transcript: string): Response {
  if (e instanceof RefusalError) return json({ error: 'refused', transcript }, 422);
  if (e instanceof Anthropic.RateLimitError) return json({ error: 'rate_limited', transcript }, 429);
  if (e instanceof Anthropic.AuthenticationError) {
    console.error('anthropic auth', e.message);
    return json({ error: 'server_misconfigured', transcript }, 500);
  }
  if (e instanceof Anthropic.APIError) {
    console.error('anthropic', e.status, e.message);
    return json({ error: 'ai_failed', transcript }, 502);
  }
  console.error('extract', e);
  return json({ error: 'ai_failed', transcript }, 502);
}

async function transcribe(audio: File, lists: Context['lists']): Promise<string> {
  const key = Deno.env.get('OPENAI_API_KEY');
  if (!key) throw new Error('OPENAI_API_KEY is not set');
  // A hint improves names and domain words; language is auto-detected (Russian/English mix is fine).
  const hint = `Заметки и задачи для ежедневника. Списки: ${lists.map((l) => l.name).join(', ')}.`;
  let lastError = '';
  for (const model of TRANSCRIBE_FALLBACKS) {
    const body = new FormData();
    body.append('file', audio, audio.name || 'speech.m4a');
    body.append('model', model);
    body.append('prompt', hint);
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body,
    });
    if (res.ok) {
      const data = await res.json();
      return String(data.text ?? '').trim();
    }
    lastError = `OpenAI ${model} ${res.status}: ${await res.text()}`;
    // Only a rejected model is worth retrying; auth, quota and outages fail the same way on any model.
    if (res.status !== 400 && res.status !== 404) break;
    console.warn(lastError);
  }
  throw new Error(lastError);
}

class RefusalError extends Error {}

interface Photo {
  /** Base64 JPEG. */
  data: string;
  orientation: number;
}

function factsOf(ctx: Context): string[] {
  return Array.isArray(ctx.memory)
    ? ctx.memory.filter((f): f is string => typeof f === 'string' && f.trim() !== '').slice(0, MAX_FACTS).map((f) => f.slice(0, MAX_FACT_CHARS))
    : [];
}

async function writeBrief(tasks: string, ctx: Context): Promise<{ brief: string; micros: number }> {
  const lang = ctx.lang === 'en' ? 'English' : 'Russian';
  const facts = factsOf(ctx);
  const day = typeof ctx.day === 'string' ? ctx.day.slice(0, 60) : '';
  const response = await anthropic.messages.create({
    model: BRIEF_MODEL,
    max_tokens: 400,
    system: BRIEF_SYSTEM,
    messages: [
      {
        role: 'user',
        content:
          `Language: ${lang}.${day ? ` The day: ${day}.` : ''}\n` +
          `Tasks:\n<tasks>\n${tasks.slice(0, 3000)}\n</tasks>\n` +
          (facts.length ? `Facts:\n${facts.map((f) => `- ${f.replace(/\s+/g, ' ')}`).join('\n')}\n` : ''),
      },
    ],
  });
  const text = response.content.find((b) => b.type === 'text');
  const brief = text && text.type === 'text' ? text.text.trim().replace(/\s+/g, ' ').slice(0, 300) : '';
  if (!brief) throw new Error('empty brief');
  const micros = modelCostMicros(response.model, response.usage);
  console.log(JSON.stringify({ ev: 'brief_usage', model: response.model, in: response.usage.input_tokens, out: response.usage.output_tokens, micros }));
  return { brief, micros };
}

async function extractTasks(input: { transcript: string } | { photo: Photo }, ctx: Context, model: string): Promise<{ tasks: unknown[]; micros: number }> {
  const lists = listsBlock(ctx.lists);
  const facts = factsOf(ctx);
  const memory = facts.length
    ? `What this person asked the assistant to remember (use only to fill in details the speech clearly refers to, such as a usual time, a place or which list; never create tasks from these facts alone):\n${facts.map((f) => `- ${f.replace(/\s+/g, ' ')}`).join('\n')}\n\n`
    : '';
  const intro = `Current local date and time: ${ctx.now} (${ctx.weekday}), timezone ${ctx.timezone}.\nLists:\n${lists}\n\n${memory}`;
  const response = await anthropic.beta.messages.create({
    model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema: TASKS_SCHEMA } },
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content:
          'photo' in input
            ? [
                { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: input.photo.data } },
                {
                  type: 'text',
                  text: `${intro}App language: ${ctx.lang === 'en' ? 'English' : 'Russian'}.\n${orientationHint(input.photo.orientation)}${PHOTO_PROMPT}`,
                },
              ]
            : `${intro}Speech:\n<speech>\n${input.transcript}\n</speech>`,
      },
    ],
  });
  if (response.stop_reason === 'refusal') throw new RefusalError();
  if (response.stop_reason === 'max_tokens') throw new Error('output truncated');
  const text = response.content.find((b) => b.type === 'text');
  if (!text || text.type !== 'text') throw new Error('no text block');
  const parsed = JSON.parse(text.text) as { tasks?: unknown[] };
  const micros = modelCostMicros(response.model, response.usage);
  console.log(JSON.stringify({ ev: 'photo' in input ? 'photo_usage' : 'parse_usage', model: response.model, in: response.usage.input_tokens, out: response.usage.output_tokens, micros }));
  return { tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [], micros };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
