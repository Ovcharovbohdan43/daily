import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { VoiceCapture } from '@/components/voice-capture';
import { Radius, Spacing } from '@/constants/theme';
import { getAccount } from '@/features/account/session';
import { offerForLimit } from '@/features/account/upsell';
import { AiError, transcribeAudio } from '@/features/ai/client';
import { ensureAiConsent } from '@/features/ai/consent';
import { calendarAvailable, connectCalendar, useCalendarState, useMeetings } from '@/features/calendar/calendar';
import { askAdvice, type Advice } from '@/features/planner/ai';
import { applyPlan } from '@/features/planner/plan-store';
import { minutesFromText, planDay, rankTasks, rescueDay, type Change } from '@/features/planner/schedule';
import { useLiveQuery, useNow } from '@/features/tasks/hooks';
import { listAllOpen } from '@/features/tasks/repository';
import type { Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { addDays, endOfDay, formatDayHeader, formatTime, formatWhen, isSameDay, MINUTE, startOfDay } from '@/lib/dates';

const DAYS_AHEAD = 14;
/** Picked at first when there are many tasks without a time; the rest is one tap away. */
const PRESELECT = 5;
const LEFT_CHOICES = [60, 120, 180];

/** The state the shown plan was made from. Frozen, so times do not shift while the user looks. */
interface Preview {
  now: number;
  minutesLeft: number | null;
  advice: Advice | null;
}

/**
 * Two ways to arrange a day, one screen. mode=day: tasks without a time go into the free windows of
 * any day. mode=rescue («День сломался»): say what happened, up to three things stay today, the rest
 * is offered for tomorrow. Nothing is saved until «Применить»; then one tap takes it all back.
 */
export default function PlanScreen() {
  const rescue = useLocalSearchParams<{ mode?: string }>().mode === 'rescue';
  const theme = useTheme();
  const t = useT();
  const p = t.planner;
  const insets = useSafeAreaInsets();
  const clock = useNow();
  const calendar = useCalendarState();

  const [dayOffset, setDayOffset] = useState(() => (new Date().getHours() >= 20 ? 1 : 0)); // late in the evening: tomorrow
  const [picks, setPicks] = useState<Record<string, boolean>>({});
  const [said, setSaid] = useState('');
  const [leftChoice, setLeftChoice] = useState<number | null>(null);
  const [busy, setBusy] = useState<'voice' | 'plan' | 'save' | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  /** Rescue: the user's own corrections of the proposal. */
  const [notKept, setNotKept] = useState<ReadonlySet<string>>(new Set());
  const [untouched, setUntouched] = useState<ReadonlySet<string>>(new Set());

  const now = preview?.now ?? clock;
  const today0 = startOfDay(now).getTime();
  const day = addDays(today0, rescue ? 0 : dayOffset).getTime();
  const open = useLiveQuery(useCallback(() => listAllOpen(), []));
  const meetings = useMeetings(day);
  const meetingsTomorrow = useMeetings(addDays(today0, 1).getTime());
  const blocking = useMemo(() => meetings.filter((m) => m.busy), [meetings]);

  /** What this screen works with: tasks to place, or everything on today's plate. */
  const pool = useMemo(() => {
    const all = open ?? [];
    if (rescue) return rankTasks(all.filter((x) => x.remindAt == null || x.remindAt <= endOfDay(now).getTime()), now);
    // Without a time, or a one-off left over from an earlier day.
    return rankTasks(all.filter((x) => x.remindAt == null || (x.repeatRule === 'none' && x.remindAt < today0)), now);
  }, [open, rescue, now, today0]);
  const picked = pool.filter((x, i) => picks[x.id] ?? i < PRESELECT);

  const result = useMemo(() => {
    if (!preview) return null;
    const { advice } = preview;
    const byAdvice = (list: Task[]) => {
      const order = new Map((advice?.order ?? []).map((id, i) => [id, i]));
      return [...list].sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
    };
    if (!rescue) {
      const plan = planDay({ picked: byAdvice(picked), open: open ?? [], meetings: blocking, day, now, minutes: advice?.minutes });
      return { kind: 'day' as const, ...plan, changes: plan.changes };
    }
    const wanted = advice?.keep.length ? advice.keep : pool.slice(0, 3).map((x) => x.id);
    const until = preview.minutesLeft != null ? now + preview.minutesLeft * MINUTE : endOfDay(now).getTime() - 2 * 60 * MINUTE;
    const r = rescueDay({
      today: pool,
      open: open ?? [],
      meetings: blocking,
      meetingsTomorrow: meetingsTomorrow.filter((m) => m.busy),
      keep: wanted.filter((id) => !notKept.has(id)),
      fixedIds: new Set(advice?.fixed ?? []),
      until,
      now,
      minutes: advice?.minutes,
    });
    const changes = [...r.kept.flatMap((k) => (k.change ? [k.change] : [])), ...r.moved.filter((m) => !untouched.has(m.id))];
    return { kind: 'rescue' as const, ...r, changes };
  }, [preview, rescue, picked, pool, open, blocking, meetingsTomorrow, day, now, notKept, untouched]);

  const signedIn = () => getAccount().status === 'signedIn';
  const askSignIn = () => {
    const a = tr().account;
    Alert.alert(a.signInRequired, tr().planner.signIn, [
      { text: tr().common.cancel, style: 'cancel' },
      { text: a.signIn, onPress: () => router.push('/account') },
    ]);
  };

  const onRecorded = async (uri: string) => {
    setBusy('voice');
    try {
      const text = await transcribeAudio(uri);
      if (text) setSaid((s) => (s.trim() ? `${s.trim()} ${text}` : text));
    } catch (e) {
      const code = e instanceof AiError ? e.code : 'failed';
      if (!offerForLimit(code)) Alert.alert(tr().chat.voiceFailed);
    } finally {
      setBusy(null);
    }
  };

  const build = async () => {
    // The rescue is an AI feature with a few free tries; arranging a day also works without the AI.
    if (rescue && !signedIn()) return askSignIn();
    const allowed = signedIn() ? await ensureAiConsent() : false;
    if (rescue && !allowed) return;
    setBusy('plan');
    let advice: Advice | null = null;
    try {
      if (allowed) advice = await askAdvice(rescue ? 'rescue' : 'day', rescue ? pool : picked, said);
    } catch (e) {
      const code = e instanceof AiError ? e.code : 'failed';
      if (rescue && offerForLimit(code)) return setBusy(null);
      // Offline, the server is down, or today's free calls are used: the phone plans by its own rules.
      console.warn('[plan]', e);
    }
    setBusy(null);
    setNotKept(new Set());
    setUntouched(new Set());
    setPreview({ now: Date.now(), advice, minutesLeft: advice?.minutesLeft ?? minutesFromText(said) ?? leftChoice });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const apply = async () => {
    if (!result || busy) return;
    setBusy('save');
    try {
      await applyPlan(result.changes);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (e) {
      console.warn('[plan] apply', e);
      Alert.alert(tr().planner.failed);
      setBusy(null);
    }
  };

  const toggle = (set: ReadonlySet<string>, id: string) => {
    Haptics.selectionAsync();
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };

  const chip = (key: string | number, label: string, on: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[styles.chip, { backgroundColor: on ? theme.accent : theme.surface }]}>
      <AppText variant="caption" color={on ? 'accentText' : 'text'} style={styles.bold}>
        {label}
      </AppText>
    </Pressable>
  );

  const ready = rescue ? pool.length > 0 && (said.trim().length > 0 || leftChoice != null) : picked.length > 0;
  const meetingRows = meetings.map((m) => (
    <Row key={m.key} icon="calendar" title={m.title} detail={m.allDay ? t.calendar.allDay : `${formatTime(m.start)}–${formatTime(m.end)}`} />
  ));

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 110 }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets>
        <View style={styles.top}>
          <AppText variant="largeTitle" style={styles.flex}>
            {rescue ? p.rescueTitle : p.dayTitle}
          </AppText>
          <Pressable onPress={() => router.back()} hitSlop={12} style={[styles.close, { backgroundColor: theme.surfaceMuted }]} accessibilityLabel={t.common.close}>
            <Icon name="xmark" size={14} color="textSecondary" />
          </Pressable>
        </View>
        <AppText color="textSecondary">{preview ? p.previewHint : rescue ? p.rescueHint : p.dayHint}</AppText>

        {!preview && rescue ? (
          <>
            <View style={[styles.sayBox, { backgroundColor: theme.surface }]}>
              <TextInput
                value={said}
                onChangeText={setSaid}
                multiline
                maxLength={2000}
                placeholder={p.sayPlaceholder}
                placeholderTextColor={theme.textSecondary}
                style={[styles.sayInput, { color: theme.text }]}
              />
              <VoiceCapture
                compact
                busy={busy === 'voice'}
                label={t.chat.voice}
                processingHint={t.chat.voiceProcessing}
                beforeStart={() => {
                  if (signedIn()) return true;
                  askSignIn();
                  return false;
                }}
                onRecorded={onRecorded}
              />
            </View>
            <Section title={p.timeLeft}>
              <View style={styles.chips}>{LEFT_CHOICES.map((m) => chip(m, p.hours(m / 60), leftChoice === m, () => setLeftChoice(leftChoice === m ? null : m)))}</View>
            </Section>
          </>
        ) : null}

        {!preview && !rescue ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {Array.from({ length: DAYS_AHEAD }, (_, i) => chip(i, formatDayHeader(addDays(today0, i).getTime(), now), i === dayOffset, () => setDayOffset(i)))}
            </ScrollView>
            <Section title={p.whatToPlace}>
              {pool.map((x) => {
                const on = picked.includes(x);
                return (
                  <Row
                    key={x.id}
                    icon={on ? 'checkmark.circle.fill' : 'circle'}
                    tint={on ? 'accent' : 'textSecondary'}
                    title={x.title}
                    checked={on}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setPicks({ ...picks, [x.id]: !on });
                    }}
                  />
                );
              })}
              {open && pool.length === 0 ? <AppText color="textSecondary">{p.nothingToPlace}</AppText> : null}
            </Section>
          </>
        ) : null}

        {!preview && calendarAvailable() && calendar !== 'on' && calendar !== 'loading' ? (
          <Row icon="calendar" tint="accent" title={t.calendar.connect} detail={t.calendar.connectHint} onPress={() => void connectCalendar()} />
        ) : null}
        {meetingRows.length > 0 ? <Section title={rescue || preview ? p.meetingsStay : t.calendar.title}>{meetingRows}</Section> : null}

        {result?.kind === 'day' ? (
          <>
            {result.changes.length > 0 ? (
              <Section title={formatDayHeader(day, now)}>
                {result.changes.map((c) => (
                  <Row key={c.id} icon="clock" tint="accent" title={c.title} detail={c.from.remindAt ? `${p.was(formatWhen(c.from.remindAt, now))}` : undefined} time={formatTime(c.to)} />
                ))}
              </Section>
            ) : null}
            {result.left.length > 0 ? (
              <Section title={p.didNotFit}>
                {result.left.map((x) => (
                  <Row key={x.id} icon="circle" title={x.title} />
                ))}
              </Section>
            ) : null}
          </>
        ) : null}

        {result?.kind === 'rescue' ? (
          <>
            {result.fixed.length > 0 ? (
              <Section title={p.fixed}>
                {result.fixed.map((x) => (
                  <Row key={x.id} icon="lock.shield.fill" title={x.title} time={formatTime(x.remindAt!)} />
                ))}
              </Section>
            ) : null}
            <Section title={p.keep}>
              {result.kept.map(({ task, at, change }) => (
                <Row
                  key={task.id}
                  icon="star.fill"
                  tint="accent"
                  title={task.title}
                  detail={change?.from.remindAt ? p.was(formatWhen(change.from.remindAt, now)) : undefined}
                  time={at != null && isSameDay(at, now) ? formatTime(at) : undefined}
                  action={p.moveAway}
                  onPress={() => setNotKept(toggle(notKept, task.id))}
                />
              ))}
              {result.kept.length === 0 ? <AppText color="textSecondary">{p.keepNothing}</AppText> : null}
            </Section>
            {result.moved.length > 0 ? (
              <Section title={p.moved}>
                {result.moved.map((c: Change) => {
                  const off = untouched.has(c.id);
                  return (
                    <Row
                      key={c.id}
                      icon={off ? 'circle' : 'checkmark.circle.fill'}
                      tint={off ? 'textSecondary' : 'accent'}
                      title={c.title}
                      detail={off ? p.unchanged : c.kind === 'skip' ? p.nextTime(formatWhen(c.to, now)) : formatWhen(c.to, now)}
                      checked={!off}
                      onPress={() => setUntouched(toggle(untouched, c.id))}
                    />
                  );
                })}
              </Section>
            ) : null}
          </>
        ) : null}
        {preview && !preview.advice ? (
          <AppText variant="caption" color="textSecondary">
            {p.withoutAi}
          </AppText>
        ) : null}
        {preview?.advice?.freeLeft != null ? (
          <AppText variant="caption" color="textSecondary">
            {p.freeLeft(preview.advice.freeLeft)}
          </AppText>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.md, backgroundColor: theme.background }]}>
        {preview ? (
          <Pressable onPress={() => setPreview(null)} disabled={busy != null} style={[styles.button, { backgroundColor: theme.surfaceMuted }]}>
            <AppText variant="bodyStrong">{p.back}</AppText>
          </Pressable>
        ) : null}
        <Pressable
          onPress={preview ? apply : build}
          disabled={busy != null || (preview ? !result?.changes.length : !ready)}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.button,
            styles.flex,
            { backgroundColor: theme.accent, opacity: busy != null || (preview ? !result?.changes.length : !ready) ? 0.4 : pressed ? 0.85 : 1 },
          ]}>
          {busy === 'plan' || busy === 'save' ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <AppText variant="bodyStrong" color="accentText">
              {preview ? (result?.changes.length ? p.apply : p.nothingToChange) : rescue ? p.rebuild : p.arrange}
            </AppText>
          )}
        </Pressable>
      </View>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="section" color="textSecondary">
        {title}
      </AppText>
      {children}
    </View>
  );
}

