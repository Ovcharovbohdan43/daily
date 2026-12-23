import type Anthropic from '@anthropic-ai/sdk';
import { useSyncExternalStore } from 'react';

import { getMeta, setMeta } from '@/db/client';
import { noteCreditsLeft } from '@/features/account/wallet';
import { hasAiConsent } from '@/features/ai/consent';
import { accessToken, getAccount, onAccountChange, signedOutByUser } from '@/features/account/session';
import { listLists } from '@/features/lists/repository';
import { countMemories, purgeDeletedMemories } from '@/features/memory/repository';
import { listAllOpen, listDoneToday } from '@/features/tasks/repository';
import { noteTrouble } from '@/lib/trouble';

import { buildChatContext } from './context';
import { runTool, undoChatAction, type ChatAction } from './tools';

/**
 * Planner chat. The phone owns the conversation and runs the tools on its own database; the
 * `chat` edge function only relays each model turn (see supabase/functions/chat).
 * Assistant turns are stored and sent back exactly as received: thinking blocks must stay
 * byte-identical, so the history here is append-only.
 */
type Message = Anthropic.Beta.BetaMessageParam;
type Block = Anthropic.Beta.BetaContentBlock;

const AI_URL = process.env.EXPO_PUBLIC_AI_URL ?? '';
const CHAT_URL = process.env.EXPO_PUBLIC_CHAT_URL ?? AI_URL.replace(/parse-tasks\/?$/, 'chat');
/** No byte from the server for this long: give up. Streaming resets it on every chunk. */
const IDLE_TIMEOUT_MS = 60_000;
/** Model turns per user message (each tool round is one turn). */
const MAX_ROUNDS = 10;
const STORE_KEY = 'chat_session';
/**
 * After this long without a message the next one starts a fresh chat. Every request resends the
 * whole conversation, so an endless chat would cost more and more; facts worth keeping live in
 * the assistant's memory (remember / recall), not in the chat history.
 */
export const STALE_CHAT_MS = 4 * 60 * 60_000;
/** Longest message a user can type; the server refuses longer ones too (no pasting whole documents). */
export const MAX_INPUT_CHARS = 2000;

export type ChatErrorCode =
  | 'offline'
  | 'failed'
  | 'refused'
  | 'too_long'
  | 'rate_limited'
  | 'daily_limit'
  | 'pro_required'
  | 'monthly_limit'
  | 'message_too_long'
  | 'bad_request'
  | 'signin_required'
  | 'too_many_steps';

export interface ChatState {
  messages: Message[];
  /** Changes the assistant made, by tool_use id. */
  actions: Record<string, ChatAction>;
  status: 'idle' | 'thinking' | 'looking' | 'changing';
  /** Reply text arriving right now (before its turn is complete). */
  streaming: string;
  error: { code: ChatErrorCode; detail?: string } | null;
  /** Requests left today as the server last reported (null until known). */
  remaining: number | null;
  /** 'fresh': the previous chat ended after a long pause, so the user is told why it is gone. */
  notice: 'fresh' | null;
  /**
   * Messages the server-side Daily wrote first (features/agent) once answered: shown in the chat
   * before message `after`, with the changes «Да» made as cards. Display only: never sent to the model.
   */
  notes: ChatNote[];
}

export interface ChatNote {
  id: string;
  /** Shown before messages[after] (= the number of messages when it was answered). */
  after: number;
  text: string;
  /** Keys of `actions` for the cards under it. */
  actionIds: string[];
}

let state: ChatState = { messages: [], actions: {}, status: 'idle', streaming: '', error: null, remaining: null, notice: null, notes: [] };
const listeners = new Set<() => void>();
/** Bumped by «Новый чат»: a reply still in flight for the old chat is dropped. */
let generation = 0;
/** The agenda sent in the last full <context>; an unchanged one is not sent again. */
let lastAgenda: string | null = null;
/** When the user last sent a message (ms); 0 = never. */
let lastAt = 0;
let inflight: AbortController | null = null;
let stopRequested = false;

function set(next: Partial<ChatState>) {
  state = { ...state, ...next };
  if (next.error) noteTrouble();
  listeners.forEach((l) => l());
  if ('messages' in next || 'actions' in next || 'notes' in next) scheduleSave();
}

export function useChat(): ChatState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function chatConfigured(): boolean {
  return CHAT_URL.startsWith('https://');
}

// ---------- persistence: the chat survives an app restart ----------

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let loaded = false;

function scheduleSave() {
  if (!loaded) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const data = state.messages.length || state.notes.length ? JSON.stringify({ v: 1, user: chatUser, messages: state.messages, actions: state.actions, notes: state.notes, lastAgenda, lastAt }) : '';
    setMeta(STORE_KEY, data).catch((e) => console.warn('[chat] save', e));
  }, 600);
}

