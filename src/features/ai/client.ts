import { File } from 'expo-file-system';

import { accessToken } from '@/features/account/session';
import { listLists, recentTitlesByList } from '@/features/lists/repository';
import { listMemories } from '@/features/memory/repository';
import { getLang } from '@/i18n';
import { noteTrouble } from '@/lib/trouble';

import { hasAiConsent } from './consent';
import { buildContext, toDrafts, type DraftTask } from './drafts';
import { relevantFacts } from './memory-facts';

/**
 * Talks to the Supabase edge function `parse-tasks` (address from EXPO_PUBLIC_AI_URL).
 * Requests carry the signed-in user's access token, so only real accounts can use the server;
 * nothing secret is built into the app. The AI keys never leave the server.
 */
const URL_ = process.env.EXPO_PUBLIC_AI_URL ?? '';
const TIMEOUT_MS = 60_000;
/** A photo is a couple of megabytes to upload, and takes longer to read. */
const PHOTO_TIMEOUT_MS = 120_000;

/**
 * daily_limit: today's abuse cap (Pro) or an old server; free_limit: the free plan's daily parses are
 * used up (offer Pro); monthly_limit: Pro's credits for the month are used up (offer a pack);
 * rescue_pro: the free «День сломался» rebuilds are used up;
 * photo_pro: the free plan's one photo is used, photos need Pro; photo_too_large: over 8000 px or 7 MB.
 */
export type AiErrorCode =
  | 'not_configured'
  | 'consent_required'
  | 'offline'
  | 'unauthorized'
  | 'signin_required'
  | 'daily_limit'
  | 'free_limit'
  | 'monthly_limit'
  | 'photo_pro'
  | 'photo_too_large'
  | 'rescue_pro'
  | 'failed';

/** The server's limit answers as error codes; null when it was not a limit. */
function limitCode(data: { error?: string; offer?: string }): AiErrorCode | null {
  if (data.error === 'pro_required' && data.offer === 'photo') return 'photo_pro';
  if (data.error === 'photo_too_large') return 'photo_too_large';
  if (data.error === 'monthly_limit') return 'monthly_limit';
  if (data.error === 'daily_limit') return data.offer === 'pro' ? 'free_limit' : 'daily_limit';
  return null;
}

export class AiError extends Error {
  constructor(
    public code: AiErrorCode,
    /** What the server managed to recognise before failing, if anything. */
    public transcript = '',
    /** Technical reason, shown under the message to make problems diagnosable. */
    public detail = '',
  ) {
    super(detail || code);
    noteTrouble();
  }
}

/** A voice recording is kept only until it has been sent (the privacy policy promises this). */
function deleteRecording(uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch (e) {
    console.warn('[ai] could not delete the recording', e);
  }
}

export function aiConfigured(): boolean {
  return URL_.startsWith('https://');
}

/** The memory facts this text is about (a handful at most; the rest of the memory stays on the phone). */
async function factsFor(text: string): Promise<string[]> {
  if (!text.trim()) return [];
  const all = await listMemories(500).catch(() => []);
  return relevantFacts(text, all.map((m) => m.text));
}

/**
 * `defaultList`: the list the user is adding to (picked on the add screen or opened from a list);
 * tasks the AI could not place get it instead of the inbox.
 *
 * The assistant's memory helps the parser («забрать Мишу» knows when school ends). Only the facts
 * the words are about are sent. Typed text: looked up before the request. Speech: the words are
 * known only after recognition, so when the transcript turns out to touch the memory, the text is
 * parsed once more with those facts (the first result stays if that second call fails).
 */
export async function parseWithAi(
  input: { audioUri?: string; text?: string },
  { defaultList }: { defaultList?: string } = {},
): Promise<{ transcript: string; drafts: DraftTask[] }> {
  if (input.text && !input.audioUri) return requestParse(input, defaultList, await factsFor(input.text));
  const first = await requestParse(input, defaultList, []);
  const facts = await factsFor(first.transcript);
  if (!facts.length || !first.drafts.length) return first;
  try {
    const again = await requestParse({ text: first.transcript }, defaultList, facts);
    return again.drafts.length ? { transcript: first.transcript, drafts: again.drafts } : first;
  } catch (e) {
    console.warn('[ai] parse with memory failed, keeping the first result', e);
    return first;
  }
}

/** Tasks found in a photo (base64 JPEG). Needs Pro, except the free plan's one photo. */
export async function parsePhoto(base64: string, { defaultList }: { defaultList?: string } = {}): Promise<DraftTask[]> {
  return (await requestParse({ image: base64 }, defaultList, [])).drafts;
}

