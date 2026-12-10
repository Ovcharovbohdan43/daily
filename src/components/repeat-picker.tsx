import * as Haptics from 'expo-haptics';
import { ActionSheetIOS, Alert, Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { parseRule, rule } from '@/features/tasks/recurrence';
import { REPEAT_RULES, repeatLabel, type RepeatRule } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';

import { AppText } from './app-text';
import { Chip } from './chip';

/** Monday-first week for display; values are JS getDay() numbers. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/**
 * Repeat chooser: common rules as chips, «Другое» for intervals / last day,
 * and a row of weekday toggles whenever the rule is day-of-week based.
 */
export function RepeatPicker({ value, anchor, onChange }: { value: RepeatRule; anchor: number; onChange: (r: RepeatRule) => void }) {
  const theme = useTheme();
  const t = useT();
  const parsed = parseRule(value);
  const isPreset = (REPEAT_RULES as readonly string[]).includes(value);
  const activeDays = parsed.kind === 'weekdays' ? parsed.days : [];

  const set = (r: RepeatRule) => {
    Haptics.selectionAsync();
    onChange(r);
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
          <Chip key={r} label={repeatLabel(r)} selected={value === r} onPress={() => set(r)} />
        ))}
        <Chip
          icon="slider.horizontal.3"
          label={isPreset ? t.repeatCustom.other : repeatLabel(value)}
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
    </View>
  );
}

function askCustom(anchor: number, set: (r: RepeatRule) => void) {
  const t = tr();
  const options = [
    t.repeatCustom.byWeekdays,
    t.repeatCustom.every2w,
    t.repeatCustom.everyNDays,
    t.repeatCustom.everyNWeeks,
    t.repeatCustom.everyNMonths,
    t.repeatCustom.lastday,
    t.common.cancel,
  ];
  ActionSheetIOS.showActionSheetWithOptions({ title: t.repeatCustom.sheetTitle, options, cancelButtonIndex: options.length - 1 }, (i) => {
    if (i === 0) set(rule.days([new Date(anchor).getDay()]));
    else if (i === 1) set(rule.every(2, 'w'));
    else if (i === 2) askNumber((n) => set(rule.every(n, 'd')));
    else if (i === 3) askNumber((n) => set(rule.every(n, 'w')));
    else if (i === 4) askNumber((n) => set(rule.every(n, 'm')));
    else if (i === 5) set('lastday');
  });
}

function askNumber(done: (n: number) => void) {
  const t = tr();
  Alert.prompt(
    t.repeatCustom.askN,
    t.repeatCustom.askNHint,
    [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.done,
        onPress: (v?: string) => {
          const n = parseInt(v ?? '', 10);
          if (n >= 1 && n <= 365) done(n);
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
});
