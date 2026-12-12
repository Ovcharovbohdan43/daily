/// <reference types="node" />
/**
 * Runs the dictation cases against the deployed edge function and checks the result.
 *   npm run eval:ai             through the deployed function (EXPO_PUBLIC_AI_URL and PLANNER_TOKEN from .env)
 *   npm run eval:ai -- --local  straight to Claude with the same prompt and schema (ANTHROPIC_API_KEY in env)
 * EVAL_MODEL=claude-haiku-5-5 runs the cases on another model (the deployed function allows it for eval only).
 * Every case is one real (billed) request.
 * Time is frozen to Wed 2026-12-09 14:20 so expectations are stable.
 */
import { readFileSync } from 'node:fs';

import Anthropic from '@anthropic-ai/sdk';

import { listsBlock, SYSTEM_PROMPT } from '../../supabase/functions/parse-tasks/prompt';
import { TASKS_SCHEMA } from '../../supabase/functions/parse-tasks/schema';

import { buildContext, toDrafts, type DraftTask } from '@/features/ai/drafts';

interface Expect {
  title?: string;
  at?: string;
  repeat?: string;
  list?: string;
  important?: boolean;
  pre?: number;
  checklistMin?: number;
  notesHas?: string;
  timeSaid?: boolean;
}
interface Case {
  text: string;
  count?: number;
  expect?: Expect[];
}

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
  { id: 'inbox', name: 'Входящие', icon: 'tray.fill' },
  { id: 'work', name: 'Работа', icon: 'briefcase.fill', examples: ['Отправить отчёт Олегу', 'Созвон с подрядчиком'] },
  { id: 'personal', name: 'Личное', icon: 'house.fill', examples: ['Купить корм коту', 'Записаться к стоматологу'] },
  { id: 'sport', name: 'Спорт', icon: 'heart.fill', examples: ['Бассейн'] },
];

function check(d: DraftTask | undefined, e: Expect): string[] {
  if (!d) return ['task missing'];
  const errs: string[] = [];
  const at = d.remindAt == null ? null : new Date(d.remindAt);
  const iso = at ? `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}T${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : null;
  if (e.title && !d.title.toLowerCase().includes(e.title.toLowerCase())) errs.push(`title "${d.title}" lacks "${e.title}"`);
  if (e.at && iso !== e.at) errs.push(`time ${iso} != ${e.at}`);
  if (e.repeat && d.repeatRule !== e.repeat) errs.push(`repeat ${d.repeatRule} != ${e.repeat}`);
  if (e.list && d.list !== e.list) errs.push(`list ${d.list} != ${e.list}`);
  if (e.important != null && d.important !== e.important) errs.push(`important ${d.important}`);
  if (e.pre != null && d.preRemindMin !== e.pre) errs.push(`pre ${d.preRemindMin} != ${e.pre}`);
  if (e.checklistMin != null && d.checklist.length < e.checklistMin) errs.push(`checklist ${d.checklist.length} < ${e.checklistMin}`);
  if (e.notesHas && !(d.notes + d.title).replace(/\D/g, '').includes(e.notesHas)) errs.push(`notes "${d.notes}" lack ${e.notesHas}`);
  if (e.timeSaid != null && d.timeOfDayKnown !== e.timeSaid) errs.push(`timeSaid ${d.timeOfDayKnown} != ${e.timeSaid}`);
  return errs;
}

/** Same request the edge function makes, for tuning the prompt without deploying. */
async function localTasks(client: Anthropic, text: string): Promise<unknown> {
  const ctx = buildContext(NOW, LISTS);
  const response = await client.beta.messages.create({
    model: process.env.CLAUDE_MODEL ?? 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: (process.env.CLAUDE_EFFORT ?? 'low') as 'low' | 'medium' | 'high', format: { type: 'json_schema', schema: TASKS_SCHEMA } },
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content:
          `Current local date and time: ${ctx.now} (${ctx.weekday}), timezone ${ctx.timezone}.\n` +
          `Lists:\n${listsBlock(ctx.lists)}\n\n` +
          `Speech:\n<speech>\n${text}\n</speech>`,
      },
    ],
  });
  if (response.stop_reason === 'refusal') throw new Error('refusal');
  const block = response.content.find((b) => b.type === 'text');
  return block && block.type === 'text' ? JSON.parse(block.text).tasks : [];
}

async function remoteTasks(url: string, token: string, text: string): Promise<unknown> {
  const form = new FormData();
  form.append('context', JSON.stringify(buildContext(NOW, LISTS)));
  form.append('text', text);
  const res = await fetch(url, { method: 'POST', headers: { 'x-planner-token': token, ...(process.env.EVAL_MODEL ? { 'x-eval-model': process.env.EVAL_MODEL } : {}) }, body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(data)}`);
  return data.tasks;
}

async function main() {
  const local = process.argv.includes('--local');
  const { EXPO_PUBLIC_AI_URL: url, PLANNER_TOKEN: token } = env();
  if (!local && (!url || !token)) throw new Error('Set EXPO_PUBLIC_AI_URL and PLANNER_TOKEN in .env');
  const client = local ? new Anthropic() : null;
  const cases: Case[] = JSON.parse(readFileSync('scripts/ai-eval/cases.json', 'utf8'));
  let passed = 0;
  for (const c of cases) {
    const started = Date.now();
    let raw: unknown;
    try {
      raw = client ? await localTasks(client, c.text) : await remoteTasks(url, token, c.text);
    } catch (e) {
      console.log(`FAIL  ${c.text}\n      ${e instanceof Error ? e.message : e}`);
      continue;
    }
    const ms = Date.now() - started;
    const drafts = toDrafts(raw, LISTS.map((l) => l.id), NOW);
    const errs: string[] = [];
    if (c.count != null && drafts.length !== c.count) errs.push(`count ${drafts.length} != ${c.count}`);
    (c.expect ?? []).forEach((e, i) => errs.push(...check(drafts[i], e)));
    if (errs.length === 0) passed++;
    console.log(`${errs.length ? 'FAIL' : 'ok  '}  ${c.text}  (${ms} ms)`);
    for (const d of drafts) console.log(`      - ${d.title} | ${d.remindAt ? new Date(d.remindAt).toString().slice(0, 21) : 'no time'} | ${d.repeatRule} | ${d.list}${d.important ? ' | !' : ''}${d.checklist.length ? ` | [${d.checklist.join(', ')}]` : ''}`);
    for (const e of errs) console.log(`      ! ${e}`);
  }
  console.log(`\n${passed}/${cases.length} passed`);
  process.exitCode = passed === cases.length ? 0 : 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
