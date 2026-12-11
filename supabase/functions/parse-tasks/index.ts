import Anthropic from 'npm:@anthropic-ai/sdk';

import { userFromRequest } from '../_shared/auth.ts';
import { listsBlock, SYSTEM_PROMPT, type PromptList } from './prompt.ts';
import { TASKS_SCHEMA } from './schema.ts';

/**
 * POST multipart/form-data
 *   audio    (optional) recorded speech, m4a
 *   text     (optional) typed or already recognised text
 *   context  JSON: { now: "YYYY-MM-DDTHH:MM", weekday, timezone, lists: [{ id, name }] }
 *   mode     (optional) "transcribe": only speech to text, no tasks (voice input in the assistant chat)
 * Header: Authorization: Bearer <user access token>  (the app, signed-in users only)
 *     or x-planner-token: <PLANNER_TOKEN>             (eval script; this secret is never in the app)
 * → { transcript, tasks }
 *
 * Secrets (supabase secrets set ...): ANTHROPIC_API_KEY, OPENAI_API_KEY, PLANNER_TOKEN,
 * optional CLAUDE_MODEL, CLAUDE_EFFORT, TRANSCRIBE_MODEL.
 */
const MODEL = Deno.env.get('CLAUDE_MODEL') ?? 'claude-opus-5-5';
const EFFORT = (Deno.env.get('CLAUDE_EFFORT') ?? 'low') as 'low' | 'medium' | 'high';
const TRANSCRIBE_MODEL = Deno.env.get('TRANSCRIBE_MODEL') ?? 'gpt-transcribe';
/** Tried in order when a model is rejected (400/404), e.g. retired or not enabled for the account. */
const TRANSCRIBE_FALLBACKS = [TRANSCRIBE_MODEL, 'gpt-4o-transcribe'].filter((m, i, a) => a.indexOf(m) === i);
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const MAX_TEXT = 6000;

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY

interface Context {
  now: string;
  weekday: string;
  timezone: string;
  lists: PromptList[];
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const token = Deno.env.get('PLANNER_TOKEN');
  const isEval = !!token && req.headers.get('x-planner-token') === token;
  if (!isEval) {
    let user = null;
    try {
      user = await userFromRequest(req);
    } catch (e) {
      console.error('[auth]', e);
      return json({ error: 'server_misconfigured' }, 500);
    }
    if (!user) return json({ error: 'unauthorized' }, 401);
  }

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

  // 1. Speech → text
  let transcript = String(form.get('text') ?? '').trim();
  const audio = form.get('audio');
  if (audio instanceof File && audio.size > 0) {
    if (audio.size > MAX_AUDIO_BYTES) return json({ error: 'audio_too_large' }, 413);
    try {
      transcript = await transcribe(audio, context.lists);
    } catch (e) {
      console.error('transcribe', e);
      return json({ error: 'transcription_failed' }, 502);
    }
  }
  transcript = transcript.slice(0, MAX_TEXT);
  if (!transcript || form.get('mode') === 'transcribe') return json({ transcript, tasks: [] });

  // 2. Text → tasks
  try {
    const tasks = await extractTasks(transcript, context);
    return json({ transcript, tasks });
  } catch (e) {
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
});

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

async function extractTasks(transcript: string, ctx: Context): Promise<unknown[]> {
  const lists = listsBlock(ctx.lists);
  const response = await anthropic.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema: TASKS_SCHEMA } },
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content:
          `Current local date and time: ${ctx.now} (${ctx.weekday}), timezone ${ctx.timezone}.\n` +
          `Lists:\n${lists}\n\n` +
          `Speech:\n<speech>\n${transcript}\n</speech>`,
      },
    ],
  });
  if (response.stop_reason === 'refusal') throw new RefusalError();
  if (response.stop_reason === 'max_tokens') throw new Error('output truncated');
  const text = response.content.find((b) => b.type === 'text');
  if (!text || text.type !== 'text') throw new Error('no text block');
  const parsed = JSON.parse(text.text) as { tasks?: unknown[] };
  return Array.isArray(parsed.tasks) ? parsed.tasks : [];
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