/** Restores the previous conversation once per app run (called when the tab opens). */
export async function loadChat(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await getMeta(STORE_KEY);
    if (!raw || state.messages.length || state.notes.length) return;
    const data = JSON.parse(raw) as { v?: number; user?: string | null; messages?: Message[]; actions?: Record<string, ChatAction>; notes?: ChatNote[]; lastAgenda?: string | null; lastAt?: number };
    if (data.v !== 1 || !Array.isArray(data.messages)) return;
    // Saved under another account than the one signed in now: not this user's conversation.
    const a = getAccount();
    if (data.user && a.status === 'signedIn' && a.userId !== data.user) return void setMeta(STORE_KEY, '');
    // Signed out (or not known yet) now: remember whose it is, so another account signing in drops it.
    if (data.user && !chatUser) chatUser = data.user;
    // An old conversation is not restored: the tab opens on a clean chat.
    if (isStale(data.lastAt ?? 0)) {
      await purgeDeletedMemories().catch(() => {});
      state = { ...state, notice: 'fresh' };
      listeners.forEach((l) => l());
      return void setMeta(STORE_KEY, '');
    }
    lastAgenda = data.lastAgenda ?? null;
    lastAt = data.lastAt ?? 0;
    state = { ...state, messages: data.messages, actions: data.actions ?? {}, notes: Array.isArray(data.notes) ? data.notes : [] };
    listeners.forEach((l) => l());
  } catch (e) {
    console.warn('[chat] load', e);
  }
}

// ---------- actions ----------

function isStale(at: number, now = Date.now()): boolean {
  return at > 0 && now - at > STALE_CHAT_MS;
}

export function newChat() {
  generation++;
  inflight?.abort();
  inflight = null;
  lastAgenda = null;
  lastAt = 0;
  // Facts forgotten in this chat can no longer be undone: erase them for good.
  purgeDeletedMemories().catch((e) => console.warn('[chat] purge', e));
  set({ messages: [], actions: {}, status: 'idle', streaming: '', error: null, notice: null, notes: [] });
}

/**
 * The conversation belongs to the account that had it (it went to the server under that account):
 * the user signing out, or another account signing in, stops any reply and starts over, also in
 * storage. A sign-out the user did not ask for (the session ended or could not be read) keeps it:
 * signing back in to the same account finds the chat where it was. Tasks, lists and memories stay
 * either way: they are this phone's data, not the account's.
 */
const initial = getAccount();
/** The account the chat belongs to: the last one signed in, kept through an unasked sign-out. */
let chatUser: string | null = initial.status === 'signedIn' ? initial.userId : null;

function dropChat() {
  stopRequested = true;
  newChat();
  set({ remaining: null });
  setMeta(STORE_KEY, '').catch((e) => console.warn('[chat] clear', e));
}

onAccountChange(() => {
  const a = getAccount();
  if (a.status === 'loading') return;
  if (a.status === 'signedIn') {
    if (chatUser && a.userId !== chatUser) dropChat();
    chatUser = a.userId;
  } else if (signedOutByUser() && chatUser) {
    dropChat();
    chatUser = null;
  }
});

/** Stops the reply being written. Tools already running finish, so the history stays valid. */
export function stopChat() {
  stopRequested = true;
  inflight?.abort();
}

/**
 * A message Daily wrote first joins the conversation where it is now (when the chat first shows it);
 * after «Да» the cards of what changed go under it (undo works like for the assistant's own changes).
 */
export function addNote(id: string, text: string, actions: ChatAction[] = []) {
  const byId = Object.fromEntries(actions.map((a) => [a.toolUseId, a]));
  const existing = state.notes.find((n) => n.id === id);
  if (existing) {
    // Already in the chat (it arrived there with its buttons): «Да» adds the cards under it.
    if (!actions.length) return;
    const note = { ...existing, actionIds: [...existing.actionIds, ...actions.map((a) => a.toolUseId)] };
    return set({ actions: { ...state.actions, ...byId }, notes: state.notes.map((n) => (n.id === id ? note : n)) });
  }
  // An old chat would be cleared by the next message: start the fresh one with this note.
  if ((state.messages.length || state.notes.length) && isStale(lastAt)) newChat();
  lastAt = Date.now();
  set({
    actions: { ...state.actions, ...byId },
    notes: [...state.notes, { id, after: state.messages.length, text, actionIds: actions.map((a) => a.toolUseId) }],
  });
}

export async function undoAction(toolUseId: string) {
  const a = state.actions[toolUseId];
  if (!a || a.undone) return;
  await undoChatAction(a);
  set({ actions: { ...state.actions, [toolUseId]: { ...a, undone: true } } });
}

