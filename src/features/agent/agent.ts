import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { getMeta, setMeta } from '@/db/client';
import { getAccount, onAccountChange } from '@/features/account/session';
import { addNote } from '@/features/chat/session';
import type { ChatAction } from '@/features/chat/tools';
import { addChecklistItems } from '@/features/tasks/checklist';
import { createTask, getTask, rescheduleTask, snapshotTask } from '@/features/tasks/repository';
import { getLang, tr } from '@/i18n';
import { supabase } from '@/lib/supabase';
import { formatWhen } from '@/lib/dates';
import { showToast } from '@/lib/toast';

/**
 * «Дейли пишет первым»: the server-side Daily (supabase/functions/daily-agent) looks at the synced
 * tasks a few times a day and, when there is a reason, writes a short message with an optional
 * proposal, sent as a push. This module:
 *   - turns it on/off for the account (with consent) and registers this phone's push token;
 *   - keeps the inbox: messages waiting for an answer, shown in the chat;
 *   - applies a proposal on the phone after «Да», with undo. The server never changes tasks itself.
 */

export type AgentAction =
  | { type: 'reschedule'; task_id: string; remind_at: string }
  | { type: 'add_task'; title: string; remind_at: string | null }
  | { type: 'add_checklist'; task_id: string; items: string[] };

export interface AgentMessage {
  id: string;
  created_at: string;
  kind: string;
  text: string;
  actions: AgentAction[];
  accept_label: string | null;
  status: 'new' | 'seen' | 'accepted' | 'dismissed';
}

interface State {
  enabled: boolean | null;
  inbox: AgentMessage[];
}

let state: State = { enabled: null, inbox: [] };
const listeners = new Set<() => void>();
function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function useAgent(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

const TOKEN_KEY = 'agent_push_token';
const EAS_PROJECT_ID = '06eac590-a7a7-4146-9cb6-efa920be6a61';

const signedIn = () => getAccount().status === 'signedIn';

function timeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Registers (or refreshes) this phone's push token, time zone and language. Needs notification permission. */
async function register(): Promise<boolean> {
  const perm = await Notifications.getPermissionsAsync();
  const granted = perm.granted || (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return false;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: EAS_PROJECT_ID });
  const { error } = await supabase.rpc('agent_register', { p_token: token, p_time_zone: timeZone(), p_lang: getLang() });
  if (error) throw new Error(error.message);
  await setMeta(TOKEN_KEY, token);
  return true;
}

/** Whether it is on for the signed-in account (null while unknown / signed out). */
export async function loadAgent(): Promise<void> {
  if (!signedIn()) return set({ enabled: null, inbox: [] });
  const { data, error } = await supabase.rpc('agent_get');
  if (error) return;
  set({ enabled: !!data });
  if (data) {
    register().catch((e) => console.warn('[agent] register', e));
    await refreshInbox();
  }
}

export async function setAgentEnabled(on: boolean): Promise<'ok' | 'no_permission' | 'failed'> {
  try {
    if (on && !(await register())) return 'no_permission';
    const { error } = await supabase.rpc('agent_set', { p_enabled: on });
    if (error) throw new Error(error.message);
    if (!on) {
      const token = await getMeta(TOKEN_KEY);
      if (token) await supabase.rpc('agent_unregister', { p_token: token });
      set({ inbox: [] });
    }
    set({ enabled: on });
    return 'ok';
  } catch (e) {
    console.warn('[agent] set', e);
    return 'failed';
  }
}

export async function refreshInbox(): Promise<void> {
  if (!signedIn() || !state.enabled) return;
  const { data, error } = await supabase.rpc('agent_inbox');
  if (error) return console.warn('[agent] inbox', error.message);
  const answered = await loadAnswered();
  const inbox: AgentMessage[] = [];
  for (const m of (data ?? []) as AgentMessage[]) {
    // Answered on this phone but the server did not hear it yet: send it again, keep the buttons gone.
    if (answered[m.id]) void sendAnswer(m.id, answered[m.id]);
    else if (!tapped.has(m.id)) inbox.push({ ...m, actions: Array.isArray(m.actions) ? m.actions : [] });
  }
  set({ inbox });
}

type Answer = 'accepted' | 'dismissed';
const ANSWERED_KEY = 'agent_answered';
/** Answers given on this phone, kept until the server has them: a refresh never brings the buttons back. */
let answeredCache: Record<string, Answer> | null = null;
/** Tapped this session, set before any await: a refresh that lands mid-tap does not bring them back. */
const tapped = new Set<string>();

async function loadAnswered(): Promise<Record<string, Answer>> {
  if (answeredCache) return answeredCache;
  try {
    answeredCache = JSON.parse((await getMeta(ANSWERED_KEY)) || '{}') as Record<string, Answer>;
  } catch {
    answeredCache = {};
  }
  return answeredCache;
}