function Row({
  icon,
  tint = 'textSecondary',
  title,
  detail,
  time,
  action,
  checked,
  onPress,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  tint?: 'accent' | 'textSecondary';
  title: string;
  detail?: string;
  time?: string;
  action?: string;
  checked?: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={checked != null ? 'checkbox' : onPress ? 'button' : undefined}
      accessibilityState={checked != null ? { checked } : undefined}
      style={({ pressed }) => [styles.row, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
      <Icon name={icon} size={20} color={tint} />
      <View style={styles.flex}>
        <AppText numberOfLines={2}>{title}</AppText>
        {detail ? (
          <AppText variant="caption" color="textSecondary">
            {detail}
          </AppText>
        ) : null}
      </View>
      {time ? <AppText variant="bodyStrong">{time}</AppText> : null}
      {action ? (
        <AppText variant="caption" color="accent" style={styles.bold}>
          {action}
        </AppText>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  bold: { fontWeight: '600' },
  content: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.md },
  top: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  section: { gap: Spacing.sm, marginTop: Spacing.sm },
  chips: { flexDirection: 'row', gap: Spacing.sm },
  chip: { paddingHorizontal: Spacing.lg, paddingVertical: 10, borderRadius: Radius.pill },
  sayBox: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm, padding: Spacing.md, borderRadius: Radius.lg },
  sayInput: { flex: 1, minHeight: 84, fontSize: 16, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.md, minHeight: 52 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: Spacing.sm, paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm },
  button: { height: 54, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.lg },
});
