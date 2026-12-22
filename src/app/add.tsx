import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View, type KeyboardEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { Chip } from '@/components/chip';
import { DateTimeSheet } from '@/components/date-time-sheet';
import { retireDumpTip } from '@/components/dump-tip';
import { Icon } from '@/components/icon';
import { KeyboardBar } from '@/components/keyboard-bar';
import { ListPicker } from '@/components/list-picker';
import { OptionRow, OptionSeparator } from '@/components/option-row';
import { PhotoButton } from '@/components/photo-button';
import { VoiceCapture, type VoiceCaptureHandle } from '@/components/voice-capture';
import { ADD_SCENE_RATIO, AddScene } from '@/constants/images';
import { Radius, Spacing } from '@/constants/theme';
import { photoAccess } from '@/features/account/photo-access';
import { offerForLimit } from '@/features/account/upsell';
import { notePhotoTrialUsed } from '@/features/account/wallet';
import { getAccount } from '@/features/account/session';
import { useLists } from '@/features/lists/hooks';
import { AiError, parsePhoto, parseWithAi } from '@/features/ai/client';
import { ensureAiConsent, ensurePhotoConsent } from '@/features/ai/consent';
import { markDuplicates } from '@/features/ai/duplicates';
import { pickTaskPhoto, type TaskPhoto } from '@/features/ai/photo';
import { setPendingDrafts } from '@/features/ai/store';
import { matchListTag, parseQuickInput, type ParsedInput } from '@/features/quick-add/parse';
import { TIME_PRESETS } from '@/features/quick-add/presets';
import { playSound } from '@/features/sounds/sounds';
import { createTask, listAllOpen } from '@/features/tasks/repository';
import { askPreRemind, askTime, askTimeOfDay, CANCELLED, confirmFreeTime } from '@/features/tasks/ask';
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
 * Layout: the input card with Daily looking up at it; time, list and extras fold into rows below.
 */
