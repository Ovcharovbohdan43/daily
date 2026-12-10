import { tr } from '@/i18n';
import { addDays, addMonths, atTime, HOUR } from '@/lib/dates';

export interface TimePreset {
  key: string;
  /** Localised at read time. */
  readonly label: string;
  /** Returns the reminder time for "now". */
  resolve: (now: number) => number;
}

/** Ordered by how often people pick them. «Вечером» rolls to tomorrow if it's already late. */
export const TIME_PRESETS: TimePreset[] = [
  { key: '1h', get label() { return tr().presets.in1h; }, resolve: (now) => roundToFive(now + HOUR) },
  {
    key: 'evening',
    get label() {
      return tr().presets.evening;
    },
    resolve: (now) => {
      const today = atTime(now, 19).getTime();
      return today > now + 30 * 60_000 ? today : atTime(addDays(now, 1), 19).getTime();
    },
  },
  { key: 'tomorrow', get label() { return tr().presets.tomorrowMorning; }, resolve: (now) => atTime(addDays(now, 1), 9).getTime() },
  { key: 'week', get label() { return tr().presets.inWeek; }, resolve: (now) => atTime(addDays(now, 7), 9).getTime() },
  { key: 'month', get label() { return tr().presets.inMonth; }, resolve: (now) => atTime(addMonths(now, 1), 9).getTime() },
  { key: 'year', get label() { return tr().presets.inYear; }, resolve: (now) => atTime(addMonths(now, 12), 9).getTime() },
];

function roundToFive(ts: number): number {
  const step = 5 * 60_000;
  return Math.ceil(ts / step) * step;
}
