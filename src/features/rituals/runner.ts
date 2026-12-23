import { router } from 'expo-router';

import { getMeta, setMeta } from '@/db/client';
import { isComeback } from '@/features/comeback/comeback';
import { countCompletions } from '@/features/stats/repository';
import { countUnfinished } from '@/features/tasks/repository';
import { addDays } from '@/lib/dates';

import { dayKey, dueRitual, reportWeek, type Ritual } from './schedule';
import { getRitualSettings } from './settings';

const ROUTE: Record<Ritual, '/morning' | '/evening' | '/week'> = { morning: '/morning', evening: '/evening', week: '/week' };

let busy = false;

/**
 * Opens the ritual screen that is due now (at most one per call) and marks it as shown,
 * so closing it never brings it back the same day / week. Call only while the tabs are on screen.
 */
export async function checkRituals(now = Date.now()): Promise<Ritual | null> {
  // After a break Today shows one thing; a screen listing everything would undo that.
  if (busy || isComeback()) return null;
  busy = true;
  try {
    const week = reportWeek(now);
    const [settings, shownMorning, shownEvening, shownWeek, unfinished, weekDone] = await Promise.all([
      getRitualSettings(),
      getMeta('ritual_shown_morning'),
      getMeta('ritual_shown_evening'),
      getMeta('ritual_shown_week'),
      countUnfinished(now),
      countCompletions(week.start, addDays(week.start, 7).getTime()),
    ]);
    const due = dueRitual(now, settings, { shownMorning, shownEvening, shownWeek, unfinished, weekDone });
    if (!due) return null;
    await markShown(due, now);
    router.push(ROUTE[due]);
    return due;
  } catch (e) {
    console.warn('[rituals]', e);
    return null;
  } finally {
    busy = false;
  }
}

/** Also used when a screen is opened another way (e.g. the morning summary notification). */
export async function markShown(r: Ritual, now = Date.now()): Promise<void> {
  if (r === 'week') await setMeta('ritual_shown_week', String(reportWeek(now).start));
  else await setMeta(`ritual_shown_${r}`, dayKey(now));
}
