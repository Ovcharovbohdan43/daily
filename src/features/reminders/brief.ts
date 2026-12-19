import { AppState } from 'react-native';

import { getMeta, setMeta } from '@/db/client';
import { getAccount, onAccountChange } from '@/features/account/session';
import { writeBrief } from '@/features/ai/client';
import { relevantFacts } from '@/features/ai/memory-facts';
import { listMemories } from '@/features/memory/repository';
import { listWithReminders } from '@/features/tasks/repository';
import { getLang } from '@/i18n';
import { HOUR } from '@/lib/dates';

import { readBriefs, writeBriefs } from './briefs-store';
import { planFires, type Briefs } from './plan';
import { syncReminders } from './scheduler';
import { getReminderSettings } from './settings';

/**
 * Pro: the morning digest in Daily's own words («Главное сегодня отчёт в 11, а вечером не забудьте
 * про подарок Лене») instead of a bare list. Written ahead, while the app is open, for the next
 * digest or two (today's if its time has not come, and tomorrow's), then put into the scheduled
 * notification. Each text carries the fingerprint of the tasks it was written from: when the day's
 * tasks change, the digest falls back to the list until a new text is written.
 * At most one round of requests every few hours; anything failing simply leaves the list.
 */
const TRY_EVERY_MS = 3 * HOUR;
/** Only digests firing within this window get a text (today's and tomorrow's). */
const AHEAD_MS = 36 * HOUR;
const LAST_TRY_KEY = 'digest_brief_try';

let running = false;

export async function refreshBriefs(force = false): Promise<void> {
  if (running) return;
  const account = getAccount();
  if (account.status !== 'signedIn' || !account.pro) return;
  running = true;
  try {
    const now = Date.now();
    if (!force && now - Number((await getMeta(LAST_TRY_KEY)) ?? 0) < TRY_EVERY_MS) return;
    const [tasks, settings, stored] = await Promise.all([listWithReminders(), getReminderSettings(), readBriefs()]);
    if (!settings.digestEnabled) return;
    const { digests } = planFires(tasks, now, settings, stored);
    const wanted = digests.filter((d) => d.fireAt - now <= AHEAD_MS);
    // Days already gone are dropped; a text still matching its tasks is kept as it is.
    const next: Briefs = {};
    for (const d of digests) if (stored[String(d.day)]) next[String(d.day)] = stored[String(d.day)];
    const missing = wanted.filter((d) => next[String(d.day)]?.sig !== d.sig);
    if (!missing.length) {
      if (Object.keys(next).length !== Object.keys(stored).length) await writeBriefs(next);
      return;
    }
    await setMeta(LAST_TRY_KEY, String(now));
    const memories = (await listMemories(500).catch(() => [])).map((m) => m.text);
    let changed = false;
    for (const d of missing) {
      const weekday = new Date(d.day).toLocaleDateString(getLang(), { weekday: 'long', day: 'numeric', month: 'long' });
      const text = await writeBrief(d.lines, relevantFacts(d.lines.join(' '), memories), getLang(), weekday);
      if (!text) continue;
      next[String(d.day)] = { sig: d.sig, text };
      changed = true;
    }
    await writeBriefs(next);
    if (changed) await syncReminders();
  } catch (e) {
    console.warn('[brief]', e);
  } finally {
    running = false;
  }
}

let started = false;

/** At boot: now, and whenever the app comes back to the screen. */
export function startBriefs(): void {
  if (started) return;
  started = true;
  void refreshBriefs();
  // The account is often still loading at boot: try again once it is known (Pro or not).
  onAccountChange(() => void refreshBriefs());
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void refreshBriefs();
  });
}
