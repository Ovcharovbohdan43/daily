import Anthropic from 'npm:@anthropic-ai/sdk';

import { adminClient, json, safeEqual } from '../_shared/auth.ts';
import { available, modelCostMicros, PAYWALL_ON, spend } from '../_shared/wallet.ts';
import { findOccasion, localDate, localStamp, slotAt, type AgentTask, type Occasion, type Slot } from './occasions.ts';

/**
 * Server-side Daily: writes first when there is a reason (migration 20261223120000_daily_agent.sql).
 *
 * POST, called every hour by pg_cron with `x-agent-token: <AGENT_TOKEN>`. Body (optional, for a
 * manual test with the same token): { user_id, slot: "morning" | "evening" | "weekly", force: true }
 * runs one user now, ignoring the hour and the one-a-day rule.
 *
 * For each user with Pro + «Дейли пишет первым» on + a registered device whose local hour is a slot:
 *   1. reads their synced rows (sync_rows: tasks, checklist items, completions, memory);
 *   2. finds a reason with plain rules (occasions.ts); none: nothing happens, nothing is spent;
 *   3. the model words a short message and an optional proposal (structured output);
 *   4. stores it in agent_messages, marks the reason used, sends an Expo push to the user's devices.
 * The cost goes to the user's AI wallet like any assistant call; an empty wallet skips the user.
 * Nothing in the user's data is changed here: the app applies a proposal only after «Да».
 *
 * Secrets: AGENT_TOKEN, ANTHROPIC_API_KEY; optional AGENT_MODEL, AGENT_MAX_USERS.
 */
const MODEL = Deno.env.get('AGENT_MODEL') ?? 'claude-sonnet-5-5';
const MAX_USERS = Number(Deno.env.get('AGENT_MAX_USERS') ?? 200);
const MAX_ROWS = 20_000;

const anthropic = new Anthropic();

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['text', 'accept_label', 'actions'],
  properties: {
    text: { type: 'string', description: 'The message, 1-3 short sentences, at most 280 characters.' },
    accept_label: {
      anyOf: [{ type: 'string', description: 'Text of the «yes» button, 1-3 words, e.g. «Перенести на субботу».' }, { type: 'null' }],
    },
    actions: {
      type: 'array',
      description: 'What the yes button does. Empty when the message proposes nothing concrete.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'task_id', 'remind_at', 'title', 'items'],
        properties: {
          type: { type: 'string', enum: ['reschedule', 'add_task', 'add_checklist'] },
          task_id: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'For reschedule and add_checklist: the id of the task given.' },
          remind_at: { anyOf: [{ type: 'string', description: 'Local time YYYY-MM-DDTHH:MM.' }, { type: 'null' }] },
          title: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'For add_task: the new task title.' },
          items: { type: 'array', items: { type: 'string' }, description: 'For add_checklist: 3-7 short items.' },
        },
      },
    },
  },
} as const;

const SYSTEM = `You are Daily (Дейли), the friendly assistant inside a daily planner app. You are writing FIRST, as a push notification and a chat message, because the app noticed something worth a word. Be brief, warm and useful, never pushy or guilt-tripping.

The user message gives the reason (kind), the facts, the current local time and sometimes a few facts the person asked you to remember.
- event: something in a few days worth preparing for (a birthday, trip, doctor, exam). Offer one concrete preparation: usually add_task (e.g. buy a present the day before, at a sensible time) or add_checklist to that task (things to pack or bring).
- deadline: an important task due soon with nothing prepared. Offer add_checklist with the first steps.
- stuck: a one-off task overdue for days. Ask gently if it still matters; offer reschedule to a realistic time soon (not in the middle of the night, prefer the next free evening or weekend morning).
- stale: a task with no time, open for many days. Offer reschedule to a concrete time, or simply ask whether to keep it.
- weekly: the week in review. Say how it went in one sentence (credit what was done; the best day if clear), mention overdue tasks if any, wish a good week. Usually no actions.

Rules: write in the requested language; at most 280 characters; no emoji, no greeting like «Привет», no em dashes, no lists; times in the text in the person's local time in natural words. Use only the facts given, never invent people, dates or details. Use the task ids exactly as given. remind_at must be in the future, format YYYY-MM-DDTHH:MM. accept_label only when there are actions. If what you would propose is already among the planned tasks (same meaning, other words count), do not propose it: mention it is planned, or offer a different useful step, or no action at all.`;

interface Body {
  user_id?: string;
  slot?: Slot;
  force?: boolean;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const secret = Deno.env.get('AGENT_TOKEN');
  const sent = req.headers.get('x-agent-token') ?? '';
  if (!secret || !sent || !safeEqual(sent, secret)) return json({ error: 'unauthorized' }, 401);

  let body: Body = {};
  try {
    body = await req.json();
  } catch {
    // the schedule sends {}
  }
  const now = Date.now();
  const db = adminClient();

  let profiles = db.from('profiles').select('id, last_seen_at').eq('agent_enabled', true).gt('pro_until', new Date(now).toISOString()).limit(MAX_USERS);
  if (body.user_id) profiles = profiles.eq('id', body.user_id);
  const { data: users, error } = await profiles;
  if (error) {
    console.error('[agent] profiles', error.message);
    return json({ error: 'server_misconfigured' }, 500);
  }

