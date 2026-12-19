import { stems } from '@/features/ai/duplicates';

/**
 * PURE: snooze habits. Which choice («через час», «вечером», «завтра»…) the user takes for tasks
 * with similar titles, so that choice can come first next time: «Спортзал» always moved to the
 * evening gets «Вечером» at the top. Kept on the phone, no AI. Unit-tested.
 */
export type Habits = Record<string, { counts: Record<string, number>; at: number }>;

/** A choice moves to the top after it was taken this many times for similar tasks. */
export const HABIT_MIN = 2;
/** Habits kept at most (the least recently used are dropped). */
const MAX_KEYS = 200;

/** Similar titles share a key: their word stems, sorted. Empty for titles without real words. */
export function habitKey(title: string): string {
  return stems(title).sort().join(' ');
}

/** The habit's favourite first, if it was taken often enough and is still on offer; otherwise as given. */
export function orderByHabit<T extends { key: string }>(options: T[], habits: Habits, title: string): T[] {
  const h = habits[habitKey(title)];
  if (!h) return options;
  let best: string | null = null;
  for (const [k, n] of Object.entries(h.counts)) {
    if (n >= HABIT_MIN && (best == null || n > h.counts[best])) best = k;
  }
  const i = options.findIndex((o) => o.key === best);
  if (i <= 0) return options;
  return [options[i], ...options.slice(0, i), ...options.slice(i + 1)];
}

/** Habits after the user picked `choice` for `title`. */
export function recordHabit(habits: Habits, title: string, choice: string, now: number): Habits {
  const key = habitKey(title);
  if (!key) return habits;
  const prev = habits[key]?.counts ?? {};
  const next: Habits = { ...habits, [key]: { counts: { ...prev, [choice]: (prev[choice] ?? 0) + 1 }, at: now } };
  const keys = Object.keys(next);
  if (keys.length <= MAX_KEYS) return next;
  keys.sort((a, b) => next[a].at - next[b].at);
  for (const k of keys.slice(0, keys.length - MAX_KEYS)) delete next[k];
  return next;
}