export default function AddScreen() {
  const theme = useTheme();
  const t = useT();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ParsedInput | null>(null);
  const [manual, setManual] = useState<ManualTime | null>(null);
  const params = useLocalSearchParams<{ list?: string; voice?: string; text?: string; shared?: string }>();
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
  /** A photo is being read: other words on the busy screen, and no «Отменить» for the only free one. */
  const [photoRun, setPhotoRun] = useState<'pro' | 'free' | null>(null);
  const [open, setOpen] = useState<Section | null>(null);
  const { width } = useWindowDimensions();
  const keyboardPad = useKeyboardPad();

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

  /** Bumped by «Отменить» while the server works: a late answer for an older run is ignored. */
  const aiRun = useRef(0);
  const cancelAi = () => {
    aiRun.current += 1;
    setAiBusy(false);
    setPhotoRun(null);
  };
  const runAi = async (input: { audioUri?: string; text?: string }) => {
    if (!signedIn()) return;
    if (!(await ensureAiConsent())) return;
    const run = ++aiRun.current;
    setAiBusy(true);
    try {
      const { transcript, drafts } = await parseWithAi(input, { defaultList: list });
      if (run !== aiRun.current) return;
      if (drafts.length === 0) {
        if (transcript) onChange(transcript);
        showToast(tr().ai.noTasks);
        return;
      }
      // Several tasks from one go: the «say it all at once» tip on Today is no longer news.
      if (drafts.length >= 3) retireDumpTip();
      // Said again what is already on the list: shown, but unticked.
      const open = await listAllOpen().catch(() => []);
      if (run !== aiRun.current) return;
      setPendingDrafts({ transcript, drafts: markDuplicates(drafts, open) });
      router.replace('/ai-review');
    } catch (e) {
      if (run !== aiRun.current) return;
      const err = e instanceof AiError ? e : new AiError('failed');
      if (err.transcript) onChange(err.transcript);
      const t = tr().ai;
      if (err.code === 'consent_required') return; // declined in the consent alert
      if (err.code === 'not_configured') Alert.alert(t.notConfigured, t.notConfiguredHint);
      else if (err.code === 'signin_required') askSignIn();
      else if (offerForLimit(err.code)) return;
      else if (err.code === 'daily_limit') Alert.alert(t.dailyLimit, t.dailyLimitHint);
      else if (err.code === 'unauthorized') Alert.alert(t.failed, t.unauthorized);
      else if (err.code === 'offline') Alert.alert(t.offline, input.text ? t.offlineHint : undefined);
      else Alert.alert(t.failed, [err.transcript ? t.failedHint : '', err.detail].filter(Boolean).join('\n\n') || undefined);
    } finally {
      if (run === aiRun.current) setAiBusy(false);
    }
  };

  /** Camera button: Pro, or the free plan's one photo. Everything is asked before the photo is taken. */
  const photoBusy = useRef(false);
  const addFromPhoto = async () => {
    if (photoBusy.current || aiBusy || !signedIn()) return;
    const access = photoAccess();
    Haptics.selectionAsync();
    Keyboard.dismiss();
    if (access === 'locked') return void router.push('/paywall');
    photoBusy.current = true;
    try {
      if (!(await ensurePhotoConsent())) return;
      const photo = await pickTaskPhoto(access === 'trial');
      if (!photo) return;
      // iOS drops the busy screen if it opens while the camera is still sliding away.
      await new Promise((r) => setTimeout(r, 400));
      await runPhoto(photo, access !== 'pro');
    } catch (e) {
      Alert.alert(tr().aiPhoto.openFailed, e instanceof Error ? e.message : String(e));
    } finally {
      photoBusy.current = false;
    }
  };
  const runPhoto = async (photo: TaskPhoto, free: boolean) => {
    const run = ++aiRun.current;
    setPhotoRun(free ? 'free' : 'pro');
    setAiBusy(true);
    try {
      const drafts = await parsePhoto(photo.base64, { defaultList: list });
      if (free && drafts.length) notePhotoTrialUsed();
      if (run !== aiRun.current) return;
      if (!drafts.length) return void Alert.alert(tr().aiPhoto.noTasks, tr().aiPhoto.noTasksHint);
      const openTasks = await listAllOpen().catch(() => []);
      if (run !== aiRun.current) return;
      setPendingDrafts({ transcript: '', drafts: markDuplicates(drafts, openTasks), photoUri: photo.uri });
      router.replace('/ai-review');
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('failed');
      if (err.code === 'photo_pro') notePhotoTrialUsed();
      if (run !== aiRun.current) return;
      const t = tr();
      if (err.code === 'consent_required') return;
      if (err.code === 'signin_required') askSignIn();
      else if (offerForLimit(err.code)) return;
      else if (err.code === 'photo_too_large') Alert.alert(t.aiPhoto.tooLarge, t.aiPhoto.tooLargeHint);
      else if (err.code === 'daily_limit') Alert.alert(t.ai.dailyLimit, t.ai.dailyLimitHint);
      else if (err.code === 'offline') Alert.alert(t.ai.offline);
      else Alert.alert(t.aiPhoto.failed, err.detail || undefined);
    } finally {
      if (run === aiRun.current) {
        setAiBusy(false);
        setPhotoRun(null);
      }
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

  // Text handed over by Siri / Shortcuts (?text=) or by «Share to Daily» from another app (?shared=1).
  // Filled in once; the user still reviews it and saves the usual way.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current) return;
    prefilled.current = true;
    const incoming = params.shared === '1' ? takeSharedText() : (params.text ?? '');
    if (incoming.trim()) onChange(incoming.trim().slice(0, 2000));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  const create = async (preRemindMin: number | null, at: number | null = remindAt) => {
    setSaving(true);
    try {
      const task = await createTask({ title: finalTitle, remindAt: at, repeatRule, list, priority: important ? 1 : 0, preRemindMin });
      if (template) await applyTemplate(task.id, template);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      playSound('task-created');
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
      // Another task at the same time (or within half an hour): ask before going on.
      if (!(await confirmFreeTime(picked))) return;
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
    // Another task at the same time (or within half an hour): ask before going on.
    if (!(await confirmFreeTime(at))) return;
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

  /** «Отмена»: drop any server run in flight, close the keyboard, leave the screen. */
  const close = () => {
    cancelAi();
    Keyboard.dismiss();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const openPicker = () => {
    Keyboard.dismiss();
    setPickerFrom(remindAt ?? atTime(addDays(Date.now(), 1), 9).getTime());
  };

  const listName = lists.find((l) => l.id === list)?.name ?? '';
  const whenLabel = remindAt
    ? `${formatWhen(remindAt)}${repeatRule !== 'none' ? ` · ${repeatLabel(repeatRule).toLowerCase()}` : ''}${textPre != null ? ` · ${preRemindLabel(textPre)}` : ''}`
    : t.add.noReminder;
  const moreLabel = [important ? t.add.important : '', template?.name ?? ''].filter(Boolean).join(' · ');
  const toggle = (section: Section) => {
    Haptics.selectionAsync();
    Keyboard.dismiss();
    setOpen(open === section ? null : section);
  };

  // Scene: Daily sits on the left edge and looks up-right, straight at the input card.
  const dogW = Math.round(Math.min(230, width * 0.56));
  const dogH = Math.round(dogW / ADD_SCENE_RATIO);

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <SheetButton onPress={close}>
          <AppText color="textSecondary">{t.common.cancel}</AppText>
        </SheetButton>
        <AppText variant="bodyStrong">{t.add.title}</AppText>
        <SheetButton onPress={save} disabled={!canSave}>
          <AppText variant="bodyStrong" color={canSave ? 'accent' : 'textSecondary'}>
            {t.common.save}
          </AppText>
        </SheetButton>
      </View>

      {/* The whole form is centred on screen. The keyboard lifts it (the padding
          follows the keyboard); when it no longer fits, it scrolls from the top, input first. */}
      <Animated.View style={[styles.flex, keyboardPad]}>
        <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          <View
            style={[
              styles.card,
              { marginLeft: Math.round(width * 0.2), backgroundColor: theme.surface },
              // Empty: a dashed frame, like the placeholder in the picture. Typed: a plain card.
              !text ? [styles.cardEmpty, { borderColor: theme.accent }] : null,
            ]}>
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
            {remindAt || finalTitle !== text.trim() ? (
              <View style={styles.summary}>
                {remindAt ? (
                  <Pressable onPress={() => toggle('when')} hitSlop={6} style={styles.whenRow}>
                    <Icon name={repeatRule !== 'none' ? 'repeat' : 'bell.fill'} size={13} color="accent" />
                    <AppText variant="caption" color="accent" style={styles.whenText} numberOfLines={1}>
                      {whenLabel}
                    </AppText>
                    {fromText ? (
                      <AppText variant="caption" color="textSecondary">
                        · {t.add.fromText}
                      </AppText>
                    ) : null}
                  </Pressable>
                ) : null}
                {finalTitle !== text.trim() ? (
                  <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                    {t.add.titlePreview(finalTitle)}
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </View>

          <View style={styles.scene}>
            <Pressable onPress={Keyboard.dismiss} accessible={false}>
              <Image source={AddScene} style={{ width: dogW, height: dogH }} contentFit="contain" transition={0} accessibilityIgnoresInvertColors />
            </Pressable>
            {/* The mic sits under the input, to the right of Daily. */}
            <View style={styles.mic}>
              <VoiceCapture
                ref={voice}
                centered
                noHint
                autoStart={voiceMode}
                busy={aiBusy}
                beforeStart={signedIn}
                onRecorded={(uri) => runAi({ audioUri: uri })}
                processingHint={photoRun ? t.aiPhoto.processing : undefined}
                onCancelProcessing={photoRun === 'free' ? undefined : cancelAi}
              />
              <PhotoButton onPress={addFromPhoto} disabled={aiBusy} />
            </View>
          </View>

          {/* Everything else folds away: one row each, opened on demand. */}
          <View style={[styles.options, { backgroundColor: theme.surface }]}>
            <OptionRow
              icon="bell"
              title={t.addGroups.when}
              value={remindAt ? whenLabel : t.add.noReminder}
              accent={!!remindAt}
              open={open === 'when'}
              onPress={() => toggle('when')}>
              <TimeChips selected={manual?.key} onPick={pickPreset} onCustom={openPicker} />
              {manual ? <Chip icon="xmark" label={t.add.noReminder} onPress={() => setManual(null)} /> : null}
            </OptionRow>
            <OptionSeparator />
            <OptionRow icon="folder" title={t.addGroups.list} value={listName} open={open === 'list'} onPress={() => toggle('list')}>
              <ListPicker
                value={list}
                onChange={(id) => {
                  setListTouched(true);
                  setList(id);
                }}
                wrap
              />
            </OptionRow>
            <OptionSeparator />
            <OptionRow icon="ellipsis.circle" title={t.addGroups.more} value={moreLabel} open={open === 'more'} onPress={() => toggle('more')}>
              {text.trim().length > 0 ? <Chip icon="list.bullet.rectangle" label={t.ai.parse} onPress={() => runAi({ text: text.trim() })} /> : null}
              <Chip icon="flag.fill" label={t.add.important} selected={important} onPress={() => setFlagOverride(!important)} />
              <Chip
                icon="doc.on.clipboard"
                label={template ? template.name : t.add.template}
                selected={!!template}
                onPress={async () => {
                  if (template) return setTemplate(null);
                  const tpl = await pickTemplate();
                  if (!tpl) return;
                  setTemplate(tpl);
                  if (!text.trim()) onChange(tpl.name);
                }}
              />
            </OptionRow>
          </View>
        </ScrollView>
      </Animated.View>

      {/* Above the keyboard: the mic, the camera and one «when» button, nothing else. */}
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
          <PhotoButton compact onPress={addFromPhoto} disabled={aiBusy} />
          <Chip icon="bell" label={remindAt ? whenLabel : t.addGroups.when} selected={!!remindAt} onPress={() => toggle('when')} />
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

type Section = 'when' | 'list' | 'more';

/**
 * A button for the top edge of a sheet. On iOS 26 the sheet's own drag gesture can take over a
 * touch there, so `onPress` never fires (the tap «does nothing»). This one acts on release
 * instead, as long as the finger has not moved away: release is reported even when the press
 * was taken over. Big hit area too.
 */
function SheetButton({ onPress, disabled, children }: { onPress: () => void; disabled?: boolean; children: ReactNode }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      hitSlop={12}
      // VoiceOver activates without press-in/out.
      onAccessibilityTap={disabled ? undefined : onPress}
      style={({ pressed }) => [styles.sheetButton, { opacity: pressed ? 0.5 : 1 }]}
      onPressIn={(e) => (start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
      onPressOut={(e) => {
        const s = start.current;
        start.current = null;
        if (!s) return;
        const moved = Math.abs(e.nativeEvent.pageX - s.x) + Math.abs(e.nativeEvent.pageY - s.y);
        if (moved < 24) onPress();
      }}>
      {children}
    </Pressable>
  );
}

/** Bottom padding equal to the part of the screen the keyboard covers, animated with it. */
function useKeyboardPad() {
  const { height } = useWindowDimensions();
  const pad = useSharedValue(0);
  useEffect(() => {
    const to = (value: number, duration: number) => {
      pad.value = withTiming(value, { duration: duration || 250, easing: Easing.bezier(0.25, 0.1, 0.25, 1) });
    };
    const show = Keyboard.addListener('keyboardWillShow', (e: KeyboardEvent) => to(Math.max(0, height - e.endCoordinates.screenY), e.duration));
    const hide = Keyboard.addListener('keyboardWillHide', (e: KeyboardEvent) => to(0, e.duration));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [height, pad]);
  return useAnimatedStyle(() => ({ paddingBottom: pad.value }));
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

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  // Centred on screen, a little below the middle: reachable with one hand, not stuck to the edge.
  scroll: { flexGrow: 1, justifyContent: 'center', paddingTop: Spacing.sm, paddingBottom: Spacing.xxl * 2 },
  // A little lower than the sheet's very top edge, where iOS listens for the pull-down.
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.sm, paddingTop: Spacing.lg, paddingBottom: Spacing.sm },
  sheetButton: { minHeight: 44, minWidth: 64, paddingHorizontal: Spacing.sm, alignItems: 'center', justifyContent: 'center' },
  card: { marginRight: Spacing.lg, borderRadius: Radius.lg + 4, paddingVertical: Spacing.sm, zIndex: 1, borderWidth: 1.5, borderColor: 'transparent' },
  cardEmpty: { borderStyle: 'dashed' },
  input: { fontSize: 20, lineHeight: 26, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm, minHeight: 84, textAlignVertical: 'top' },
  summary: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xs, gap: 2 },
  whenRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  whenText: { flexShrink: 1 },
  options: { marginHorizontal: Spacing.lg, marginTop: -Spacing.xl, borderRadius: Radius.lg, overflow: 'hidden' },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingLeft: Spacing.md },
  barMic: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  scene: { flexDirection: 'row', marginTop: -Spacing.md },
  mic: { flex: 1, alignItems: 'center', gap: Spacing.md, paddingTop: Spacing.xl + Spacing.md },
});

/** Text and links shared into the app, joined; clears them so they are not offered twice. */
function takeSharedText(): string {
  try {
    const parts = Sharing.getSharedPayloads()
      .filter((p) => p.shareType === 'text' || p.shareType === 'url')
      .map((p) => p.value.trim())
      .filter(Boolean);
    Sharing.clearSharedPayloads();
    return [...new Set(parts)].join('\n');
  } catch (e) {
    console.warn('[share]', e);
    return '';
  }
}
