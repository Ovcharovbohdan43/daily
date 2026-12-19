
import { getMeta, setMeta } from '@/db/client';
import { playSound } from '@/features/sounds/sounds';
import { tr } from '@/i18n';
import { addDays, atTime, HOUR } from '@/lib/dates';
import { showActionSheet } from '@/lib/action-sheet';

import { snoozeWithUndo } from './actions';
import { confirmFreeTime } from './ask';
import { orderByHabit, recordHabit, type Habits } from './snooze-habits';

interface Option {
  /** Stable id, remembered by the snooze habits. */
  key: string;
  label: string;
  resolve: (now: number) => number;
}

function options(now: number): Option[] {
  const t = tr().snooze;
  const evening = atTime(now, 19).getTime();
  return [
    { key: 'in1h', label: t.in1h, resolve: (n) => n + HOUR },
    ...(evening > now + 30 * 60_000 ? [{ key: 'tonight', label: t.tonight, resolve: () => evening }] : []),
    { key: 'tomorrow', label: t.tomorrow, resolve: (n) => atTime(addDays(n, 1), 9).getTime() },
    { key: 'in3d', label: t.in3d, resolve: (n) => atTime(addDays(n, 3), 9).getTime() },
    { key: 'inWeek', label: t.inWeek, resolve: (n) => atTime(addDays(n, 7), 9).getTime() },
  ];
}

/** Action sheet with snooze choices (native on iOS, the app's sheet on Android). Resolves true if the task was snoozed. */
const HABITS_KEY = 'snooze_habits';

async function readHabits(): Promise<Habits> {
  try {
    const raw = await getMeta(HABITS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Habits) : {};
  } catch {
    return {};
  }
}

function rememberChoice(habits: Habits, title: string, key: string) {
  setMeta(HABITS_KEY, JSON.stringify(recordHabit(habits, title, key, Date.now()))).catch((e) => console.warn('[snooze] habits', e));
}

/** The user's usual choice for similar tasks comes first (see snooze-habits.ts). */
export async function askSnooze(taskId: string, title: string): Promise<boolean> {
  const now = Date.now();
  const habits = await readHabits();
  const opts = orderByHabit(options(now), habits, title);
  return new Promise((resolve) => {
    const apply = async (i: number) => {
      if (i < 0 || i >= opts.length) return resolve(false);
      const until = opts[i].resolve(Date.now());
      // Another task at that time: ask; «Выбрать другое время» brings the choices back.
      if (!(await confirmFreeTime(until, taskId))) {
        await new Promise((r) => setTimeout(r, 350));
        return resolve(await askSnooze(taskId, title));
      }
      await snoozeWithUndo(taskId, until);
      rememberChoice(habits, title, opts[i].key);
      playSound('snooze');
      resolve(true);
    };
    showActionSheet(
      { title: tr().snooze.title, message: title, options: [...opts.map((o) => o.label), tr().common.cancel], cancelButtonIndex: opts.length },
      (i) => void apply(i),
    );
  });
}
