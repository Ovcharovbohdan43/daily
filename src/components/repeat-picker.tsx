import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { ActionSheetIOS, Alert, Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { nthOfMonth, parseRule, rule, splitRule, untilForCount, withUntil } from '@/features/tasks/recurrence';
import { REPEAT_RULES, repeatLabel, type RepeatRule } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { addMonths, atTime, endOfDay } from '@/lib/dates';

import { AppText } from './app-text';
import { Chip } from './chip';
import { DateTimeSheet } from './date-time-sheet';

/** Monday-first week for display; values are JS getDay() numbers. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/**
 * Repeat chooser: common rules as chips, «Другое» for intervals / last day / N-th weekday,
 * a row of weekday toggles whenever the rule is day-of-week based, and when the series ends.
 */
export function RepeatPicker({ value, anchor, onChange }: { value: RepeatRule; anchor: number; onChange: (r: RepeatRule) => void }) {
  const theme = useTheme();
  const t = useT();
  const parsed = parseRule(value);
  const { base, until } = splitRule(value);
  const isPreset = (REPEAT_RULES as readonly string[]).includes(base);
  const activeDays = parsed.kind === 'weekdays' ? parsed.days : [];
  const [pickingEnd, setPickingEnd] = useState(false);

  /** A new rule keeps the chosen end date. */
  const set = (r: RepeatRule) => {
    Haptics.selectionAsync();
    onChange(withUntil(r, until));
  };
  const setEnd = (ts: number | null) => {
    Haptics.selectionAsync();
    onChange(withUntil(base, ts == null ? null : Math.max(ts, anchor)));
  };

  const toggleDay = (d: number) => {
    const next = activeDays.includes(d) ? activeDays.filter((x) => x !== d) : [...activeDays, d];
    // Never leave an empty set: unticking the last day keeps it.
    if (next.length === 0) return;
    set(rule.days(next));
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.chips}>
        {REPEAT_RULES.map((r) => (
          <Chip key={r} label={repeatLabel(r)} selected={base === r} onPress={() => set(r)} />
        ))}
        <Chip
          icon="slider.horizontal.3"
          label={isPreset ? t.repeatCustom.other : repeatLabel(base)}
          selected={!isPreset}
          onPress={() => askCustom(anchor, set)}
        />
      </View>
      {parsed.kind === 'weekdays' ? (
        <View style={styles.days}>
          {WEEK.map((d) => {
            const on = activeDays.includes(d);
            return (
              <Pressable
                key={d}
                onPress={() => toggleDay(d)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={[styles.day, { backgroundColor: on ? theme.accent : theme.surface, borderColor: on ? theme.accent : theme.border }]}>
                <AppText variant="caption" color={on ? 'accentText' : 'text'} style={styles.dayText}>
                  {t.dates.weekdaysShort[d]}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {base !== 'none' ? (
        <View style={styles.endRow}>
          <AppText variant="caption" color="textSecondary">
            {t.repeatCustom.ends}
          </AppText>
          <View style={styles.chips}>
            <Chip label={t.repeatCustom.endNever} selected={until == null} onPress={() => setEnd(null)} />
            <Chip
              icon="calendar"
              label={until != null ? t.repeatCustom.endOn(t.dates.dayMonth(new Date(until).getDate(), t.dates.monthsGen[new Date(until).getMonth()])) : t.repeatCustom.endPickDate}
              selected={until != null}
              onPress={() => askEnd(anchor, base, setEnd, () => setPickingEnd(true))}
            />
          </View>
        </View>
      ) : null}
      <DateTimeSheet
        visible={pickingEnd}
        initial={until ?? atTime(addMonths(anchor, 1), 9).getTime()}
        onCancel={() => setPickingEnd(false)}
        onConfirm={(ts) => {
          setPickingEnd(false);
          setEnd(endOfDay(ts).getTime());
        }}
      />
    </View>
  );
}

/** «Когда закончить?»: quick ends, a date, or a number of times. */
function askEnd(anchor: number, base: RepeatRule, setEnd: (ts: number | null) => void, pickDate: () => void) {
  const t = tr();
  const yearEnd = new Date(new Date(anchor).getFullYear(), 11, 31).getTime();
  const options = [t.repeatCustom.endInMonth, t.repeatCustom.endIn3Months, t.repeatCustom.endYearEnd, t.repeatCustom.endPickDate, t.repeatCustom.endAfterN, t.common.cancel];
  ActionSheetIOS.showActionSheetWithOptions({ title: t.repeatCustom.endSheetTitle, options, cancelButtonIndex: options.length - 1 }, (i) => {
    if (i === 0) setEnd(endOfDay(addMonths(anchor, 1)).getTime());
    else if (i === 1) setEnd(endOfDay(addMonths(anchor, 3)).getTime());
    else if (i === 2) setEnd(endOfDay(yearEnd).getTime());
    else if (i === 3) setTimeout(pickDate, 350); // let the sheet close first
    else if (i === 4)
      askNumber((n) => {
        const last = untilForCount(anchor, base, n);
        if (last != null) setEnd(endOfDay(last).getTime());
      }, { title: t.repeatCustom.askCount, hint: t.repeatCustom.askCountHint, max: 500 });
  });
}

function askCustom(anchor: number, set: (r: RepeatRule) => void) {
  const t = tr();
  // «2-я среда месяца» (and «последняя среда», when the anchor falls in the last week) from the reminder date.
  const pos = nthOfMonth(anchor);
  const nthRules: RepeatRule[] = [];
  if (pos.n <= 4) nthRules.push(rule.nth(pos.n, pos.weekday));
  if (pos.last) nthRules.push(rule.nth(-1, pos.weekday));
  const fixed = [
    t.repeatCustom.byWeekdays,
    t.repeatCustom.every2w,
    t.repeatCustom.everyNDays,
    t.repeatCustom.everyNWeeks,
    t.repeatCustom.everyNMonths,
    t.repeatCustom.lastday,
  ];
  const options = [...fixed, ...nthRules.map((r) => t.repeatCustom.nthOption(repeatLabel(r))), t.common.cancel];
  ActionSheetIOS.showActionSheetWithOptions({ title: t.repeatCustom.sheetTitle, options, cancelButtonIndex: options.length - 1 }, (i) => {
    if (i === 0) set(rule.days([new Date(anchor).getDay()]));
    else if (i === 1) set(rule.every(2, 'w'));
    else if (i === 2) askNumber((n) => set(rule.every(n, 'd')));
    else if (i === 3) askNumber((n) => set(rule.every(n, 'w')));
    else if (i === 4) askNumber((n) => set(rule.every(n, 'm')));
    else if (i === 5) set('lastday');
    else if (i < fixed.length + nthRules.length) set(nthRules[i - fixed.length]);
  });
}

function askNumber(done: (n: number) => void, opts: { title?: string; hint?: string; max?: number } = {}) {
  const t = tr();
  const max = opts.max ?? 365;
  Alert.prompt(
    opts.title ?? t.repeatCustom.askN,
    opts.hint ?? t.repeatCustom.askNHint,
    [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.done,
        onPress: (v?: string) => {
          const n = parseInt(v ?? '', 10);
          if (n >= 1 && n <= max) done(n);
        },
      },
    ],
    'plain-text',
    '2',
    'number-pad',
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  days: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { width: 40, height: 40, borderRadius: Radius.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontWeight: '600' },
  endRow: { gap: Spacing.sm },
});
