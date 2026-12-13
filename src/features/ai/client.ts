import { File } from 'expo-file-system';

import { accessToken } from '@/features/account/session';
import { listLists, recentTitlesByList } from '@/features/lists/repository';

import { hasAiConsent } from './consent';
import { buildContext, toDrafts, type DraftTask } from './drafts';

/**
 * Talks to the Supabase edge function `parse-tasks` (address from EXPO_PUBLIC_AI_URL).
 * Requests carry the signed-in user's access token, so only real accounts can use the server;
 * nothing secret is built into the app. The AI keys never leave the server.
 */
const URL_ = process.env.EXPO_PUBLIC_AI_URL ?? '';
const TIMEOUT_MS = 60_000;

/**
 * daily_limit: today's abuse cap (Pro) or an old server; free_limit: the free plan's daily parses are
 * used up (offer Pro); monthly_limit: Pro's credits for the month are used up (offer a pack).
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
  | 'failed';

/** The server's limit answers as error codes; null when it was not a limit. */
function limitCode(data: { error?: string; offer?: string }): AiErrorCode | null {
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

/**
 * `defaultList`: the list the user is adding to (picked on the add screen or opened from a list);
 * tasks the AI could not place get it instead of the inbox.
 */
export async function parseWithAi(
  input: { audioUri?: string; text?: string },
  { defaultList }: { defaultList?: string } = {},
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
  form.append('context', JSON.stringify(buildContext(Date.now(), ctxLists)));
  if (input.text) form.append('text', input.text);
  if (input.audioUri) {
    // Expo's fetch (SDK 52+ global) does not accept RN-style { uri } parts; it reads the bytes from an expo-file-system File.
    const file = new File(input.audioUri);
    if (!file.exists) throw new AiError('failed', '', 'recording file is missing');
    form.append('audio', file as unknown as Blob);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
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
