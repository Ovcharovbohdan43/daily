/// <reference types="node" />
/**
 * Assistant chat eval: each case is one user message sent to the deployed `chat` function, with the
 * tool calls answered from a small fake planner (tasks + memory) the way the app would, until the
 * model replies. Checks which tools it used and what it said.
 *   npm run eval:chat              all cases
 *   npm run eval:chat -- memory    only cases whose name contains «memory»
 * EVAL_MODEL=claude-haiku-5-5 runs the cases on another model (the deployed function allows it for eval only).
 * EVAL_APP_TOOLS=1 asks as an app build before 1.1.0 does (first set of tools only).
 * Needs EXPO_PUBLIC_AI_URL (or EXPO_PUBLIC_CHAT_URL) and PLANNER_TOKEN in .env. Every model turn is
 * a real (billed) request; eval requests do not use any user's daily budget.
 * Time is frozen to Wed 2026-12-09 14:20 so expectations are stable.
 */
import { readFileSync } from 'node:fs';

import { buildChatContext, taskView } from '@/features/chat/context';
import { scoreText } from '@/features/memory/search';
import { matchCount, matchesQuery } from '@/features/tasks/search';
import type { Task } from '@/features/tasks/types';

interface CaseTask {
  id: string;
  title: string;
  at?: string;
  notes?: string;
  list?: string;
  checklist?: { id: string; text: string; done?: boolean }[];
}
interface Expect {
  /** Each must be called at least once. */
  tools?: string[];
  /** For each group, at least one of its tools must be called. */
  toolsAny?: string[][];
  /** Never called. */
  toolsNot?: string[];
  noTools?: boolean;
  firstTool?: string;
  /** Regexes (case-insensitive) the final reply must / must not match. */
  replyHas?: string[];
  replyNot?: string[];
  replyMax?: number;
  /** Tool name (or «a|b») → regex that the JSON of its inputs must match. */
  inputHas?: Record<string, string>;
  /** Tool name → the least number of times it must be called. */
  minCalls?: Record<string, number>;
}
interface Case {
  name: string;
  say: string;
  tasks?: CaseTask[];
  memories?: { id: string; text: string }[];
  expect: Expect;
}

type Block = { type: string; id?: string; name?: string; input?: unknown; text?: string };
type Message = { role: 'user' | 'assistant'; content: unknown };

