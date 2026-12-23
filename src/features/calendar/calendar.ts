import { requireOptionalNativeModule } from 'expo';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { getMeta, setMeta } from '@/db/client';
import { tr } from '@/i18n';
import { addDays, startOfDay } from '@/lib/dates';

import { toMeetings, type Meeting, type RawEvent } from './meetings';

/**
 * Meetings from the iPhone's calendar, READ ONLY. Accounts added on the iPhone (Google, Outlook,
 * iCloud) are all there. Events are read when needed and kept only in memory: they are not written
 * to the database, not synced and not sent to the AI.
 *
 * Nothing about the calendars is remembered except «the user turned this on»: the list of calendars
 * and the permission are read afresh every time, so an account added, removed or signed in again on
 * the iPhone cannot leave Daily with a dead reference.
 */
type Native = typeof import('expo-calendar');
let mod: Native | null | undefined;

function native(): Native | null {
  if (mod !== undefined) return mod;
  mod = null;
  // Builds made before the calendar was added (and Expo Go) have no native part.
  if (!requireOptionalNativeModule('CalendarNext')) return mod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: exists only in new builds
    mod = require('expo-calendar') as Native;
  } catch (e) {
    console.warn('[calendar] unavailable', e);
  }
  return mod;
}

export const calendarAvailable = (): boolean => native() != null;

/** off: never turned on, or turned off here; denied: turned on, but iOS no longer lets us read. */
export type CalendarState = 'loading' | 'off' | 'on' | 'denied';

const KEY = 'calendar_on';
const REFRESH_MS = 5 * 60_000;
let state: CalendarState = 'loading';
/** Bumped to make every screen read the events again. */
let version = 0;
const listeners = new Set<() => void>();

function set(next: CalendarState) {
  state = next;
  version++;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

async function check(): Promise<CalendarState> {
  const cal = native();
  if (!cal || (await getMeta(KEY)) !== '1') return 'off';
  return (await cal.getCalendarPermissions()).granted ? 'on' : 'denied';
}

/** On, off or without access right now, for code outside React. */
export const readCalendarState = (): Promise<CalendarState> => check().catch(() => 'off' as const);

async function refreshState(): Promise<void> {
  try {
    set(await check());
  } catch (e) {
    console.warn('[calendar] state', e);
  }
}

/** Asks iOS for access and turns the meetings on. False when the user (or iOS) said no. */
export async function connectCalendar(): Promise<boolean> {
  const cal = native();
  if (!cal) return false;
  const { granted } = await cal.requestCalendarPermissions();
  if (granted) await setMeta(KEY, '1');
  await refreshState();
  return granted;
}

export async function disconnectCalendar(): Promise<void> {
  await setMeta(KEY, '');
  set('off');
}

export function useCalendarState(): CalendarState {
  const s = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (state === 'loading') void refreshState();
  }, []);
  return s;
}

const ms = (d: string | Date) => new Date(d).getTime();

/** The day's meetings; [] when the calendar is off. Throws when iOS fails to answer. */
export async function loadMeetings(day: number): Promise<Meeting[]> {
  const cal = native();
  if (!cal || (await check()) !== 'on') return [];
  const from = startOfDay(day);
  const to = addDays(from, 1);
  const calendars = (await cal.getCalendars(cal.EntityTypes.EVENT)).filter((c) => c.type !== cal.CalendarType.BIRTHDAYS);
  if (calendars.length === 0) return [];
  const colors = new Map(calendars.map((c) => [c.id, c.color ?? null]));
  const events = await cal.listEvents(calendars, from, to);
  const raw = await Promise.all(
    events.map(async (e): Promise<RawEvent> => {
      // An invitation the user turned down stays in the calendar; only the attendee list says so.
      const people = await e.getAttendees().catch(() => []);
      return {
        title: e.title,
        start: ms(e.startDate),
        end: ms(e.endDate),
        allDay: e.allDay,
        free: e.availability === cal.Availability.FREE,
        canceled: e.status === cal.EventStatus.CANCELED,
        declined: people.some((p) => p.isCurrentUser && p.status === cal.AttendeeStatus.DECLINED),
        color: colors.get(e.calendarId) ?? null,
      };
    }),
  );
  // iOS also returns an event that ends exactly when the day starts.
  return toMeetings(raw.filter((e) => e.end > from.getTime() && e.start < to.getTime()), tr().calendar.noTitle);
}

/** The day's meetings, read again on return to the app and every few minutes while it is open. */
export function useMeetings(day: number): Meeting[] {
  const start = startOfDay(day).getTime();
  const status = useCalendarState();
  const v = useSyncExternalStore(subscribe, () => version);
  const [data, setData] = useState<{ day: number; list: Meeting[] }>({ day: 0, list: [] });
  const load = useCallback(
    () =>
      loadMeetings(start)
        .then((list) => setData({ day: start, list }))
        // Keep what was shown: one failed read is not an empty day.
        .catch((e) => console.warn('[calendar] read', e)),
    [start],
  );
  useEffect(() => {
    void load();
  }, [load, status, v]);
  useEffect(() => {
    // The permission may have changed in iOS Settings meanwhile; the new state reloads the events.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void refreshState());
    const timer = setInterval(() => AppState.currentState === 'active' && void load(), REFRESH_MS);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [load]);
  return status === 'on' && data.day === start ? data.list : NONE;
}
const NONE: Meeting[] = [];
