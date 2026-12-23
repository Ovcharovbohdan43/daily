import { requireOptionalNativeModule } from 'expo';
import { AppState, Platform } from 'react-native';

import { getAccent, onAccentChange } from '@/features/appearance/accent';
import { GRACE_MS, lateness } from '@/features/tasks/lateness';
import { completeTask, getTask, listDoneToday, listToday } from '@/features/tasks/repository';
import type { Task } from '@/features/tasks/types';
import { onLangChange, tr } from '@/i18n';
import { atMovedTime } from '@/features/tasks/moved';
import { addDays, endOfDay, formatFullDate, formatTime, isSameDay, startOfDay } from '@/lib/dates';
import { on } from '@/lib/events';
import type { TodayProps, TodayTask } from '@/widgets/today';

/**
 * Feeds the Home Screen / Lock Screen widgets (src/widgets/today.tsx) and brings back what was
 * ticked on them. iOS only; everywhere else every call is a no-op.
 *
 * Flow: reconcile (complete the tasks ticked in the widget, if they are still the same occurrence)
 * then publish a fresh timeline: now, every later task time today and the end of its grace (so a task
 * turns orange when it is due and back to grey hours later), and midnight (the next day's list).
 */

type Widgets = typeof import('@/widgets/today');
let mod: Widgets | null | undefined;

function widgets(): Widgets | null {
  if (mod !== undefined) return mod;
  mod = null;
  if (Platform.OS !== 'ios') return mod;
  // Expo Go and builds made before the widgets were added have no native part: requiring the
  // module there throws during its import, which Metro reports as a red error even when caught.
  if (!requireOptionalNativeModule('ExpoWidgets')) return mod;
  try {
    // Loaded lazily: it registers the native widget objects, which exist only in an iOS build.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy, iOS only
    mod = require('@/widgets/today') as Widgets;
  } catch (e) {
    console.warn('[widgets] unavailable', e);
  }
  return mod;
}

const DEFAULT_ACCENT = '#E0466B';
const MAX_TASKS = 12;

export const taskKey = (t: Pick<Task, 'id' | 'remindAt'>) => `${t.id}@${t.remindAt ?? 'n'}`;

function props(tasks: Task[], doneToday: number, at: number): TodayProps {
  const t = tr();
  const dayStart = startOfDay(at).getTime();
  const items: TodayTask[] = tasks.slice(0, MAX_TASKS).map((task) => ({
    key: taskKey(task),
    title: task.title,
    time:
      task.remindAt == null ? '' : task.remindAt < dayStart ? `${t.dates.weekdaysShort[new Date(task.remindAt).getDay()]} ${formatTime(task.remindAt)}` : formatTime(task.remindAt),
    // +1: the entry made for the very minute the task is due already shows it as late.
    late: lateness(task.remindAt, at + 1) === 'late',
    overdue: lateness(task.remindAt, at + 1) === 'overdue',
  }));
  return {
    heading: t.tabs.today,
    date: formatFullDate(at),
    emptyText: t.widget.empty,
    allDoneText: tasks.length === 0 && doneToday > 0 ? t.widget.allDone : '',
    countText: t.widget.count(tasks.length),
    moreText: t.widget.more(tasks.length),
    addLabel: t.widget.add,
    dictateLabel: t.widget.dictate,
    accent: getAccent() ?? DEFAULT_ACCENT,
    tasks: items,
    doneKeys: [],
  };
}

/** Keys ticked in the widget, from every entry of its timeline. */
async function tickedKeys(w: Widgets): Promise<string[]> {
  const timeline = await w.TodayWidget.getTimeline().catch(() => []);
  const keys = new Set<string>();
  for (const e of timeline) for (const k of (e.props as TodayProps).doneKeys ?? []) keys.add(k);
  return [...keys];
}

/**
 * Completes what was ticked in the widget. Only the occurrence the widget showed: a task already
 * done in the app, deleted, or moved on to its next repeat since then is left alone.
 */
async function reconcile(keys: string[], handled: Set<string>): Promise<void> {
  for (const key of keys) {
    if (handled.has(key)) continue;
    handled.add(key);
    const at = key.lastIndexOf('@');
    if (at <= 0) continue;
    const id = key.slice(0, at);
    const saved = await getTask(id);
    // The widget shows a moved occurrence at its moved time.
    const task = saved && atMovedTime(saved, Date.now());
    if (!task || task.doneAt != null || taskKey(task) !== key) continue;
    await completeTask(id, task.remindAt ?? undefined);
  }
}

let running: Promise<void> | null = null;
let rerun = false;

/** Reconcile + publish. Coalesced like the reminder sync. Never throws. */
export function refreshWidgets(): Promise<void> {
  const w = widgets();
  if (!w) return Promise.resolve();
  if (running) {
    rerun = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        rerun = false;
        await publish(w);
      } while (rerun);
    } catch (e) {
      console.warn('[widgets] refresh failed', e);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function publish(w: Widgets): Promise<void> {
  // Ticks can land while we work; read again right before overwriting the timeline, so a tap is
  // never lost between reading and publishing.
  const handled = new Set<string>();
  for (let i = 0; i < 3; i++) {
    const keys = await tickedKeys(w);
    if (keys.every((k) => handled.has(k))) break;
    await reconcile(keys, handled);
  }

  const now = Date.now();
  const midnight = addDays(startOfDay(now), 1).getTime();
  const [today, doneToday, tomorrow] = await Promise.all([
    listToday(endOfDay(now).getTime()),
    listDoneToday(now),
    listToday(endOfDay(midnight).getTime()),
  ]);
  const later = [...new Set(today.flatMap((t) => (t.remindAt == null ? [] : [t.remindAt, t.remindAt + GRACE_MS])).filter((x) => x > now && isSameDay(x, now)))]
    .sort((a, b) => a - b)
    .slice(0, 40);
  const entries = [
    { date: new Date(now), props: props(today, doneToday.length, now) },
    ...later.map((at) => ({ date: new Date(at), props: props(today, doneToday.length, at) })),
    { date: new Date(midnight), props: props(tomorrow, 0, midnight) },
  ];
  w.TodayWidget.updateTimeline(entries);
  w.QuickAddWidget.updateSnapshot({ label: tr().widget.dictate, accent: getAccent() ?? DEFAULT_ACCENT });
}

let started = false;

/** At boot (after the database is ready): publish now and whenever tasks, language or colour change. */
export function startWidgets(): void {
  const w = widgets();
  if (!w || started) return;
  started = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void refreshWidgets();
    }, 800);
  };
  on('tasks:changed', soon);
  onLangChange(soon);
  onAccentChange(soon);
  AppState.addEventListener('change', (s) => s === 'active' && void refreshWidgets());
  // A tick while the app is running: complete it right away.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy, iOS only
    const { addUserInteractionListener } = require('expo-widgets') as typeof import('expo-widgets');
    addUserInteractionListener(() => void refreshWidgets());
  } catch (e) {
    console.warn('[widgets] interaction listener', e);
  }
  void refreshWidgets();
}