  const results: Record<string, string> = {};
  for (const u of users ?? []) {
    try {
      results[u.id] = await runUser(u.id, now, body, u.last_seen_at ? Date.parse(u.last_seen_at) : null);
    } catch (e) {
      console.error('[agent] user', u.id, e);
      results[u.id] = 'error';
    }
  }
  console.log(JSON.stringify({ ev: 'agent_run', users: (users ?? []).length, results }));
  return json({ ok: true, results });
});

/** Not opened for a week: only the Sunday review. A month: nothing (no AI spent on people who left). */
const QUIET_AFTER_MS = 7 * 86_400_000;
const STOP_AFTER_MS = 30 * 86_400_000;

async function runUser(userId: string, now: number, body: Body, lastSeen: number | null): Promise<string> {
  const db = adminClient();
  const { data: tokens } = await db.from('push_tokens').select('token, time_zone, lang').eq('user_id', userId);
  if (!tokens?.length) return 'no_device';
  const { time_zone: timeZone, lang } = tokens[0] as { time_zone: string; lang: string };

  const slot = body.force && body.slot ? body.slot : slotAt(now, timeZone);
  if (!slot) return 'not_now';
  // Unknown (never reported since activity tracking began) counts as active.
  const away = lastSeen == null ? 0 : now - lastSeen;
  if (!body.force && away > STOP_AFTER_MS) return 'dormant';
  if (!body.force && away > QUIET_AFTER_MS && slot !== 'weekly') return 'inactive';
  const day = localDate(now, timeZone);
  if (!body.force) {
    const { count } = await db.from('agent_messages').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('local_day', day);
    if ((count ?? 0) > 0) return 'already_today';
  }

  const { data: rows, error } = await db
    .from('sync_rows')
    .select('tbl, data')
    .eq('user_id', userId)
    .eq('deleted', false)
    .in('tbl', ['tasks', 'checklist_items', 'completions', 'memories'])
    .limit(MAX_ROWS);
  if (error) throw new Error(`sync_rows: ${error.message}`);

  const tasks: AgentTask[] = [];
  const withChecklist = new Set<string>();
  const completions: number[] = [];
  const memories: string[] = [];
  for (const r of rows ?? []) {
    const d = (r.data ?? {}) as Record<string, unknown>;
    if (r.tbl === 'tasks' && typeof d.id === 'string' && typeof d.title === 'string') {
      tasks.push({
        id: d.id,
        title: d.title,
        remind_at: typeof d.remind_at === 'number' ? d.remind_at : null,
        repeat_rule: typeof d.repeat_rule === 'string' ? d.repeat_rule : 'none',
        priority: typeof d.priority === 'number' ? d.priority : 0,
        done_at: typeof d.done_at === 'number' ? d.done_at : null,
        created_at: typeof d.created_at === 'number' ? d.created_at : now,
        deleted_at: typeof d.deleted_at === 'number' ? d.deleted_at : null,
      });
    } else if (r.tbl === 'checklist_items' && typeof d.task_id === 'string') {
      withChecklist.add(d.task_id);
    } else if (r.tbl === 'completions' && typeof d.done_at === 'number') {
      completions.push(d.done_at);
    } else if (r.tbl === 'memories' && typeof d.text === 'string' && d.deleted_at == null) {
      memories.push(d.text);
    }
  }

  const { data: usedRows } = await db.from('agent_occasions').select('key').eq('user_id', userId);
  const used = new Set((usedRows ?? []).map((r: { key: string }) => r.key));
  const occasion = findOccasion({ tasks, withChecklist, completions, now, timeZone }, slot, used);
  if (!occasion) return 'nothing';

  if (PAYWALL_ON && (await available(userId, true)) <= 0) return 'no_budget';

  const written = await word(occasion, { now, timeZone, lang, memories, tasks });
  await spend(userId, true, written.micros);

  // The reason is used even if the push fails: the message waits in the chat.
  await db.from('agent_occasions').upsert({ user_id: userId, key: occasion.key });
  const { data: msg, error: insertError } = await db
    .from('agent_messages')
    .insert({
      user_id: userId,
      local_day: day,
      occasion: occasion.key,
      kind: occasion.kind,
      text: written.text,
      actions: written.actions,
      accept_label: written.actions.length ? written.acceptLabel : null,
    })
    .select('id')
    .single();
  if (insertError) throw new Error(`agent_messages: ${insertError.message}`);

  await push(tokens.map((t: { token: string }) => t.token), lang === 'en' ? 'Daily' : 'Дейли', written.text, { kind: 'agent', messageId: msg.id });
  return `sent:${occasion.kind}`;
}

interface Written {
  text: string;
  acceptLabel: string | null;
  actions: Record<string, unknown>[];
  micros: number;
}

