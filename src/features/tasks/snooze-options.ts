
import { tr } from '@/i18n';
import { addDays, atTime, HOUR } from '@/lib/dates';
import { showActionSheet } from '@/lib/action-sheet';

import { snoozeWithUndo } from './actions';
import { confirmFreeTime } from './ask';

interface Option {
  label: string;
  resolve: (now: number) => number;
}

function options(now: number): Option[] {
  const t = tr().snooze;
  const evening = atTime(now, 19).getTime();
  return [
    { label: t.in1h, resolve: (n) => n + HOUR },
    ...(evening > now + 30 * 60_000 ? [{ label: t.tonight, resolve: () => evening }] : []),
    { label: t.tomorrow, resolve: (n) => atTime(addDays(n, 1), 9).getTime() },
    { label: t.in3d, resolve: (n) => atTime(addDays(n, 3), 9).getTime() },
    { label: t.inWeek, resolve: (n) => atTime(addDays(n, 7), 9).getTime() },
  ];
}

/** Action sheet with snooze choices (native on iOS, the app's sheet on Android). Resolves true if the task was snoozed. */
export function askSnooze(taskId: string, title: string): Promise<boolean> {
  const now = Date.now();
  const opts = options(now);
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
      resolve(true);
    };
    showActionSheet(
      { title: tr().snooze.title, message: title, options: [...opts.map((o) => o.label), tr().common.cancel], cancelButtonIndex: opts.length },
      (i) => void apply(i),
    );
  });
}
