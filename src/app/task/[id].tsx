import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";

import { AppText } from "@/components/app-text";
import { Chip } from "@/components/chip";
import { Countdown } from "@/components/countdown";
import { ListPicker } from "@/components/list-picker";
import { RepeatPicker } from "@/components/repeat-picker";
import { DateTimeSheet } from "@/components/date-time-sheet";
import { Icon } from "@/components/icon";
import { KeyboardBar } from "@/components/keyboard-bar";
import { OptionRow, OptionSeparator } from "@/components/option-row";
import { AskDaily } from "@/components/ask-daily";
import { SmartActions } from "@/components/smart-actions";
import { TaskChecklist } from "@/components/task-checklist";
import { ChecklistTools } from "@/components/task-checklist-tools";
import { TaskPhotos } from "@/components/task-photos";
import { Radius, Spacing } from "@/constants/theme";
import { useLists } from "@/features/lists/hooks";
import { TIME_PRESETS } from "@/features/quick-add/presets";
import { confirmFreeTime } from "@/features/tasks/ask";
import { useLiveQuery } from "@/features/tasks/hooks";
import {
  completeWithUndo,
  deleteWithUndo,
  reopenWithUndo,
  skipWithUndo,
} from "@/features/tasks/actions";
import { occurrencesAfter } from "@/features/tasks/recurrence";
import { getTask, updateTask } from "@/features/tasks/repository";
import {
  preRemindLabel,
  preRemindOptions,
  repeatLabel,
  type RepeatRule,
} from "@/features/tasks/types";
import { useTheme } from "@/hooks/use-theme";
import { useT } from "@/i18n";
import { addDays, atTime, formatWhen } from "@/lib/dates";

