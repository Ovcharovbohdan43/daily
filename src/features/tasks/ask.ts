import { ActionSheetIOS } from 'react-native';

import { TIME_PRESETS } from '@/features/quick-add/presets';
import { tr } from '@/i18n';
import { atTime, formatDayHeader, formatWhen, MINUTE } from '@/lib/dates';

import { preRemindOptions } from './types';

/** User closed the sheet: stop the flow and stay where they were. */
export const CANCELLED = Symbol('cancelled');

/**
 * «Когда начать напоминать?» for a task with a time. Only lead times still in the future are offered.
 * Resolves the lead time in minutes, null for «только в назначенное время», or CANCELLED.
 */
export function askPreRemind(remindAt: number, taskTitle?: string): Promise<number | null | typeof CANCELLED> {
  const now = Date.now();
  const options = preRemindOptions().filter((o) => o.min != null && remindAt - o.min * MINUTE > now + MINUTE);
  if (options.length === 0) return Promise.resolve(null);
  const t = tr();
  const labels = [t.preRemind.onlyAtTime, ...options.map((o) => o.label), t.common.cancel];
  const message = t.preRemind.askMessage(formatWhen(remindAt));
  return new Promise((resolve) =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: t.preRemind.askTitle,
        message: taskTitle ? `${taskTitle}\n${message}` : message,
        options: labels,
        cancelButtonIndex: labels.length - 1,
      },
      (i) => {
        if (i === labels.length - 1) resolve(CANCELLED);
        else resolve(i === 0 ? null : options[i - 1].min);
      },
    ),
  );
}

/**
 * «Когда напомнить?» for a task without a time: quick presets, a calendar, or no reminder.
 * `pickCustom` opens the app's date sheet and resolves its value (or null when closed).
 */
export function askTime(
  taskTitle: string,
  pickCustom: () => Promise<number | null>,
): Promise<number | null | typeof CANCELLED> {
  const t = tr();
  const presets = TIME_PRESETS.slice(0, 4);
  const labels = [...presets.map((p) => p.label), t.ai.pickDate, t.ai.noReminder, t.common.cancel];
  const custom = presets.length;
  const none = presets.length + 1;
  return new Promise((resolve) =>
    ActionSheetIOS.showActionSheetWithOptions(
      { title: t.ai.askTime, message: taskTitle, options: labels, cancelButtonIndex: labels.length - 1 },
      async (i) => {
        if (i < presets.length) resolve(presets[i].resolve(Date.now()));
        else if (i === custom) {
          const ts = await pickCustom();
          resolve(ts ?? CANCELLED);
        } else if (i === none) resolve(null);
        else resolve(CANCELLED);
      },
    ),
  );
}

/**
 * The date is known but the time was not said («через три дня»): «В какое время?» on that day.
 * Resolves the new timestamp (same day) or CANCELLED. `pickCustom` opens the date sheet at `day`.
 */
export function askTimeOfDay(
  day: number,
  taskTitle: string,
  pickCustom: (initial: number) => Promise<number | null>,
): Promise<number | typeof CANCELLED> {
  const t = tr();
  const now = Date.now();
  const slots = [
    { label: t.ai.slotMorning, at: atTime(day, 9).getTime() },
    { label: t.ai.slotNoon, at: atTime(day, 12).getTime() },
    { label: t.ai.slotAfternoon, at: atTime(day, 15).getTime() },
    { label: t.ai.slotEvening, at: atTime(day, 19).getTime() },
  ].filter((s) => s.at > now + MINUTE);
  const labels = [...slots.map((s) => s.label), t.ai.pickTime, t.common.cancel];
  return new Promise((resolve) =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: t.ai.askTimeOfDay(formatDayHeader(day, now)),
        message: taskTitle,
        options: labels,
        cancelButtonIndex: labels.length - 1,
      },
      async (i) => {
        if (i < slots.length) resolve(slots[i].at);
        else if (i === slots.length) {
          const ts = await pickCustom(atTime(day, 9).getTime());
          resolve(ts ?? CANCELLED);
        } else resolve(CANCELLED);
      },
    ),
  );
}