async function word(
  o: Occasion,
  ctx: { now: number; timeZone: string; lang: string; memories: string[]; tasks: AgentTask[] },
): Promise<Written> {
  const facts = relevantMemories(o.task?.title ?? '', ctx.memories);
  const planned = nearbyTasks(o, ctx.tasks, ctx.now, ctx.timeZone);
  const content =
    `Language: ${ctx.lang === 'en' ? 'English' : 'Russian'}.\n` +
    `Now (local): ${localStamp(ctx.now, ctx.timeZone)}, weekday ${new Intl.DateTimeFormat('en-US', { timeZone: ctx.timeZone, weekday: 'long' }).format(new Date(ctx.now))}.\n` +
    `Reason: ${o.kind}.\n` +
    (o.task ? `Task id: ${o.task.id}\n` : '') +
    `Facts: ${JSON.stringify(o.facts)}\n` +
    (planned.length ? `Already planned around then (do not propose these again):\n${planned.join('\n')}\n` : '') +
    (facts.length ? `Remembered:\n${facts.map((f) => `- ${f}`).join('\n')}\n` : '');

  const response = await anthropic.beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content }],
  });
  const block = response.content.find((b) => b.type === 'text');
  if (!block || block.type !== 'text') throw new Error('no text block');
  const out = JSON.parse(block.text) as { text?: unknown; accept_label?: unknown; actions?: unknown };
  const text = typeof out.text === 'string' ? out.text.trim().slice(0, 500) : '';
  if (!text) throw new Error('empty message');
  const micros = modelCostMicros(response.model, response.usage);
  console.log(JSON.stringify({ ev: 'agent_usage', model: response.model, in: response.usage.input_tokens, out: response.usage.output_tokens, micros }));
  return {
    text,
    acceptLabel: typeof out.accept_label === 'string' ? out.accept_label.trim().slice(0, 40) : null,
    actions: validActions(out.actions, ctx.tasks, ctx.now, ctx.timeZone),
    micros,
  };
}

/** Only actions the app can apply safely: known task ids, future times, sane sizes. */
function validActions(raw: unknown, tasks: AgentTask[], now: number, timeZone: string): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set(tasks.map((t) => t.id));
  const nowStamp = localStamp(now, timeZone);
  const time = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) && v > nowStamp ? v : null);
  const out: Record<string, unknown>[] = [];
  for (const a of raw.slice(0, 3)) {
    if (!a || typeof a !== 'object') continue;
    const x = a as Record<string, unknown>;
    if (x.type === 'reschedule' && typeof x.task_id === 'string' && ids.has(x.task_id) && time(x.remind_at)) {
      out.push({ type: 'reschedule', task_id: x.task_id, remind_at: x.remind_at });
    } else if (x.type === 'add_task' && typeof x.title === 'string' && x.title.trim()) {
      out.push({ type: 'add_task', title: x.title.trim().slice(0, 200), remind_at: time(x.remind_at) });
    } else if (x.type === 'add_checklist' && typeof x.task_id === 'string' && ids.has(x.task_id) && Array.isArray(x.items)) {
      const items = x.items.filter((i): i is string => typeof i === 'string' && i.trim() !== '').map((i) => i.trim().slice(0, 120)).slice(0, 10);
      if (items.length) out.push({ type: 'add_checklist', task_id: x.task_id, items });
    }
  }
  return out;
}

/**
 * Open tasks between now and a day after the occasion's task (the next 3 days for one without a
 * time), so Daily does not propose «buy a present» when it is already on the list.
 */
function nearbyTasks(o: Occasion, tasks: AgentTask[], now: number, timeZone: string): string[] {
  if (!o.task || o.kind === 'weekly') return [];
  const until = (o.task.remind_at ?? now) + (o.task.remind_at != null ? 86_400_000 : 3 * 86_400_000);
  return tasks
    .filter((t) => t.id !== o.task!.id && t.done_at == null && t.deleted_at == null && t.remind_at != null && t.remind_at >= now - 86_400_000 && t.remind_at <= until)
    .sort((a, b) => (a.remind_at ?? 0) - (b.remind_at ?? 0))
    .slice(0, 20)
    .map((t) => `- ${localStamp(t.remind_at!, timeZone)} ${t.title.slice(0, 120)}`);
}

/** Memory facts that share a word stem with the task (the rest of the memory is not sent). */
function relevantMemories(title: string, memories: string[]): string[] {
  const stems = (s: string) => (s.toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 4).map((w) => w.slice(0, 5));
  const words = new Set(stems(title));
  if (!words.size) return [];
  return memories.filter((m) => stems(m).some((s) => words.has(s))).slice(0, 5).map((m) => m.slice(0, 300));
}

/** Expo push to every device of the user; tokens Apple no longer knows are dropped. */
async function push(tokens: string[], title: string, body: string, data: Record<string, unknown>) {
  if (!tokens.length) return;
  const messages = tokens.map((to) => ({ to, title, body, data, sound: 'notification.wav' }));
  try {
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages),
    });
    const out = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
    const gone = (out.data ?? []).map((r, i) => (r.status === 'error' && r.details?.error === 'DeviceNotRegistered' ? tokens[i] : null)).filter(Boolean);
    if (gone.length) await adminClient().from('push_tokens').delete().in('token', gone as string[]);
  } catch (e) {
    console.error('[agent] push', e);
  }
}