import { playSound } from '@/features/sounds/sounds';

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const t = useT();
  const task = useLiveQuery(useCallback(() => getTask(id), [id]));
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [pickerFrom, setPickerFrom] = useState<number | null>(null);
  /** The one settings row that is unfolded. */
  const [open, setOpen] = useState<Row | null>(null);
  const lists = useLists();
  const loadedId = useRef<string | null>(null);
  /** True while the title or notes field has the keyboard. */
  const editing = useRef(false);
  /** Any touch below the text fields closes their keyboard, and the touch still works. */
  const dismissOnTouch = () => {
    if (editing.current) Keyboard.dismiss();
    return false;
  };

  // Seed local text state once per task (then the inputs own it; saved on blur).
  useEffect(() => {
    if (task && loadedId.current !== task.id) {
      loadedId.current = task.id;
      setTitle(task.title);
      setNotes(task.notes);
    }
  }, [task]);

  // Autosave while typing (also covers closing the sheet without blurring the field).
  const taskTitle = task?.title;
  const taskNotes = task?.notes;
  useEffect(() => {
    if (loadedId.current !== id) return;
    const t = setTimeout(() => {
      if (title.trim() && title.trim() !== taskTitle)
        updateTask(id, { title: title.trim() });
      if (notes !== taskNotes) updateTask(id, { notes });
    }, 500);
    return () => clearTimeout(t);
  }, [id, title, notes, taskTitle, taskNotes]);

  if (task === undefined) return null;
  if (task === null) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <AppText color="textSecondary">{t.task.notFound}</AppText>
      </View>
    );
  }

  const done = task.doneAt != null;
  const nextFire = done
    ? null
    : nextFireOf(task.remindAt, task.repeatRule, task.snoozeAt);
  const saveTitle = () =>
    title.trim() &&
    title.trim() !== task.title &&
    updateTask(task.id, { title: title.trim() });
  const saveNotes = () =>
    notes !== task.notes && updateTask(task.id, { notes });
  const setTime = (remindAt: number | null) => {
    Haptics.selectionAsync();
    updateTask(task.id, {
      remindAt,
      ...(remindAt == null ? { repeatRule: "none" as RepeatRule } : {}),
    });
  };

  const toggle = (row: Row) => {
    Haptics.selectionAsync();
    Keyboard.dismiss();
    setOpen(open === row ? null : row);
  };
  const openPicker = () => {
    const now = Date.now();
    setPickerFrom(
      task.remindAt && task.remindAt > now
        ? task.remindAt
        : atTime(addDays(now, 1), 9).getTime(),
    );
  };
  const listName = lists.find((l) => l.id === task.list)?.name ?? "";
  const nag = task.nagMin ?? 0;
  const checkDone = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (done) await reopenWithUndo(task.id);
    else {
      playSound('task-done');
      if (task.repeatRule === "none") router.back();
      await completeWithUndo(task.id);
    }
  };

  const onDelete = () =>
    Alert.alert(t.task.deleteConfirm, task.title, [
      { text: t.common.cancel, style: "cancel" },
      {
        text: t.common.delete,
        style: "destructive",
        onPress: async () => {
          router.back();
          await deleteWithUndo(task.id);
        },
      },
    ]);

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.back()} hitSlop={10}>
              <AppText variant="bodyStrong" color="accent">
                {t.common.done}
              </AppText>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: theme.background }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
      >
        {/* Title and notes, with the check circle in front: the task itself, first. */}
        <View style={[styles.card, styles.head, { backgroundColor: theme.surface }]}>
          <Pressable
            onPress={checkDone}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={done ? t.task.reopen : t.task.complete}
            style={styles.check}
          >
            <Icon
              name={done ? "checkmark.circle.fill" : "circle"}
              size={28}
              color={done ? "success" : "textSecondary"}
            />
          </Pressable>
          <View style={styles.flex}>
            <TextInput
              inputAccessoryViewID={KEYBOARD_BAR}
              value={title}
              onChangeText={setTitle}
              onFocus={() => (editing.current = true)}
              onBlur={() => {
                editing.current = false;
                saveTitle();
              }}
              placeholder={t.task.namePlaceholder}
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.title,
                { color: done ? theme.textSecondary : theme.text },
                done && styles.titleDone,
              ]}
              multiline
              submitBehavior="blurAndSubmit"
            />
            <TextInput
              inputAccessoryViewID={KEYBOARD_BAR}
              value={notes}
              onChangeText={setNotes}
              onFocus={() => (editing.current = true)}
              onBlur={() => {
                editing.current = false;
                saveNotes();
              }}
              placeholder={t.task.notesPlaceholder}
              placeholderTextColor={theme.textSecondary}
              style={[styles.notes, { color: theme.text }]}
              multiline
            />
          </View>
        </View>

        <View
          style={styles.below}
          onStartShouldSetResponderCapture={dismissOnTouch}
        >
          <SmartActions text={`${title}\n${notes}`} />

          {/* Reminder: the main fact about a task, as its own card. */}
          <View style={[styles.card, styles.when, { backgroundColor: theme.surface }]}>
            {task.remindAt ? (
              <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
                <Defs>
                  <RadialGradient id="whenGlow" cx="0%" cy="0%" r="80%">
                    <Stop offset="0" stopColor={theme.accent} stopOpacity={0.16} />
                    <Stop offset="1" stopColor={theme.accent} stopOpacity={0} />
                  </RadialGradient>
                </Defs>
                <Rect width="100%" height="100%" fill="url(#whenGlow)" />
              </Svg>
            ) : null}
            <Pressable
              onPress={openPicker}
              style={({ pressed }) => [styles.whenRow, { opacity: pressed ? 0.7 : 1 }]}
            >
              <View
                style={[
                  styles.whenIcon,
                  { backgroundColor: task.remindAt ? theme.accent : theme.surfaceMuted },
                ]}
              >
                <Icon
                  name="bell.fill"
                  size={17}
                  color={task.remindAt ? "accentText" : "textSecondary"}
                />
              </View>
              <View style={styles.flex}>
                <AppText variant="caption" color="textSecondary">
                  {t.task.reminder}
                </AppText>
                <AppText
                  variant="bodyStrong"
                  style={styles.whenText}
                  color={task.remindAt ? "text" : "textSecondary"}
                >
                  {task.remindAt ? formatWhen(task.remindAt) : t.task.notSet}
                </AppText>
                {nextFire ? (
                  <Countdown to={nextFire} variant="caption" color="accent" />
                ) : null}
              </View>
              {task.remindAt ? (
                <Pressable
                  onPress={() => setTime(null)}
                  hitSlop={10}
                  accessibilityLabel={t.task.removeReminder}
                >
                  <Icon name="xmark.circle.fill" size={22} color="textSecondary" />
                </Pressable>
              ) : (
                <Icon name="chevron.right" size={14} color="textSecondary" />
              )}
            </Pressable>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.presets}
            >
              {TIME_PRESETS.map((p) => (
                <Chip
                  key={p.key}
                  label={p.label}
                  onPress={async () => {
                    const at = p.resolve(Date.now());
                    if (await confirmFreeTime(at, task.id)) setTime(at);
                  }}
                />
              ))}
            </ScrollView>
          </View>

          {/* Everything else folds into one group: a row each, opened on demand. */}
          <View style={[styles.group, { backgroundColor: theme.surface }]}>
            {task.remindAt ? (
              <>
                <OptionRow
                  icon="clock.badge"
                  title={t.task.preRemind}
                  value={task.preRemindMin != null ? preRemindLabel(task.preRemindMin) : t.nag.off}
                  accent={task.preRemindMin != null}
                  open={open === "pre"}
                  onPress={() => toggle("pre")}
                >
                  {preRemindOptions().map((o) => (
                    <Chip
                      key={o.label}
                      label={o.label}
                      selected={task.preRemindMin === o.min}
                      onPress={() => {
                        Haptics.selectionAsync();
                        updateTask(task.id, { preRemindMin: o.min });
                      }}
                    />
                  ))}
                </OptionRow>
                <OptionSeparator />
                <OptionRow
                  icon="repeat"
                  title={t.task.repeat}
                  value={task.repeatRule !== "none" ? repeatLabel(task.repeatRule) : t.nag.off}
                  accent={task.repeatRule !== "none"}
                  open={open === "repeat"}
                  onPress={() => toggle("repeat")}
                  wrap={false}
                >
                  <RepeatPicker
                    value={task.repeatRule}
                    anchor={task.remindAt}
                    onChange={(r) => updateTask(task.id, { repeatRule: r })}
                  />
                </OptionRow>
                <OptionSeparator />
                <OptionRow
                  icon="bell.badge"
                  title={t.nag.section}
                  value={nag ? t.nag.every(nag) : t.nag.off}
                  accent={nag > 0}
                  open={open === "nag"}
                  onPress={() => toggle("nag")}
                  wrap={false}
                >
                  <View style={styles.chips}>
                    {NAG_OPTIONS.map((m) => (
                      <Chip
                        key={m}
                        label={m ? t.nag.every(m) : t.nag.off}
                        selected={nag === m}
                        onPress={() => updateTask(task.id, { nagMin: m || null })}
                      />
                    ))}
                  </View>
                  <AppText variant="caption" color="textSecondary">
                    {t.nag.hint}
                  </AppText>
                </OptionRow>
                <OptionSeparator />
              </>
            ) : null}
            <OptionRow
              icon="folder"
              title={t.addGroups.list}
              value={listName}
              open={open === "list"}
              onPress={() => toggle("list")}
              wrap={false}
            >
              <ListPicker
                wrap
                value={task.list}
                onChange={(l) => updateTask(task.id, { list: l })}
              />
            </OptionRow>
            <OptionSeparator />
            <View style={styles.switchRow}>
              <Icon name="flag" size={17} color={task.priority > 0 ? "warning" : "textSecondary"} />
              <AppText style={styles.flex}>{t.task.important}</AppText>
              <Switch
                value={task.priority > 0}
                onValueChange={(v) => {
                  Haptics.selectionAsync();
                  updateTask(task.id, { priority: v ? 1 : 0 });
                }}
              />
            </View>
          </View>

          <Section
            icon="checklist"
            title={
              task.checklistTotal
                ? t.task.checklistProgress(task.checklistDone, task.checklistTotal)
                : t.task.checklist
            }
          >
            <TaskChecklist taskId={task.id} />
            <ChecklistTools
              taskId={task.id}
              taskTitle={task.title}
              hasItems={task.checklistTotal > 0}
            />
          </Section>

          <Section icon="paperclip" title={t.task.photos}>
            <TaskPhotos taskId={task.id} />
          </Section>

          {!done ? <AskDaily title={task.title} /> : null}

          <View style={styles.actions}>
            <Pressable
              onPress={checkDone}
              style={({ pressed }) => [
                styles.primary,
                {
                  backgroundColor: done ? theme.surface : theme.success,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Icon
                name={done ? "arrow.uturn.backward" : "checkmark"}
                size={17}
                color={done ? "text" : "accentText"}
              />
              <AppText variant="bodyStrong" color={done ? "text" : "accentText"}>
                {done
                  ? t.task.reopen
                  : task.repeatRule !== "none"
                    ? t.task.completeRepeating
                    : t.task.complete}
              </AppText>
            </Pressable>
            {!done && task.repeatRule !== "none" && task.remindAt != null ? (
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync();
                  void skipWithUndo(task.id);
                }}
                style={({ pressed }) => [
                  styles.primary,
                  { backgroundColor: theme.surface, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Icon name="forward.end" size={16} color="text" />
                <AppText variant="bodyStrong">{t.task.skipOccurrence}</AppText>
              </Pressable>
            ) : null}
            <Pressable onPress={onDelete} style={styles.danger} hitSlop={6}>
              <Icon name="trash" size={14} color="danger" />
              <AppText color="danger">{t.task.deleteTask}</AppText>
            </Pressable>
          </View>
        </View>
      </ScrollView>
      <KeyboardBar id={KEYBOARD_BAR} />

      <DateTimeSheet
        visible={pickerFrom != null}
        initial={pickerFrom ?? 0}
        onCancel={() => setPickerFrom(null)}
        onConfirm={async (ts) => {
          setPickerFrom(null);
          // Another task at the same time (or within half an hour): ask before moving this one there.
          if (ts !== task.remindAt && !(await confirmFreeTime(ts, task.id))) return;
          setTime(ts);
        }}
      />
    </>
  );
}

type Row = "pre" | "repeat" | "nag" | "list";

/** A titled card: checklist, attachments. */
function Section({
  icon,
  title,
  children,
}: {
  icon: Parameters<typeof Icon>[0]["name"];
  title: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.card, styles.section, { backgroundColor: theme.surface }]}>
      <View style={styles.sectionTitle}>
        <Icon name={icon} size={15} color="textSecondary" />
        <AppText variant="section" color="textSecondary">
          {title}
        </AppText>
      </View>
      {children}
    </View>
  );
}