async function saveAnswered(change: (a: Record<string, Answer>) => void) {
  const a = { ...(await loadAnswered()) };
  change(a);
  answeredCache = a;
  await setMeta(ANSWERED_KEY, JSON.stringify(a)).catch((e) => console.warn('[agent] save answered', e));
}

async function sendAnswer(id: string, status: Answer) {
  const { error } = await supabase.rpc('agent_answer', { p_id: id, p_status: status });
  if (error) return console.warn('[agent] answer', error.message);
  await saveAnswered((a) => delete a[id]);
}

async function answer(id: string, status: 'seen' | Answer) {
  if (status === 'seen') {
    const { error } = await supabase.rpc('agent_answer', { p_id: id, p_status: status });
    if (error) console.warn('[agent] answer', error.message);
    return;
  }
  // One answer per message: the buttons go at once, before the server hears it.
  tapped.add(id);
  set({ inbox: state.inbox.filter((m) => m.id !== id) });
  await saveAnswered((a) => {
    a[id] = status;
  });
  await sendAnswer(id, status);
}

/** The chat showed them: «new» becomes «seen» (no more badge). */
export function markSeen(): void {
  for (const m of state.inbox) if (m.status === 'new') void answer(m.id, 'seen');
  if (state.inbox.some((m) => m.status === 'new')) set({ inbox: state.inbox.map((m) => ({ ...m, status: 'seen' as const })) });
}

export function dismissMessage(id: string): void {
  void answer(id, 'dismissed');
}

/** «Обсудить»: the buttons go, the conversation continues from the message. */
export function discussMessage(m: AgentMessage): void {
  void answer(m.id, 'accepted');
}

/** «2026-12-19T15:00» (the phone's local time, as the server wrote it) → ms. */
export function parseLocal(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/** «Да»: applies the proposal on this phone; the message and the changes join the chat as cards (with undo). */
export async function acceptMessage(m: AgentMessage): Promise<boolean> {
  // The other answers go as soon as «Да» is tapped, not after the changes are made.
  if (!state.inbox.some((x) => x.id === m.id)) return false;
  tapped.add(m.id);
  set({ inbox: state.inbox.filter((x) => x.id !== m.id) });
  const cards: ChatAction[] = [];
  const when = (ts: number | null) => (ts == null ? tr().chat.noTime : formatWhen(ts));
  for (const [i, a] of m.actions.entries()) {
    const toolUseId = `agent_${m.id}_${i}`;
    try {
      if (a.type === 'reschedule') {
        const task = await getTask(a.task_id);
        const at = parseLocal(a.remind_at);
        if (!task || at == null) continue;
        const snap = await snapshotTask(task.id);
        await rescheduleTask(task, at);
        if (snap) cards.push({ toolUseId, kind: 'updated', taskId: task.id, title: task.title, detail: when(at), undo: { type: 'snapshot', snap } });
      } else if (a.type === 'add_task') {
        const at = a.remind_at ? parseLocal(a.remind_at) : null;
        const task = await createTask({ title: a.title, remindAt: at });
        cards.push({ toolUseId, kind: 'created', taskId: task.id, title: task.title, detail: when(task.remindAt), undo: { type: 'delete', id: task.id } });
      } else if (a.type === 'add_checklist') {
        const task = await getTask(a.task_id);
        if (!task) continue;
        const ids = await addChecklistItems(task.id, a.items);
        cards.push({ toolUseId, kind: 'checklistAdded', taskId: task.id, title: task.title, detail: tr().chat.checklistCount(ids.length), undo: { type: 'checklist_delete', ids } });
      }
    } catch (e) {
      console.warn('[agent] apply', a.type, e);
    }
  }
  if (m.actions.length && !cards.length) {
    // Nothing could be applied: the buttons come back, the user can still talk it over or say no.
    tapped.delete(m.id);
    set({ inbox: [m, ...state.inbox.filter((x) => x.id !== m.id)] });
    showToast(tr().agent.notApplied);
    return false;
  }
  void answer(m.id, 'accepted');
  addNote(m.id, m.text, cards);
  return true;
}

let started = false;

/** At boot: load the state, follow sign-in changes, refresh when the app comes back or a push arrives. */
export function startAgent(): void {
  if (started) return;
  started = true;
  void loadAgent();
  onAccountChange(() => {
    if (getAccount().status !== 'loading') void loadAgent();
  });
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void refreshInbox();
  });
  Notifications.addNotificationReceivedListener((n) => {
    if ((n.request.content.data as { kind?: string } | undefined)?.kind === 'agent') void refreshInbox();
  });
}