/** The words the user typed: the last text block of a user message (the first one is <context>). */
export function userText(m: Message): string | null {
  if (m.role !== 'user') return null;
  if (typeof m.content === 'string') return m.content;
  const texts = (m.content ?? []).filter((b): b is Anthropic.Beta.BetaTextBlockParam => b.type === 'text');
  return texts.length ? texts[texts.length - 1].text : null;
}

/** Tools that only read: while they run the chat says «Смотрю задачи», not «Вношу изменения». */
const READ_ONLY = new Set(['find_tasks', 'recall', 'list_templates', 'read_journal', 'done_report', 'free_time', 'habit_stats', 'open_screen']);

async function contextBlock(typed: string): Promise<string> {
  const [lists, open, memoryCount, done] = await Promise.all([listLists(), listAllOpen(), countMemories().catch(() => null), listDoneToday().catch(() => null)]);
  let timezone = 'local';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  } catch {
    // Intl may be missing; local time is what matters.
  }
  const { text, agenda } = buildChatContext(
    Date.now(),
    lists.map((l) => ({ id: l.id, name: l.name })),
    open,
    timezone,
    lastAgenda,
    memoryCount,
    done ? done.map((t) => t.title) : null,
    typed,
  );
  lastAgenda = agenda;
  return text;
}

export async function sendMessage(text: string) {
  const words = text.trim().slice(0, MAX_INPUT_CHARS);
  if (!words || state.status !== 'idle') return;
  // The chat screen asks first (ensureAiConsent); nothing is sent to the AI without it.
  if (!(await hasAiConsent())) return;
  if (state.messages.length && isStale(lastAt)) {
    newChat();
    set({ notice: 'fresh' });
  }
  lastAt = Date.now();
  set({ status: 'thinking', error: null });
  let context: string;
  try {
    context = await contextBlock(words);
  } catch (e) {
    return set({ status: 'idle', error: { code: 'failed', detail: e instanceof Error ? e.message : String(e) } });
  }
  set({ messages: [...state.messages, { role: 'user', content: [{ type: 'text', text: context }, { type: 'text', text: words }] }] });
  await run();
}

/** After an error or a pause: continue from where it stopped (the last message is the user's). */
export async function retry() {
  if (state.status !== 'idle' || state.messages.at(-1)?.role !== 'user') return;
  if (!(await hasAiConsent())) return;
  set({ error: null });
  await run();
}

async function run() {
  const gen = generation;
  const alive = () => gen === generation;
  stopRequested = false;
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      if (stopRequested) return;
      set({ status: 'thinking', streaming: '' });
      const turn = await callServer(state.messages, (t) => alive() && appendStreaming(t));
      if (!alive()) return;
      flushStreaming();
      const { content, stop_reason } = turn;
      set({ streaming: '', ...(content.length ? { messages: [...state.messages, { role: 'assistant', content }] } : {}) });
      if (stop_reason === 'refusal') return set({ error: { code: 'refused' } });

      const calls = content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
      if (calls.length === 0) {
        if (stop_reason === 'max_tokens') set({ error: { code: 'failed', detail: 'max_tokens' } });
        return;
      }
      // Every tool_use needs its result, all of them in ONE user message — even after «Стоп».
      set({ status: calls.every((c) => READ_ONLY.has(c.name)) ? 'looking' : 'changing' });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      const actions = { ...state.actions };
      for (const call of calls) {
        const out = await runTool(call.name, call.input, call.id);
        results.push({ type: 'tool_result', tool_use_id: call.id, content: out.result, ...(out.isError ? { is_error: true } : {}) });
        if (out.action) actions[call.id] = out.action;
      }
      if (!alive()) return;
      set({ messages: [...state.messages, { role: 'user', content: results }], actions });
    }
    if (alive() && !stopRequested) set({ error: { code: 'too_many_steps' } });
  } catch (e) {
    if (!alive()) return;
    if (stopRequested) return; // the user pressed Stop: not an error
    const err = e instanceof ChatError ? e : new ChatError('failed', e instanceof Error ? e.message : String(e));
    set({ error: { code: err.code, detail: err.detail } });
  } finally {
    if (alive()) set({ status: 'idle', streaming: '' });
    inflight = null;
  }
}

// ---------- streaming text, flushed to the UI at most every 50 ms ----------

let pending = '';
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function appendStreaming(t: string) {
  pending += t;
  if (!flushTimer) flushTimer = setTimeout(flushStreaming, 50);
}

function flushStreaming() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  if (!pending) return;
  const text = pending;
  pending = '';
  set({ streaming: state.streaming + text });
}

// ---------- transport ----------

function noteRemaining(n: number) {
  if (n !== state.remaining) set({ remaining: n });
}