const KEYBOARD_BAR = "task-keyboard-bar";

const styles = StyleSheet.create({
  below: { gap: Spacing.md },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: Spacing.lg, paddingBottom: 60, gap: Spacing.md },
  card: { borderRadius: Radius.lg, overflow: "hidden" },
  head: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingTop: Spacing.md },
  check: { paddingTop: 10 },
  title: { fontSize: 21, lineHeight: 27, fontWeight: "700", paddingVertical: Spacing.sm },
  titleDone: { textDecorationLine: "line-through" },
  notes: {
    fontSize: 16,
    lineHeight: 22,
    minHeight: 64,
    paddingTop: 0,
    paddingBottom: Spacing.lg,
    textAlignVertical: "top",
  },
  when: { paddingBottom: Spacing.md },
  whenRow: { flexDirection: "row", alignItems: "center", gap: Spacing.md, padding: Spacing.lg, paddingBottom: Spacing.md },
  whenIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  whenText: { fontSize: 18 },
  presets: { gap: Spacing.sm, paddingHorizontal: Spacing.lg },
  group: { borderRadius: Radius.lg, overflow: "hidden" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: Spacing.md, paddingHorizontal: Spacing.lg, minHeight: 52 },
  section: { padding: Spacing.lg, gap: Spacing.md },
  sectionTitle: { flexDirection: "row", alignItems: "center", gap: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  flex: { flex: 1 },
  actions: { gap: Spacing.sm, marginTop: Spacing.sm },
  primary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    minHeight: 54,
    borderRadius: Radius.lg,
  },
  danger: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, padding: Spacing.md },
});

const NAG_OPTIONS = [0, 5, 10, 30];

/** Nearest future fire (snooze or next occurrence) for the countdown, or null. */
function nextFireOf(
  remindAt: number | null,
  rule: RepeatRule,
  snoozeAt: number | null,
): number | null {
  const now = Date.now();
  const candidates: number[] = [];
  if (remindAt != null)
    candidates.push(...occurrencesAfter(remindAt, rule, now, 1));
  if (snoozeAt != null && snoozeAt > now) candidates.push(snoozeAt);
  return candidates.length ? Math.min(...candidates) : null;
}
