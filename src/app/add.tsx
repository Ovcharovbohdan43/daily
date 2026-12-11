import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { Alert, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Chip } from '@/components/chip';
import { DateTimeSheet } from '@/components/date-time-sheet';
import { Icon } from '@/components/icon';
import { KeyboardBar } from '@/components/keyboard-bar';
import { ListPicker } from '@/components/list-picker';
import { VoiceCapture, type VoiceCaptureHandle } from '@/components/voice-capture';
import { Radius, Spacing } from '@/constants/theme';
import { getAccount } from '@/features/account/session';
import { useLists } from '@/features/lists/hooks';
import { AiError, parseWithAi } from '@/features/ai/client';
import { setPendingDrafts } from '@/features/ai/store';
import { matchListTag, parseQuickInput, type ParsedInput } from '@/features/quick-add/parse';
import { TIME_PRESETS } from '@/features/quick-add/presets';
import { createTask } from '@/features/tasks/repository';
import { askPreRemind, askTime, askTimeOfDay, CANCELLED } from '@/features/tasks/ask';
import { preRemindLabel, repeatLabel, type RepeatRule, type TaskList } from '@/features/tasks/types';
import { pickTemplate } from '@/features/templates/pick';
import { applyTemplate, type Template } from '@/features/templates/repository';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import { addDays, atTime, formatWhen, MINUTE } from '@/lib/dates';

/** A time picked by hand (chip or calendar) beats whatever was parsed from the text. */
interface ManualTime {
  key: string;
  at: number;
}

/**
 * Quick add: type or dictate «позвонить Ивану завтра в 15» → Save.
 * If the task has a time, one native sheet asks when reminders should start.
 */
