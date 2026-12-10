/**
 * Day rituals: the morning plan, the evening review and the weekly report.
 * Pure logic (no React, no SQLite) so it can be unit-tested on a computer.
 */

export type Ritual = 'morning' | 'evening' | 'week';

export interface RitualSettings {
  morningEnabled: boolean;
  morningHour: number;
  morningMinute: number;
  eveningEnabled: boolean;
  eveningHour: number;
  eveningMinute: number;
  weeklyEnabled: boolean;
}

export const RITUAL_DEFAULTS: RitualSettings = {
  morningEnabled: true,
  morningHour: 6,
  morningMinute: 0,
  eveningEnabled: true,
  eveningHour: 21,
  eveningMinute: 0,
  weeklyEnabled: true,
};

/** The weekly report becomes due on Sunday at this hour and stays due for this long. */
export const WEEK_REPORT_HOUR = 19;
const WEEK_REPORT_GRACE_MS = 3 * 24 * 3600_000;
/** The morning screen is offered for this long after its time (opening at 15:00 is not «morning»). */
const MORNING_WINDOW_MS = 6 * 3600_000;

/** «2026-12-10»: local calendar day, used as a «shown already» key. */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Monday 00:00 of the week that contains `ts` (weeks start on Monday). */
export function weekStart(ts: number): number {
  const d = new Date(ts);
  const back = (d.getDay() + 6) % 7; // Mon → 0 … Sun → 6
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
}

/** Monday of the latest week whose report moment (Sunday, WEEK_REPORT_HOUR) is not in the future. */
export function reportWeek(now: number): { start: number; dueAt: number } {
  const start = weekStart(now);
  const s = new Date(start);
  const dueThisWeek = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6, WEEK_REPORT_HOUR).getTime();
  if (now >= dueThisWeek) return { start, dueAt: dueThisWeek };
  const prevStart = new Date(s.getFullYear(), s.getMonth(), s.getDate() - 7).getTime();
  return { start: prevStart, dueAt: new Date(s.getFullYear(), s.getMonth(), s.getDate() - 1, WEEK_REPORT_HOUR).getTime() };
}

export interface RitualState {
  /** dayKey / week start the ritual was last shown for. */
  shownMorning: string | null;
  shownEvening: string | null;
  shownWeek: string | null;
  /** Open tasks whose time has passed today or earlier (the evening review asks about them). */
  unfinished: number;
  /** Completions in the report week (an empty week is not worth a screen). */
  weekDone: number;
}

/** Which ritual screen to show right now, if any. Evening first, then the week, then the morning. */
export function dueRitual(now: number, s: RitualSettings, st: RitualState): Ritual | null {
  const today = dayKey(now);
  const at = (h: number, m: number) => {
    const d = new Date(now);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
  };

  if (s.eveningEnabled && now >= at(s.eveningHour, s.eveningMinute) && st.shownEvening !== today && st.unfinished > 0) {
    return 'evening';
  }

  if (s.weeklyEnabled) {
    const w = reportWeek(now);
    if (now - w.dueAt < WEEK_REPORT_GRACE_MS && st.shownWeek !== String(w.start) && st.weekDone > 0) return 'week';
  }

  if (s.morningEnabled && st.shownMorning !== today) {
    const from = at(s.morningHour, s.morningMinute);
    if (now >= from && now < from + MORNING_WINDOW_MS) return 'morning';
  }
  return null;
}
