import { Alert } from 'react-native';

import { TIME_PRESETS } from '@/features/quick-add/presets';
import { tr } from '@/i18n';
import { atTime, formatDayHeader, formatTime, formatWhen, isSameDay, MINUTE } from '@/lib/dates';
import { showActionSheet } from '@/lib/action-sheet';

import { findConflicts, findMoveClashes } from './conflicts';
import type { MoveTarget } from './move-time';
import { listAllOpen } from './repository';
import { preRemindOptions, type Task } from './types';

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
    showActionSheet(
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
    showActionSheet(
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
    showActionSheet(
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

/**
 * Another task is already set at (or within half an hour of) `at`: «Это время занято» with the
 * clashing tasks and their times. Resolves true to go on («Всё равно»), false to go back and pick
 * another time. No clash → true at once.
 * `extra`: tasks not saved yet (other drafts of the same AI batch); `title` names the new task when
 * several are checked in a row; `before` runs only when there is something to ask.
 */
export async function confirmFreeTime(
  at: number,
  excludeId?: string,
  { extra = [], title, before }: { extra?: readonly Task[]; title?: string; before?: () => Promise<unknown> } = {},
): Promise<boolean> {
  const conflicts = findConflicts([...(await listAllOpen()), ...extra], at, { excludeId });
  if (conflicts.length === 0) return true;
  await before?.(); // e.g. let the previous sheet close first
  const t = tr();
  const shown = conflicts.slice(0, 3).map((c) => `• ${formatTime(c.at)} — ${c.task.title}`);
  if (conflicts.length > shown.length) shown.push(t.conflict.more(conflicts.length - shown.length));
  const sameMoment = conflicts.some((c) => c.at === at);
  const day = isSameDay(at, Date.now()) ? '' : `${formatWhen(at).replace(/, \d\d:\d\d$/, '')}\n`;
  return new Promise((resolve) =>
    Alert.alert(
      sameMoment ? t.conflict.titleSame : t.conflict.titleNear,
      `${title ? `«${title}»\n` : ''}${day}${shown.join('\n')}\n\n${t.conflict.question}`,
      [
        { text: t.conflict.change, style: 'cancel', onPress: () => resolve(false) },
        { text: t.conflict.keep, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}

/**
 * Before a group move of overdue tasks to today / tomorrow: if some of them would land on (or within
 * half an hour of) another task, say which ones and ask. True to go on; «без времени» never clashes.
 */
export async function confirmMove(tasks: readonly Task[], target: MoveTarget): Promise<boolean> {
  if (target === 'notime') return true;
  const clashes = findMoveClashes(tasks, target, await listAllOpen(), Date.now());
  if (clashes.length === 0) return true;
  const t = tr();
  const lines = clashes
    .slice(0, 4)
    .map((c) => `• ${formatTime(c.at)} ${c.task.title} / ${c.with.map((w) => w.task.title).join(', ')}`);
  if (clashes.length > lines.length) lines.push(t.conflict.more(clashes.length - lines.length));
  return new Promise((resolve) =>
    Alert.alert(
      t.conflict.moveTitle,
      `${lines.join('\n')}\n\n${t.conflict.moveQuestion}`,
      [
        { text: t.common.cancel, style: 'cancel', onPress: () => resolve(false) },
        { text: t.conflict.moveAnyway, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}