function env(): Record<string, string> {
  const out: Record<string, string> = {};
  let content = '';
  try {
    content = readFileSync('.env', 'utf8');
  } catch {
    return out;
  }
  for (const line of content.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const NOW = new Date('2026-12-09T14:20').getTime();
const LISTS = [
  { id: 'inbox', name: 'Входящие' },
  { id: 'work', name: 'Работа' },
  { id: 'personal', name: 'Личное' },
];
const MAX_ROUNDS = 5;

function toTask(t: CaseTask): Task {
  return {
    id: t.id, title: t.title, notes: t.notes ?? '', list: t.list ?? 'inbox', remindAt: t.at ? new Date(t.at).getTime() : null,
    repeatRule: 'none', snoozeAt: null, preRemindMin: null, nagMin: null, priority: 0, doneAt: null, createdAt: 0, updatedAt: 0,
    checklistTotal: t.checklist?.length ?? 0, checklistDone: t.checklist?.filter((i) => i.done).length ?? 0, attachmentCount: 0, listName: null, listColor: null,
  };
}

/** Answers tool calls from the case's fake planner, like src/features/chat/tools.ts would. */
function fakeTools(c: Case) {
  const tasks = (c.tasks ?? []).map(toTask);
  const memories = [...(c.memories ?? [])];
  let n = 0;
  const view = (m: { id: string; text: string }) => ({ id: m.id, text: m.text, saved: '2026-11-20' });
  const search = (q: string, limit: number) =>
    memories
      .map((m) => ({ m, s: scoreText(m.text, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, limit)
      .map((x) => view(x.m));

  return (name: string, input: Record<string, unknown>): unknown => {
    switch (name) {
      case 'find_tasks': {
        const q = typeof input.query === 'string' ? input.query : '';
        const hay = (t: Task) => `${t.title} ${t.notes}`.toLowerCase();
        let found = q ? tasks.filter((t) => matchesQuery(hay(t), q)) : tasks;
        if (q && !found.length) found = tasks.filter((t) => matchCount(hay(t), q) > 0);
        const items = (id: string) => (c.tasks ?? []).find((x) => x.id === id)?.checklist?.map((i) => ({ id: i.id, text: i.text, done: !!i.done }));
        return { count: found.length, tasks: found.map((t) => ({ ...taskView(t, undefined, NOW), checklist_items: items(t.id) })) };
      }
      case 'create_task':
        return { created: { id: `new${++n}`, title: input.title, when: input.remind_at ?? null, list_id: input.list_id ?? 'inbox' } };
      case 'update_task': {
        const t = tasks.find((x) => x.id === input.id);
        if (!t) return { error: `no task with id ${input.id}` };
        if (typeof input.remind_at === 'string') t.remindAt = new Date(input.remind_at).getTime();
        if (typeof input.title === 'string') t.title = input.title;
        return { updated: taskView(t, undefined, NOW) };
      }
      case 'complete_task':
      case 'skip_occurrence':
      case 'reopen_task':
      case 'delete_task': {
        const t = tasks.find((x) => x.id === input.id);
        return t ? { ok: true, task: taskView(t, undefined, NOW) } : { error: `no task with id ${input.id}` };
      }
      case 'remember': {
        const text = String(input.text ?? '');
        const similar = search(text, 3);
        const m = { id: `m${++n}`, text };
        memories.push(m);
        return { remembered: view(m), similar: similar.length ? similar : undefined };
      }
      case 'recall': {
        const q = typeof input.query === 'string' ? input.query : '';
        const limit = typeof input.limit === 'number' ? input.limit : 10;
        const found = q.trim() ? search(q, limit) : memories.slice(0, limit).map(view);
        return { count: found.length, memories: found };
      }
      case 'update_memory':
      case 'forget': {
        const i = memories.findIndex((m) => m.id === input.id);
        if (i < 0) return { error: `no memory with id ${input.id}` };
        if (name === 'forget') memories.splice(i, 1);
        else memories[i] = { ...memories[i], text: String(input.text ?? '') };
        return { ok: true };
      }
      case 'add_checklist':
      case 'update_checklist': {
        const t = tasks.find((x) => x.id === input.task_id);
        return t ? { ok: true, task: taskView(t, undefined, NOW) } : { error: `no task with id ${input.task_id}` };
      }
      case 'list_templates':
        return { count: 1, templates: [{ id: 'tpl_trip', name: 'Командировка', items: ['Билеты', 'Гостиница', 'Документы и паспорт'] }] };
      case 'create_template':
        return { created_template: { id: `tpl${++n}`, name: input.name, items: input.items } };
      case 'create_list':
        return { created_list: { id: `list${++n}`, name: input.name } };
      case 'read_journal':
        return { count: 1, notes: [{ day: '2026-12-07', text: 'Сдал отчёт, вечером бассейн.' }] };
      case 'write_journal':
        return { saved: { day: input.day, text: input.text } };
      case 'done_report':
        return { total: 7, by_day: { '2026-12-07': 3, '2026-12-08': 4 }, by_list: { work: 5, inbox: 2 }, items: [{ id: 'd1', title: 'Сдать отчёт', done: '2026-12-08T17:10' }] };
      case 'free_time':
        return { calendar: 'connected, meetings are taken into account', hours_checked: '09:00-21:00', days: [{ day: '2026-12-09', free: ['16:00-17:30', '19:00-21:00'] }, { day: '2026-12-10', free: ['09:00-11:00', '14:00-21:00'] }] };
      case 'plan_day':
        return { calendar: 'connected, meetings are taken into account', placed: ((input.tasks as { id: string }[]) ?? []).map((x, i) => ({ id: x.id, title: tasks.find((t) => t.id === x.id)?.title, when: `${input.day}T${16 + i}:00` })) };
      case 'bulk_change':
        return { changed: ((input.ids as string[]) ?? []).length };
      case 'habit_stats':
        return { days: input.days, habits: [{ id: 'h1', title: 'Бег', repeat: 'every day at 07:00', done: 9, last_done: '2026-12-08', days_in_a_row: 2 }] };
      case 'set_nagging':
      case 'update_list':
      case 'delete_list':
      case 'open_screen':
        return { ok: true };
      default:
        return { error: `unknown tool ${name}` };
    }
  };
}

async function turn(url: string, token: string, messages: Message[]): Promise<{ content: Block[]; stop_reason: string | null }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'x-app-tools': process.env.EVAL_APP_TOOLS ?? '2', 'x-planner-token': token, 'Content-Type': 'application/json', ...(process.env.EVAL_MODEL ? { 'x-eval-model': process.env.EVAL_MODEL } : {}) },
    body: JSON.stringify({ messages }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function run(url: string, token: string, c: Case) {
  const tasks = (c.tasks ?? []).map(toTask);
  const context = buildChatContext(NOW, LISTS, tasks, 'Europe/Moscow', null, (c.memories ?? []).length, null, c.say).text;
  const messages: Message[] = [{ role: 'user', content: [{ type: 'text', text: context }, { type: 'text', text: c.say }] }];
  const answer = fakeTools(c);
  const calls: { name: string; input: Record<string, unknown> }[] = [];
  let reply = '';
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const t = await turn(url, token, messages);
    messages.push({ role: 'assistant', content: t.content });
    reply += t.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    if (t.stop_reason === 'refusal') return { calls, reply: `${reply}\n[refusal]`, refused: true };
    const uses = t.content.filter((b) => b.type === 'tool_use');
    if (!uses.length) break;
    const results = uses.map((u) => {
      const input = (u.input ?? {}) as Record<string, unknown>;
      calls.push({ name: u.name!, input });
      return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(answer(u.name!, input)) };
    });
    messages.push({ role: 'user', content: results });
  }
  return { calls, reply: reply.trim(), refused: false };
}

function check(e: Expect, calls: { name: string; input: Record<string, unknown> }[], reply: string): string[] {
  const errs: string[] = [];
  const names = calls.map((c) => c.name);
  for (const t of e.tools ?? []) if (!names.includes(t)) errs.push(`did not call ${t}`);
  for (const group of e.toolsAny ?? []) if (!group.some((t) => names.includes(t))) errs.push(`called none of ${group.join('/')}`);
  for (const t of e.toolsNot ?? []) if (names.includes(t)) errs.push(`called ${t}`);
  for (const [t, min] of Object.entries(e.minCalls ?? {})) {
    const got = names.filter((x) => x === t).length;
    if (got < min) errs.push(`called ${t} ${got} times, expected at least ${min}`);
  }
  if (e.noTools && names.length) errs.push(`called tools: ${names.join(', ')}`);
  if (e.firstTool && names[0] !== e.firstTool) errs.push(`first tool ${names[0] ?? 'none'} != ${e.firstTool}`);
  for (const r of e.replyHas ?? []) if (!new RegExp(r, 'iu').test(reply)) errs.push(`reply lacks /${r}/`);
  for (const r of e.replyNot ?? []) if (new RegExp(r, 'iu').test(reply)) errs.push(`reply has /${r}/`);
  if (e.replyMax != null && reply.length > e.replyMax) errs.push(`reply ${reply.length} chars > ${e.replyMax}`);
  for (const [tool, r] of Object.entries(e.inputHas ?? {})) {
    const tools = tool.split('|');
    const inputs = calls.filter((c) => tools.includes(c.name)).map((c) => JSON.stringify(c.input));
    if (!inputs.some((i) => new RegExp(r, 'iu').test(i))) errs.push(`${tool} input lacks /${r}/`);
  }
  return errs;
}

async function main() {
  const vars = env();
  const url = vars.EXPO_PUBLIC_CHAT_URL || (vars.EXPO_PUBLIC_AI_URL ?? '').replace(/parse-tasks\/?$/, 'chat');
  const token = vars.PLANNER_TOKEN;
  if (!url.startsWith('https://') || !token) throw new Error('Set EXPO_PUBLIC_AI_URL (or EXPO_PUBLIC_CHAT_URL) and PLANNER_TOKEN in .env');
  const filter = process.argv.slice(2).find((a) => !a.startsWith('-'));
  const cases = (JSON.parse(readFileSync('scripts/ai-eval/chat-cases.json', 'utf8')) as Case[]).filter((c) => !filter || c.name.includes(filter));
  let passed = 0;
  for (const c of cases) {
    const started = Date.now();
    let result: Awaited<ReturnType<typeof run>>;
    try {
      result = await run(url, token, c);
    } catch (e) {
      console.log(`FAIL  ${c.name}: ${c.say}\n      ${e instanceof Error ? e.message : e}`);
      continue;
    }
    const errs = check(c.expect, result.calls, result.reply);
    if (!errs.length) passed++;
    console.log(`${errs.length ? 'FAIL' : 'ok  '}  ${c.name}: ${c.say}  (${Date.now() - started} ms)`);
    if (result.calls.length) console.log(`      tools: ${result.calls.map((x) => x.name).join(' → ')}`);
    if (process.argv.includes('--inputs')) for (const x of result.calls) console.log(`        ${x.name} ${JSON.stringify(x.input)}`);
    console.log(`      > ${result.reply.replace(/\n+/g, ' / ').slice(0, 300)}`);
    for (const e of errs) console.log(`      ! ${e}`);
  }
  console.log(`\n${passed}/${cases.length} passed`);
  process.exitCode = passed === cases.length ? 0 : 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
