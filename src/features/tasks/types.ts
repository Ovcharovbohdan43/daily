import { tr } from '@/i18n';
import { en } from '@/i18n/en';
import { ru } from '@/i18n/ru';

import { parseRule, splitRule } from './recurrence';

/** Built-in list names follow the app language until renamed. */
export function listDisplayName(id: string, name: string): string {
  const isDefault = ru.lists.defaults[id] === name || en.lists.defaults[id] === name;
  return isDefault ? (tr().lists.defaults[id] ?? name) : name;
}

export type RepeatRule =
  | 'none'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'lastday'
  | `every_${number}_${'d' | 'w' | 'm'}`
  | `days_${string}`
  | `nth_${number}_${number}`
  /** Any of the above with an end date: «weekly;until=20261220». */
  | `${string};until=${number}`;
/** List id (see features/lists). 'inbox' always exists. */
export type TaskList = string;

export interface Task {
  id: string;
  title: string;
  notes: string;
  list: TaskList;
  remindAt: number | null;
  repeatRule: RepeatRule;
  snoozeAt: number | null;
  /** Extra reminder N minutes before each occurrence. */
  preRemindMin: number | null;
  /** Re-notify every N minutes after a missed reminder, until done/snoozed. */
  nagMin: number | null;
  priority: number;
  doneAt: number | null;
  createdAt: number;
  updatedAt: number;
  // Aggregates (present in list queries)
  checklistTotal: number;
  checklistDone: number;
  attachmentCount: number;
  listName: string | null;
  listColor: string | null;
}

export interface TaskRow {
  id: string;
  title: string;
  notes: string;
  list: string;
  remind_at: number | null;
  repeat_rule: string;
  snooze_at: number | null;
  pre_remind_min: number | null;
  nag_min?: number | null;
  priority: number;
  done_at: number | null;
  created_at: number;
  updated_at: number;
  checklist_total?: number;
  checklist_done?: number;
  attachment_count?: number;
  list_name?: string | null;
  list_color?: string | null;
}

export interface ChecklistItem {
  id: string;
  taskId: string;
  text: string;
  done: boolean;
  position: number;
}

export interface Attachment {
  id: string;
  taskId: string;
  localUri: string;
  remotePath: string | null;
  mime: string | null;
  size: number | null;
  uploadStatus: 'local' | 'queued' | 'uploaded' | 'failed';
  createdAt: number;
  /** Original file name (files); null for older photos. */
  name: string | null;
}

const PRE_KEYS: { min: number | null; key: 'none' | 'm15' | 'h1' | 'd1' | 'd3' | 'w1' | 'mo1' }[] = [
  { min: null, key: 'none' },
  { min: 15, key: 'm15' },
  { min: 60, key: 'h1' },
  { min: 24 * 60, key: 'd1' },
  { min: 3 * 24 * 60, key: 'd3' },
  { min: 7 * 24 * 60, key: 'w1' },
  { min: 30 * 24 * 60, key: 'mo1' },
];

/** Early-reminder choices with localised labels (read at call time). */
export function preRemindOptions(): { min: number | null; label: string }[] {
  const t = tr().preRemind;
  return PRE_KEYS.map((o) => ({ min: o.min, label: t[o.key] }));
}

export function preRemindLabel(min: number): string {
  const found = preRemindOptions().find((o) => o.min === min);
  return (found?.label ?? tr().preRemind.custom(min)).toLowerCase();
}

export const REPEAT_RULES: RepeatRule[] = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'];

/** Localised label for any rule, including custom ones («Каждые 2 недели», «По пн, ср, пт»). */
export function repeatLabel(full: RepeatRule): string {
  const t = tr();
  const { base, until } = splitRule(full);
  const label = baseRepeatLabel(base);
  if (until == null) return label;
  const end = new Date(until);
  return t.repeatCustom.until(label, t.dates.dayMonth(end.getDate(), t.dates.monthsGen[end.getMonth()]));
}

function baseRepeatLabel(rule: RepeatRule): string {
  const t = tr();
  if (rule in t.repeat) return t.repeat[rule as keyof typeof t.repeat];
  const nth = parseRule(rule);
  if (nth.kind === 'nth') return t.repeatCustom.nth(nth.n, nth.weekday);
  const every = /^every_(\d+)_([dwm])$/.exec(rule);
  if (every) return t.repeatCustom.every(+every[1], every[2] as 'd' | 'w' | 'm');
  const days = /^days_([0-6](?:_[0-6])*)$/.exec(rule);
  if (days) {
    // Monday-first order for display.
    const order = [1, 2, 3, 4, 5, 6, 0];
    const set = days[1].split('_').map(Number);
    return t.repeatCustom.onDays(order.filter((d) => set.includes(d)).map((d) => t.dates.weekdaysShort[d]).join(', '));
  }
  return t.repeat.none;
}


export function rowToTask(r: TaskRow): Task {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes,
    list: r.list,
    remindAt: r.remind_at,
    repeatRule: r.repeat_rule as RepeatRule,
    snoozeAt: r.snooze_at,
    preRemindMin: r.pre_remind_min,
    nagMin: r.nag_min ?? null,
    priority: r.priority,
    doneAt: r.done_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    checklistTotal: r.checklist_total ?? 0,
    checklistDone: r.checklist_done ?? 0,
    attachmentCount: r.attachment_count ?? 0,
    listName: r.list_name != null ? listDisplayName(r.list, r.list_name) : null,
    listColor: r.list_color ?? null,
  };
}