export default function AddScreen() {
  const theme = useTheme();
  const t = useT();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ParsedInput | null>(null);
  const [manual, setManual] = useState<ManualTime | null>(null);
  const params = useLocalSearchParams<{ list?: string; voice?: string }>();
  const voiceMode = params.voice === '1';
  const voice = useRef<VoiceCaptureHandle>(null);
  const [pickedList, setList] = useState<TaskList>(params.list ?? 'inbox');
  /** True once the list was chosen by hand: then «#тег» in the text no longer moves the task. */
  const [listTouched, setListTouched] = useState(false);
  const lists = useLists();
  const tagList = parsed?.listTag ? matchListTag(parsed.listTag, lists) : null;
  const list = !listTouched && tagList ? tagList.id : pickedList;
  /** Manual override of the flag; null = follow the text («срочно», «!!»). */
  const [flagOverride, setFlagOverride] = useState<boolean | null>(null);
  const [pickerFrom, setPickerFrom] = useState<number | null>(null);
  const [template, setTemplate] = useState<Template | null>(null);
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  /** Speech or typed text → server → review screen. Falls back to the on-phone parser. */
  /** AI runs on our server, which needs an account: offer sign-in before recording, not after. */
  const askSignIn = () => {
    const a = tr().account;
    Alert.alert(a.signInRequired, a.signInRequiredBody, [
      { text: tr().common.cancel, style: 'cancel' },
      { text: a.signIn, onPress: () => router.push('/account') },
    ]);
  };
  const signedIn = () => {
    if (getAccount().status === 'signedIn') return true;
    askSignIn();
    return false;
  };

  const runAi = async (input: { audioUri?: string; text?: string }) => {
    if (!signedIn()) return;
    setAiBusy(true);
    try {
      const { transcript, drafts } = await parseWithAi(input, { defaultList: list });
      if (drafts.length === 0) {
        if (transcript) onChange(transcript);
        showToast(tr().ai.noTasks);
        return;
      }
      setPendingDrafts({ transcript, drafts });
      router.replace('/ai-review');
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('failed');
      if (err.transcript) onChange(err.transcript);
      const t = tr().ai;
      if (err.code === 'not_configured') Alert.alert(t.notConfigured, t.notConfiguredHint);
      else if (err.code === 'signin_required') askSignIn();
      else if (err.code === 'unauthorized') Alert.alert(t.failed, t.unauthorized);
      else if (err.code === 'offline') Alert.alert(t.offline, input.text ? t.offlineHint : undefined);
      else Alert.alert(t.failed, [err.transcript ? t.failedHint : '', err.detail].filter(Boolean).join('\n\n') || undefined);
    } finally {
      setAiBusy(false);
    }
  };

  const fromText = !manual && parsed?.remindAt != null;
  const remindAt = manual?.at ?? parsed?.remindAt ?? null;
  const repeatRule: RepeatRule = fromText ? parsed!.repeatRule : 'none';
  // The parser already returns the raw text when it found nothing; a hand-picked time keeps the words as typed.
  const finalTitle = parsed && (fromText || parsed.remindAt == null) ? parsed.title : text.trim();
  const textPre = fromText ? parsed!.preRemindMin : null;
  const important = flagOverride ?? parsed?.important ?? false;
  const canSave = text.trim().length > 0 && !saving;

  const onChange = (value: string) => {
    setText(value);
    setParsed(value.trim() ? parseQuickInput(value) : null);
  };

  const create = async (preRemindMin: number | null, at: number | null = remindAt) => {
    setSaving(true);
    try {
      const task = await createTask({ title: finalTitle, remindAt: at, repeatRule, list, priority: important ? 1 : 0, preRemindMin });
      if (template) await applyTemplate(task.id, template);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!canSave) return;
    // Neither a date nor a time: ask instead of saving a task that will never remind.
    if (remindAt == null) {
      const picked = await askTime(finalTitle, async () => {
        // «Выбрать дату и время» opens the regular picker; saving continues with the next tap on «Сохранить».
        setTimeout(() => setPickerFrom(atTime(addDays(Date.now(), 1), 9).getTime()), 350);
        return null;
      });
      if (picked === CANCELLED) return;
      if (picked == null) return void create(null); // «Без напоминания»
      await new Promise((r) => setTimeout(r, 350)); // let the first sheet close
      const pre = await askPreRemind(picked);
      if (pre === CANCELLED) return;
      return void create(pre, picked);
    }
    let at = remindAt;
    // «через три дня» gives a date only: ask the time instead of silently using 09:00.
    if (fromText && !parsed!.timeExplicit) {
      const picked = await askTimeOfDay(remindAt, finalTitle, async (initial) => {
        // «Выбрать время» opens the regular picker; saving continues with the next tap on «Сохранить».
        setTimeout(() => setPickerFrom(initial), 350);
        return null;
      });
      if (picked === CANCELLED) return;
      at = picked;
      await new Promise((r) => setTimeout(r, 350)); // let the first sheet close
    }
    // «напомни за час» in the text answers the question already (if that moment is still ahead).
    if (textPre != null && at - textPre * MINUTE > Date.now()) return void create(textPre, at);
    const pre = await askPreRemind(at);
    if (pre === CANCELLED) return; // stay in the editor
    void create(pre, at);
  };

  const pickPreset = (key: string, at: number) => {
    Haptics.selectionAsync();
    setManual(manual?.key === key ? null : { key, at });
  };

  /** Chips in the body close the keyboard so the result (and the rest of the form) is visible. */
  const dismissThen = (fn: () => void) => {
    Keyboard.dismiss();
    fn();
  };
  const openPicker = () => setPickerFrom(remindAt ?? atTime(addDays(Date.now(), 1), 9).getTime());

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <AppText color="textSecondary">{t.common.cancel}</AppText>
        </Pressable>
        <AppText variant="bodyStrong">{t.add.title}</AppText>
        <Pressable onPress={save} disabled={!canSave} hitSlop={10}>
          <AppText variant="bodyStrong" color={canSave ? 'accent' : 'textSecondary'}>
            {t.common.save}
          </AppText>
        </Pressable>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets>
        <TextInput
          autoFocus={!voiceMode}
          value={text}
          onChangeText={onChange}
          placeholder={t.add.placeholder}
          placeholderTextColor={theme.textSecondary}
          style={[styles.input, { color: theme.text }]}
          multiline
          submitBehavior="submit"
          returnKeyType="done"
          onSubmitEditing={save}
          inputAccessoryViewID={KEYBOARD_BAR}
        />

        <View style={styles.summary}>
          <View style={styles.whenRow}>
            <Icon name={repeatRule !== 'none' ? 'repeat' : 'bell.fill'} size={14} color={remindAt ? 'accent' : 'textSecondary'} />
            <AppText variant="caption" color={remindAt ? 'accent' : 'textSecondary'} style={styles.whenText}>
              {remindAt ? formatWhen(remindAt) : t.add.noReminder}
              {repeatRule !== 'none' ? ` · ${repeatLabel(repeatRule).toLowerCase()}` : ''}
              {textPre != null ? ` · ${preRemindLabel(textPre)}` : ''}
            </AppText>
            {fromText ? (
              <View style={[styles.badge, { backgroundColor: theme.surfaceMuted }]}>
                <Icon name="text.badge.checkmark" size={11} color="textSecondary" />
                <AppText variant="caption" color="textSecondary">
                  {t.add.fromText}
                </AppText>
              </View>
            ) : null}
          </View>
          {finalTitle !== text.trim() ? (
            <AppText variant="caption" color="textSecondary" numberOfLines={1}>
              {t.add.titlePreview(finalTitle)}
            </AppText>
          ) : null}
        </View>

        {/* A tap on empty space between the groups hides the keyboard. */}
        <Pressable onPress={Keyboard.dismiss} accessible={false} style={styles.groups}>
          <Group icon="bell" title={t.addGroups.when}>
            <TimeChips selected={manual?.key} onPick={(key, at) => dismissThen(() => pickPreset(key, at))} onCustom={() => dismissThen(openPicker)} />
          </Group>
          <Group icon="folder" title={t.addGroups.list}>
            <ListPicker value={list} onChange={(id) => {
                Keyboard.dismiss();
                setListTouched(true);
                setList(id);
              }} wrap />
          </Group>
          <Group icon="ellipsis.circle" title={t.addGroups.more}>
            {text.trim().length > 0 ? (
              <Chip icon="list.bullet.rectangle" label={t.ai.parse} onPress={() => dismissThen(() => runAi({ text: text.trim() }))} />
            ) : null}
            <Chip icon="flag.fill" label={t.add.important} selected={important} onPress={() => dismissThen(() => setFlagOverride(!important))} />
            <Chip
              icon="doc.on.clipboard"
              label={template ? template.name : t.add.template}
              selected={!!template}
              onPress={() =>
                dismissThen(async () => {
                  if (template) return setTemplate(null);
                  const tpl = await pickTemplate();
                  if (!tpl) return;
                  setTemplate(tpl);
                  if (!text.trim()) onChange(tpl.name);
                })
              }
            />
          </Group>
        </Pressable>
        <View style={styles.tipRow}>
          <Icon name="lightbulb" size={12} color="textSecondary" />
          <AppText variant="caption" color="textSecondary" style={styles.tip}>
            {t.add.tip}
          </AppText>
        </View>
      </ScrollView>

      <View style={styles.bottom}>
        <VoiceCapture ref={voice} centered autoStart={voiceMode} busy={aiBusy} beforeStart={signedIn} onRecorded={(uri) => runAi({ audioUri: uri })} />
      </View>

      {/* Time chips ride on top of the keyboard: a reminder can be set without closing it. */}
      <KeyboardBar id={KEYBOARD_BAR}>
        <View style={styles.barRow}>
          <Pressable
            onPress={() => voice.current?.start()}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={t.ai.micHint}
            style={({ pressed }) => [styles.barMic, { backgroundColor: theme.accent, opacity: pressed ? 0.75 : 1 }]}>
            <Icon name="mic.fill" size={16} color="accentText" />
          </Pressable>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.barChips}>
            <TimeChips selected={manual?.key} onPick={pickPreset} onCustom={() => dismissThen(openPicker)} />
          </ScrollView>
        </View>
      </KeyboardBar>

      <DateTimeSheet
        visible={pickerFrom != null}
        initial={pickerFrom ?? 0}
        onCancel={() => setPickerFrom(null)}
        onConfirm={(ts) => {
          setPickerFrom(null);
          setManual({ key: 'custom', at: ts });
        }}
      />
    </View>
  );
}

