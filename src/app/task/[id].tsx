import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";

import { AppText } from "@/components/app-text";
import { Chip } from "@/components/chip";
import { Countdown } from "@/components/countdown";
import { ListPicker } from "@/components/list-picker";
import { RepeatPicker } from "@/components/repeat-picker";
import { DateTimeSheet } from "@/components/date-time-sheet";
import { Icon } from "@/components/icon";
import { KeyboardBar } from "@/components/keyboard-bar";
import { SmartActions } from "@/components/smart-actions";
import { TaskChecklist } from "@/components/task-checklist";
import { ChecklistTools } from "@/components/task-checklist-tools";
import { TaskPhotos } from "@/components/task-photos";
import { Radius, Spacing } from "@/constants/theme";
import { TIME_PRESETS } from "@/features/quick-add/presets";
import { useLiveQuery } from "@/features/tasks/hooks";
import {
  completeWithUndo,
  deleteWithUndo,
  reopenWithUndo,
  skipWithUndo,
} from "@/features/tasks/actions";
import { occurrencesAfter } from "@/features/tasks/recurrence";
import { getTask, updateTask } from "@/features/tasks/repository";
import { preRemindOptions, type RepeatRule } from "@/features/tasks/types";
import { useTheme } from "@/hooks/use-theme";
import { useT } from "@/i18n";
import { addDays, atTime, formatWhen } from "@/lib/dates";

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const t = useT();
  const task = useLiveQuery(useCallback(() => getTask(id), [id]));
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [pickerFrom, setPickerFrom] = useState<number | null>(null);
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
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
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
            style={[styles.title, { color: theme.text }]}
            multiline
            submitBehavior="blurAndSubmit"
          />
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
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

        <View
          style={styles.below}
          onStartShouldSetResponderCapture={dismissOnTouch}
        >
        <SmartActions text={`${title}\n${notes}`} />

        <Section title={t.task.reminder}>
          <Pressable
            onPress={() => {
              const now = Date.now();
              setPickerFrom(
                task.remindAt && task.remindAt > now
                  ? task.remindAt
                  : atTime(addDays(now, 1), 9).getTime(),
              );
            }}
            style={({ pressed }) => [
              styles.whenRow,
              { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Icon
              name="bell.fill"
              size={18}
              color={task.remindAt ? "accent" : "textSecondary"}
            />
            <View style={styles.flex}>
              <AppText color={task.remindAt ? "text" : "textSecondary"}>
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
                <Icon
                  name="xmark.circle.fill"
                  size={20}
                  color="textSecondary"
                />
              </Pressable>
            ) : (
              <Icon name="chevron.right" size={14} color="textSecondary" />
            )}
          </Pressable>
          <View style={styles.chips}>
            {TIME_PRESETS.map((p) => (
              <Chip
                key={p.key}
                label={p.label}
                onPress={() => setTime(p.resolve(Date.now()))}
              />
            ))}
          </View>
        </Section>

        {task.remindAt ? (
          <Section title={t.task.preRemind}>
            <View style={styles.chips}>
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
            </View>
          </Section>
        ) : null}

        {task.remindAt ? (
          <>
            <Section title={t.task.repeat}>
              <RepeatPicker
                value={task.repeatRule}
                anchor={task.remindAt}
                onChange={(r) => updateTask(task.id, { repeatRule: r })}
              />
            </Section>
            <Section title={t.nag.section}>
              <View style={styles.chips}>
                {NAG_OPTIONS.map((m) => (
                  <Chip
                    key={m}
                    icon={m ? "bell.badge.fill" : undefined}
                    label={m ? t.nag.every(m) : t.nag.off}
                    selected={(task.nagMin ?? 0) === m}
                    onPress={() => updateTask(task.id, { nagMin: m || null })}
                  />
                ))}
              </View>
              <AppText variant="caption" color="textSecondary">
                {t.nag.hint}
              </AppText>
            </Section>
          </>
        ) : null}

        <Section title={t.task.listAndPriority}>
          <View style={styles.chips}>
            <Chip
              icon="flag.fill"
              label={t.task.important}
              selected={task.priority > 0}
              onPress={() => {
                Haptics.selectionAsync();
                updateTask(task.id, { priority: task.priority > 0 ? 0 : 1 });
              }}
            />
          </View>
          <ListPicker
            wrap
            value={task.list}
            onChange={(l) => updateTask(task.id, { list: l })}
          />
        </Section>

        <Section
          title={
            task.checklistTotal
              ? t.task.checklistProgress(
                  task.checklistDone,
                  task.checklistTotal,
                )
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

        <Section title={t.task.photos}>
          <TaskPhotos taskId={task.id} />
        </Section>

        <View style={styles.actions}>
          <Pressable
            onPress={async () => {
              Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Success,
              );
              if (done) await reopenWithUndo(task.id);
              else {
                if (task.repeatRule === "none") router.back();
                await completeWithUndo(task.id);
              }
            }}
            style={({ pressed }) => [
              styles.primary,
              {
                backgroundColor: done ? theme.surfaceMuted : theme.success,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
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
                { backgroundColor: theme.surfaceMuted, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <AppText variant="bodyStrong">{t.task.skipOccurrence}</AppText>
            </Pressable>
          ) : null}
          <Pressable onPress={onDelete} style={styles.danger} hitSlop={6}>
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
        onConfirm={(ts) => {
          setPickerFrom(null);
          setTime(ts);
        }}
      />
    </>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <AppText
        variant="section"
        color="textSecondary"
        style={styles.sectionTitle}
      >
        {title}
      </AppText>
      {children}
    </View>
  );
}

const KEYBOARD_BAR = "task-keyboard-bar";

const styles = StyleSheet.create({
  below: { gap: Spacing.lg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: Spacing.lg, paddingBottom: 60, gap: Spacing.lg },
  card: { borderRadius: Radius.md, paddingHorizontal: Spacing.lg },
  title: { fontSize: 20, fontWeight: "600", paddingVertical: Spacing.md },
  divider: { height: StyleSheet.hairlineWidth },
  notes: {
    fontSize: 16,
    minHeight: 90,
    paddingVertical: Spacing.md,
    textAlignVertical: "top",
  },
  section: { gap: Spacing.sm },
  sectionTitle: { paddingHorizontal: Spacing.xs },
  whenRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    padding: Spacing.lg,
    borderRadius: Radius.md,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  flex: { flex: 1 },
  actions: { gap: Spacing.md, marginTop: Spacing.sm },
  primary: {
    alignItems: "center",
    padding: Spacing.lg,
    borderRadius: Radius.md,
  },
  danger: { alignItems: "center", padding: Spacing.sm },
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