async function requestParse(
  input: { audioUri?: string; text?: string; image?: string },
  defaultList: string | undefined,
  memory: string[],
): Promise<{ transcript: string; drafts: DraftTask[] }> {
  if (!aiConfigured()) throw new AiError('not_configured');
  // The screens ask first (ensureAiConsent); this only makes sure nothing leaves without it.
  if (!(await hasAiConsent())) throw new AiError('consent_required');
  const token = await accessToken();
  if (!token) throw new AiError('signin_required');
  const [lists, examples] = await Promise.all([listLists(), recentTitlesByList(5).catch(() => new Map<string, string[]>())]);
  const form = new FormData();
  // Icons and recent titles show the AI how this person sorts tasks, so it can file new ones itself.
  const ctxLists = lists.map((l) => ({ id: l.id, name: l.name, icon: l.icon, examples: examples.get(l.id) ?? [] }));
  form.append('context', JSON.stringify({ ...buildContext(Date.now(), ctxLists), lang: getLang(), ...(memory.length ? { memory } : {}) }));
  if (input.text) form.append('text', input.text);
  if (input.image) form.append('image', input.image);
  if (input.audioUri) {
    // Expo's fetch (SDK 52+ global) does not accept RN-style { uri } parts; it reads the bytes from an expo-file-system File.
    const file = new File(input.audioUri);
    if (!file.exists) throw new AiError('failed', '', 'recording file is missing');
    form.append('audio', file as unknown as Blob);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.image ? PHOTO_TIMEOUT_MS : TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form, signal: controller.signal });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // Only real connectivity problems count as «offline»; anything else is a bug worth seeing.
    const offline = controller.signal.aborted || /network|internet|offline|connection|timed? ?out|host/i.test(message);
    console.warn('[ai] request failed', message);
    throw new AiError(offline ? 'offline' : 'failed', '', message);
  } finally {
    clearTimeout(timer);
    if (input.audioUri) deleteRecording(input.audioUri);
  }

  let data: { transcript?: string; tasks?: unknown; error?: string; offer?: string } = {};
  try {
    data = await res.json();
  } catch {
    // non-JSON error page
  }
  const transcript = typeof data.transcript === 'string' ? data.transcript : (input.text ?? '');
  if (res.status === 401) throw new AiError('signin_required');
  const limit = limitCode(data);
  if (limit) throw new AiError(limit, transcript);
  if (!res.ok) throw new AiError('failed', transcript, `HTTP ${res.status} ${data.error ?? ''}`.trim());
  const drafts = toDrafts(data.tasks, lists.map((l) => l.id));
  const fallback = defaultList && defaultList !== 'inbox' && lists.some((l) => l.id === defaultList) ? defaultList : null;
  return { transcript, drafts: fallback ? drafts.map((d) => (d.list === 'inbox' ? { ...d, list: fallback } : d)) : drafts };
}

/**
 * Speech to text only (voice input in the assistant chat): the same `parse-tasks` function with
 * mode=transcribe, so no task extraction runs. Returns the recognised text, possibly empty.
 */
export async function transcribeAudio(audioUri: string): Promise<string> {
  if (!aiConfigured()) throw new AiError('not_configured');
  if (!(await hasAiConsent())) throw new AiError('consent_required');
  const token = await accessToken();
  if (!token) throw new AiError('signin_required');
  const lists = await listLists().catch(() => []);
  const form = new FormData();
  // The list names help recognition of the user's own words.
  form.append('context', JSON.stringify(buildContext(Date.now(), lists.map((l) => ({ id: l.id, name: l.name })))));
  form.append('mode', 'transcribe');
  const file = new File(audioUri);
  if (!file.exists) throw new AiError('failed', '', 'recording file is missing');
  form.append('audio', file as unknown as Blob);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form, signal: controller.signal });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const offline = controller.signal.aborted || /network|internet|offline|connection|timed? ?out|host/i.test(message);
    throw new AiError(offline ? 'offline' : 'failed', '', message);
  } finally {
    clearTimeout(timer);
    deleteRecording(audioUri);
  }
  let data: { transcript?: string; error?: string; offer?: string } = {};
  try {
    data = await res.json();
  } catch {
    // non-JSON error page
  }
  if (res.status === 401) throw new AiError('signin_required');
  const limit = limitCode(data);
  if (limit) throw new AiError(limit);
  if (!res.ok) throw new AiError('failed', '', `HTTP ${res.status} ${data.error ?? ''}`.trim());
  return typeof data.transcript === 'string' ? data.transcript.trim() : '';
}

/**
 * Daily's morning text for one day (Pro): the same `parse-tasks` function with mode=brief.
 * `lines` are the day's tasks («09:00 Title»), `facts` the memory facts they touch. Returns the
 * text, or null when the server declines (no Pro, limits) or anything fails: the plain list is used then.
 */
export async function writeBrief(lines: string[], facts: string[], lang: string, weekday: string): Promise<string | null> {
  if (!aiConfigured() || !lines.length) return null;
  if (!(await hasAiConsent())) return null;
  const token = await accessToken();
  if (!token) return null;
  const form = new FormData();
  form.append('context', JSON.stringify({ ...buildContext(Date.now(), []), lang, day: weekday, ...(facts.length ? { memory: facts } : {}) }));
  form.append('mode', 'brief');
  form.append('text', lines.join('\n'));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form, signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { brief?: unknown };
    return typeof data.brief === 'string' && data.brief.trim() ? data.brief.trim().slice(0, 300) : null;
  } catch (e) {
    console.warn('[ai] brief failed', e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
