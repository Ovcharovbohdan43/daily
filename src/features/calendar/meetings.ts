/** PURE: calendar events as Daily shows them. The native reading is in calendar.ts. */
export interface Meeting {
  key: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  /** Takes the time: tasks are not planned over it. False for all-day events and ones marked «free». */
  busy: boolean;
  color: string | null;
}

export interface RawEvent {
  title: string | null;
  start: number;
  end: number;
  allDay: boolean;
  free: boolean;
  canceled: boolean;
  declined: boolean;
  color: string | null;
}

/**
 * Drops cancelled and declined events and folds copies: one meeting often sits in two calendars
 * (work and personal, or the same account added twice). Same title and same times = same meeting.
 */
export function toMeetings(events: readonly RawEvent[], noTitle: string): Meeting[] {
  const out = new Map<string, Meeting>();
  for (const e of events) {
    if (e.canceled || e.declined || !Number.isFinite(e.start) || !Number.isFinite(e.end) || e.end < e.start) continue;
    const title = e.title?.trim() || noTitle;
    const key = `${title.toLowerCase().replace(/\s+/g, ' ')}|${e.start}|${e.end}|${e.allDay ? 1 : 0}`;
    const busy = !e.allDay && !e.free && e.end > e.start;
    const same = out.get(key);
    if (same) same.busy ||= busy;
    else out.set(key, { key, title, start: e.start, end: e.end, allDay: e.allDay, busy, color: e.color });
  }
  return [...out.values()].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start || a.end - b.end);
}