/** The server reports what is left after each turn: today's turns and the AI credits. */
function noteLimits(p: { remaining?: number | null; credits?: number | null }) {
  if (typeof p.remaining === 'number') noteRemaining(p.remaining);
  if (typeof p.credits === 'number') noteCreditsLeft(p.credits);
}

class ChatError extends Error {
  constructor(
    public code: ChatErrorCode,
    public detail = '',
  ) {
    super(detail || code);
  }
}

function errorFor(status: number, code?: string, detail?: string): ChatError {
  if (code === 'daily_limit') return new ChatError('daily_limit');
  if (code === 'pro_required') return new ChatError('pro_required');
  if (code === 'monthly_limit') return new ChatError('monthly_limit');
  if (code === 'message_too_long') return new ChatError('message_too_long');
  // The server or the model refused this conversation as sent: retrying it fails the same way.
  if (code === 'bad_request') return new ChatError('bad_request', `HTTP ${status} bad_request`);
  if (status === 401) return new ChatError('signin_required');
  if (status === 413 || code === 'conversation_too_long') return new ChatError('too_long');
  if (status === 429 || code === 'rate_limited') return new ChatError('rate_limited');
  return new ChatError('failed', `HTTP ${status} ${code ?? ''} ${detail ?? ''}`.trim());
}

interface Turn {
  content: Block[];
  stop_reason: string | null;
  /** Requests left today, when the server says. */
  remaining?: number | null;
}

/** Reads server-sent events: text deltas go to `onText`, the complete turn is returned. */
function parseEvents(chunk: string, onText: (t: string) => void, done: (turn: Turn) => void) {
  for (const raw of chunk.split('\n\n')) {
    if (!raw.trim()) continue;
    let event = 'message';
    let data = '';
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (!data) continue;
    const payload = JSON.parse(data) as { t?: string; content?: Block[]; stop_reason?: string | null; error?: string; remaining?: number | null; credits?: number | null };
    noteLimits(payload);
    if (event === 'text' && payload.t) onText(payload.t);
    else if (event === 'done' && Array.isArray(payload.content)) done({ content: payload.content, stop_reason: payload.stop_reason ?? null });
    else if (event === 'error') throw errorFor(payload.error === 'rate_limited' ? 429 : 502, payload.error);
  }
}

async function callServer(messages: Message[], onText: (t: string) => void): Promise<Turn> {
  const token = await accessToken();
  if (!token) throw new ChatError('signin_required');
  const controller = new AbortController();
  inflight = controller;
  let timer = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS);
  };
  const netError = (e: unknown) => {
    if (e instanceof ChatError) return e;
    const message = e instanceof Error ? e.message : String(e);
    const offline = (controller.signal.aborted && !stopRequested) || /network|internet|offline|connection|timed? ?out|host/i.test(message);
    return new ChatError(offline ? 'offline' : 'failed', message);
  };
  try {
    let res: Response;
    try {
      res = await fetch(CHAT_URL, {
        method: 'POST',
        // x-app-tools: this build can run the second set of tools (older builds cannot).
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream', 'x-app-tools': '2' },
        body: JSON.stringify({ messages }),
        signal: controller.signal,
      });
    } catch (e) {
      throw netError(e);
    }
    if (!res.ok) {
      let data: { error?: string; detail?: string; remaining?: number | null; credits?: number | null } = {};
      try {
        data = await res.json();
      } catch {
        // non-JSON error page
      }
      noteLimits(data);
      throw errorFor(res.status, data.error, data.detail);
    }

    const got: { turn: Turn | null } = { turn: null };
    const take = (t: Turn) => {
      got.turn = t;
    };
    if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) {
      const reader = res.body?.getReader?.();
      if (reader) {
        // Incremental: show the reply as it is written.
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            alive();
            buffer += decoder.decode(value, { stream: true });
            const end = buffer.lastIndexOf('\n\n');
            if (end >= 0) {
              parseEvents(buffer.slice(0, end), onText, take);
              buffer = buffer.slice(end + 2);
            }
          }
        } catch (e) {
          throw netError(e);
        }
        parseEvents(buffer + decoder.decode(), onText, take);
      } else {
        // No stream reader on this runtime: the same events, all at once.
        parseEvents(await res.text(), onText, take);
      }
    } else {
      const data = (await res.json()) as { content?: Block[]; stop_reason?: string | null; remaining?: number | null; credits?: number | null };
      noteLimits(data);
      if (Array.isArray(data.content)) got.turn = { content: data.content, stop_reason: data.stop_reason ?? null };
    }
    if (!got.turn) throw new ChatError('failed', 'incomplete reply');
    return got.turn;
  } finally {
    clearTimeout(timer);
  }
}
