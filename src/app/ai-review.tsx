import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { DateTimeSheet } from '@/components/date-time-sheet';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import type { DraftTask } from '@/features/ai/drafts';
import { saveDrafts } from '@/features/ai/save';
import { takePendingDrafts } from '@/features/ai/store';
import { pickAttachments } from '@/features/attachments/storage';
import { isImageMime } from '@/features/attachments/types';
import { useLists } from '@/features/lists/hooks';
import { playSound } from '@/features/sounds/sounds';
import { askPreRemind, askTime, askTimeOfDay, CANCELLED, confirmFreeTime } from '@/features/tasks/ask';
import { preRemindLabel, repeatLabel, type Task } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { addDays, atTime, formatDayHeader, formatWhen } from '@/lib/dates';
import { showActionSheet } from '@/lib/action-sheet';

/** iOS drops a sheet opened while the previous one is still animating away. */
const SHEET_GAP_MS = 350;
const pause = () => new Promise((r) => setTimeout(r, SHEET_GAP_MS));

/** What the AI understood, as editable cards; nothing is saved until «Добавить». */
export default function AiReviewScreen() {
  const theme = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const lists = useLists();
  const [initial] = useState(() => takePendingDrafts());
  const [drafts, setDrafts] = useState<DraftTask[]>(initial?.drafts ?? []);
  const [timeFor, setTimeFor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const tomorrow9 = atTime(addDays(openedAt, 1), 9).getTime();
  const count = drafts.filter((d) => d.include && d.title.trim()).length;

  const patch = (key: string, p: Partial<DraftTask>) => setDrafts((all) => all.map((d) => (d.key === key ? { ...d, ...p } : d)));

  /** Paperclip: photo, camera or any file, kept with the draft until «Добавить». */
  const attach = async (d: DraftTask) => {
    try {
      const picked = await pickAttachments();
      if (!picked.length) return;
      Haptics.selectionAsync();
      setDrafts((all) => all.map((x) => (x.key === d.key ? { ...x, attachments: [...x.attachments, ...picked] } : x)));
    } catch (e) {
      Alert.alert(tr().photos.addFailed, String(e));
    }
  };

  // Calendar opened from inside the question flow: resolves with the picked time or null.
  const [customPick, setCustomPick] = useState<number | null>(null);
  const customResolve = useRef<((ts: number | null) => void) | null>(null);
  const pickCustom = (initial: number = tomorrow9) =>
    new Promise<number | null>((resolve) => {
      customResolve.current = resolve;
      setTimeout(() => setCustomPick(initial), SHEET_GAP_MS);
    });
  const closeCustom = (ts: number | null) => {
    setCustomPick(null);
    customResolve.current?.(ts);
    customResolve.current = null;
  };

  /**
   * Before saving, ask what the speech did not say: a time for tasks without one,
   * then how early to start reminding. Closing any sheet stops and keeps the answers so far.
   */
  const clarify = async (): Promise<DraftTask[] | null> => {
    const next = drafts.map((d) => ({ ...d }));
    const stop = () => {
      setDrafts(next);
      return null;
    };
    for (const d of next) {
      if (!d.include || !d.title.trim()) continue;
      if (d.remindAt == null && !d.timeAsked) {
        await pause();
        const at = await askTime(d.title, () => pickCustom());
        if (at === CANCELLED) return stop();
        d.remindAt = at;
        d.timeAsked = true;
        d.timeOfDayKnown = true;
      }
      // A date was said but no time («через три дня»): ask the time on that day.
      if (d.remindAt != null && !d.timeOfDayKnown) {
        await pause();
        const at = await askTimeOfDay(d.remindAt, d.title, pickCustom);
        if (at === CANCELLED) return stop();
        d.remindAt = at;
        d.timeOfDayKnown = true;
      }
      // Another task (saved, or earlier in this batch) at the same time or within half an hour:
      // ask; «Выбрать другое время» opens the picker and checks the new time again.
      while (d.remindAt != null && d.clashOkAt !== d.remindAt) {
        const earlier = next.slice(0, next.indexOf(d)).filter((x) => x.include && x.title.trim() && x.remindAt != null);
        const ok = await confirmFreeTime(d.remindAt, undefined, { extra: earlier.map(asTask), title: d.title, before: pause });
        if (ok) {
          d.clashOkAt = d.remindAt;
          break;
        }
        const at = await pickCustom(d.remindAt);
        if (at == null) return stop();
        if (at !== d.remindAt) d.preAsked = false;
        d.remindAt = at;
        d.timeOfDayKnown = true;
      }
      if (d.remindAt != null && d.preRemindMin == null && !d.preAsked) {
        await pause();
        const pre = await askPreRemind(d.remindAt, d.title);
        if (pre === CANCELLED) return stop();
        d.preRemindMin = pre;
        d.preAsked = true;
      }
    }
    setDrafts(next);
    return next;
  };

  const save = async () => {
    if (count === 0 || saving) return;
    setSaving(true);
    try {
      const ready = await clarify();
      if (!ready) return;
      await saveDrafts(ready);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      playSound('task-created');
      router.back();
    } finally {
      setSaving(false);
    }
  };

  const pickList = (d: DraftTask) => {
    const options = [...lists.map((l) => l.name), tr().common.cancel];
    showActionSheet({ title: tr().ai.list, options, cancelButtonIndex: options.length - 1 }, (i) => {
      if (i < lists.length) patch(d.key, { list: lists[i].id });
    });
  };

  const pickTime = (d: DraftTask) => {
    if (d.remindAt == null) return setTimeFor(d.key);
    const options = [tr().ai.changeTime, tr().ai.removeTime, tr().common.cancel];
    showActionSheet({ options, cancelButtonIndex: 2, destructiveButtonIndex: 1 }, (i) => {
      if (i === 0) setTimeFor(d.key);
      if (i === 1) patch(d.key, { remindAt: null, repeatRule: 'none', preRemindMin: null, timeAsked: true });
    });
  };

  const editing = drafts.find((d) => d.key === timeFor);

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { paddingTop: Spacing.lg }]}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <AppText color="textSecondary">{t.common.cancel}</AppText>
        </Pressable>
        <AppText variant="bodyStrong">{t.ai.reviewTitle}</AppText>
        <Pressable onPress={save} disabled={count === 0 || saving} hitSlop={10}>
          <AppText variant="bodyStrong" color={count > 0 ? 'accent' : 'textSecondary'}>
            {t.ai.addAll(count)}
          </AppText>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
        {initial?.photoUri ? (
          <View style={[styles.heard, styles.fromPhoto, { backgroundColor: theme.surfaceMuted }]}>
            <Image source={{ uri: initial.photoUri }} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors />
            <AppText variant="caption" color="textSecondary" style={styles.flex}>
              {t.aiPhoto.found}
            </AppText>
          </View>
        ) : null}
        {initial?.transcript ? (
          <View style={[styles.heard, { backgroundColor: theme.surfaceMuted }]}>
            <Icon name="waveform" size={13} color="textSecondary" />
            <AppText variant="caption" color="textSecondary" style={styles.flex}>
              {t.ai.heard}: {initial.transcript}
            </AppText>
          </View>
        ) : null}

        {drafts.map((d) => {
          const list = lists.find((l) => l.id === d.list);
          return (
            <View key={d.key} style={[styles.card, { backgroundColor: theme.surface, opacity: d.include ? 1 : 0.45 }]}>
              <View style={styles.row}>
                <Pressable
                  onPress={() => patch(d.key, { include: !d.include })}
                  hitSlop={8}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: d.include }}>
                  <Icon name={d.include ? 'checkmark.circle.fill' : 'circle'} size={24} color={d.include ? 'accent' : 'textSecondary'} />
                </Pressable>
                <TextInput
                  value={d.title}
                  onChangeText={(v) => patch(d.key, { title: v })}
                  style={[styles.title, { color: theme.text }]}
                  multiline
                />
                <Pressable onPress={() => patch(d.key, { important: !d.important })} hitSlop={8} accessibilityLabel={t.task.important}>
                  <Icon name={d.important ? 'flag.fill' : 'flag'} size={18} color={d.important ? 'danger' : 'textSecondary'} />
                </Pressable>
              </View>

              <View style={styles.meta}>
                <Pressable onPress={() => pickTime(d)} style={[styles.pill, { backgroundColor: theme.surfaceMuted }]}>
                  <Icon name={d.repeatRule !== 'none' ? 'repeat' : 'bell.fill'} size={12} color={d.remindAt ? 'accent' : 'textSecondary'} />
                  <AppText variant="caption" color={d.remindAt ? 'accent' : 'textSecondary'}>
                    {d.remindAt ? (d.timeOfDayKnown ? formatWhen(d.remindAt) : `${formatDayHeader(d.remindAt, openedAt)} · ${t.ai.timeNotSaid}`) : t.ai.noTime}
                    {d.remindAt && d.repeatRule !== 'none' ? ` · ${repeatLabel(d.repeatRule).toLowerCase()}` : ''}
                  </AppText>
                </Pressable>
                <Pressable onPress={() => pickList(d)} style={[styles.pill, { backgroundColor: theme.surfaceMuted }]}>
                  <View style={[styles.dot, { backgroundColor: list?.color ?? theme.textSecondary }]} />
                  <AppText variant="caption">{list?.name ?? d.list}</AppText>
                </Pressable>
                <Pressable onPress={() => attach(d)} style={[styles.pill, { backgroundColor: theme.surfaceMuted }]} accessibilityLabel={t.photos.attach}>
                  <Icon name="paperclip" size={12} color={d.attachments.length ? 'accent' : 'textSecondary'} />
                  <AppText variant="caption" color={d.attachments.length ? 'accent' : 'textSecondary'}>
                    {d.attachments.length ? `${t.photos.attach} · ${d.attachments.length}` : t.photos.attach}
                  </AppText>
                </Pressable>
                {d.remindAt && d.preRemindMin ? (
                  <View style={[styles.pill, { backgroundColor: theme.surfaceMuted }]}>
                    <Icon name="clock.badge" size={12} color="textSecondary" />
                    <AppText variant="caption" color="textSecondary">
                      {preRemindLabel(d.preRemindMin)}
                    </AppText>
                  </View>
                ) : null}
              </View>

              {d.attachments.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.files}>
                  {d.attachments.map((f, i) => (
                    <View key={`${f.uri}_${i}`}>
                      {isImageMime(f.mime) ? (
                        <Image source={{ uri: f.uri }} style={[styles.thumb, { backgroundColor: theme.surfaceMuted }]} contentFit="cover" />
                      ) : (
                        <View style={[styles.thumb, styles.fileThumb, { backgroundColor: theme.surfaceMuted }]}>
                          <Icon name="doc.fill" size={20} color="accent" />
                          <AppText variant="caption" numberOfLines={2} style={styles.fileName}>
                            {f.name}
                          </AppText>
                        </View>
                      )}
                      <Pressable
                        onPress={() => patch(d.key, { attachments: d.attachments.filter((_, j) => j !== i) })}
                        hitSlop={8}
                        style={styles.unattach}
                        accessibilityLabel={t.common.delete}>
                        <Icon name="xmark.circle.fill" size={20} color="textSecondary" />
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
              ) : null}
              {d.duplicateOf ? (
                <Pressable
                  onPress={() => patch(d.key, { include: !d.include })}
                  style={[styles.twin, { backgroundColor: theme.surfaceMuted }]}
                  accessibilityRole="button">
                  <Icon name="doc.on.clipboard" size={13} color="textSecondary" />
                  <AppText variant="caption" color="textSecondary" style={styles.flex}>
                    {t.ai.duplicate(d.duplicateOf)}
                    {d.include ? '' : ` ${t.ai.duplicateAdd}`}
                  </AppText>
                </Pressable>
              ) : null}
              {d.notes ? (
                <AppText variant="caption" color="textSecondary">
                  {d.notes}
                </AppText>
              ) : null}
              {d.checklist.map((item, i) => (
                <View key={i} style={styles.item}>
                  <Icon name="circle" size={12} color="textSecondary" />
                  <AppText style={styles.flex}>{item}</AppText>
                </View>
              ))}
            </View>
          );
        })}
      </ScrollView>

      <DateTimeSheet visible={customPick != null} initial={customPick ?? tomorrow9} onCancel={() => closeCustom(null)} onConfirm={closeCustom} />
      <DateTimeSheet
        visible={editing != null}
        initial={editing?.remindAt ?? tomorrow9}
        onCancel={() => setTimeFor(null)}
        onConfirm={(ts) => {
          if (editing) patch(editing.key, { remindAt: ts, timeAsked: true, timeOfDayKnown: true });
          setTimeFor(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md },
  content: { paddingHorizontal: Spacing.lg, gap: Spacing.md },
  heard: { flexDirection: 'row', gap: 6, padding: Spacing.md, borderRadius: Radius.md },
  fromPhoto: { alignItems: 'center', gap: Spacing.md },
  card: { borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  title: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', paddingTop: 1 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingLeft: 32 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: Radius.pill },
  dot: { width: 8, height: 8, borderRadius: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingLeft: 32 },
  files: { gap: Spacing.sm, paddingLeft: 32, paddingTop: 6, paddingRight: 6 },
  thumb: { width: 64, height: 64, borderRadius: Radius.sm },
  fileThumb: { alignItems: 'center', justifyContent: 'center', gap: 2, padding: 4 },
  fileName: { fontSize: 10, lineHeight: 12, textAlign: 'center' },
  unattach: { position: 'absolute', top: -6, right: -6 },
  twin: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 32, paddingHorizontal: 9, paddingVertical: 6, borderRadius: Radius.md },
  flex: { flex: 1 },
});

/** A draft seen as a task, for the time-clash check against the rest of the batch. */
function asTask(d: DraftTask): Task {
  return { id: d.key, title: d.title, remindAt: d.remindAt, repeatRule: d.repeatRule, doneAt: null } as Task;
}