const KEYBOARD_BAR = 'add-keyboard-bar';

/** Time presets + «Выбрать». Used in the form and on the bar above the keyboard. */
function TimeChips({ selected, onPick, onCustom }: { selected?: string; onPick: (key: string, at: number) => void; onCustom: () => void }) {
  const t = useT();
  return (
    <>
      {TIME_PRESETS.map((p) => (
        <Chip key={p.key} label={p.label} selected={selected === p.key} onPress={() => onPick(p.key, p.resolve(Date.now()))} />
      ))}
      <Chip icon="calendar" label={t.presets.pick} selected={selected === 'custom'} onPress={onCustom} />
    </>
  );
}

function Group({ icon, title, children }: { icon: Parameters<typeof Icon>[0]['name']; title: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <View style={styles.groupTitle}>
        <Icon name={icon} size={12} color="textSecondary" />
        <AppText variant="section" color="textSecondary">
          {title}
        </AppText>
      </View>
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: { paddingBottom: Spacing.xl },
  groups: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, gap: Spacing.lg },
  group: { gap: Spacing.sm },
  groupTitle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: Spacing.xs },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  barChips: { gap: Spacing.sm, paddingRight: Spacing.md },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingLeft: Spacing.md },
  barMic: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.lg },
  input: { fontSize: 22, lineHeight: 28, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm, minHeight: 80, textAlignVertical: 'top' },
  summary: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm, gap: 4 },
  whenRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  whenText: { flexShrink: 1 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 1, borderRadius: Radius.sm },
  bottom: { paddingTop: Spacing.lg, paddingBottom: 56 },
  tipRow: { flexDirection: 'row', gap: 6, paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, alignItems: 'flex-start' },
  tip: { flex: 1 },
});
