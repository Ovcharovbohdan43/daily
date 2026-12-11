import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, type RecordingOptions } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { ActivityIndicator, Alert, Keyboard, Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

const OPTIONS: RecordingOptions = { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true };
const BARS = 36;
const TICK_MS = 70;
const MAX_MS = 3 * 60_000;
/** Below this level for this long → «не слышу вас». */
const QUIET_LEVEL = 0.12;
const QUIET_MS = 2500;

/** dBFS (-160…0) → 0…1 on a speech-friendly curve. */
function toLevel(db: number | undefined): number {
  if (db == null || !Number.isFinite(db)) return 0;
  const x = Math.min(1, Math.max(0, (db + 55) / 50));
  return Math.pow(x, 1.6);
}

/**
 * Microphone row on the add screen. While recording, a full-screen overlay shows a big
 * microphone whose rings and waveform follow your voice, a timer and a quiet-room hint;
 * after «Готово» it turns into the «Разбираю...» state until the parent finishes.
 */
export interface VoiceCaptureHandle {
  start: () => void;
}

export function VoiceCapture({
  busy,
  onRecorded,
  beforeStart,
  autoStart,
  centered,
  compact,
  label,
  processingHint,
  ref,
}: {
  /** Small round button only, no hint (the assistant chat's input bar). */
  compact?: boolean;
  /** Button label for screen readers and the line under «Готово» while processing, when not about tasks. */
  label?: string;
  processingHint?: string;
  /** Big round button in the middle with the hint under it (bottom of the add screen). */
  centered?: boolean;
  busy: boolean;
  onRecorded: (uri: string) => void;
  /** Return false to cancel (e.g. sign-in needed first). */
  beforeStart?: () => boolean;
  /** Start recording as soon as the screen opens (long press on «+»). */
  autoStart?: boolean;
  /** Lets other controls (the bar above the keyboard) start a recording. */
  ref?: Ref<VoiceCaptureHandle>;
}) {
  const theme = useTheme();
  const t = useT();
  const recorder = useAudioRecorder(OPTIONS);
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [levels, setLevels] = useState<number[]>(() => new Array(BARS).fill(0));
  const [duration, setDuration] = useState(0);
  const [quietFor, setQuietFor] = useState(0);
  const level = useSharedValue(0);
  // Read from the polling callback, so kept in refs rather than state.
  const active = useRef(false);
  const durationRef = useRef(0);

  const finish = async (send: boolean) => {
    if (!active.current) return;
    active.current = false;
    setRecording(false);
    await recorder.stop();
    Haptics.impactAsync(send ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Rigid);
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    level.value = withTiming(0);
    // Very short recordings are almost always accidental taps.
    if (send && recorder.uri && durationRef.current > 700) onRecorded(recorder.uri);
  };

  // Poll the recorder: level for the animation, duration for the timer, silence detection, time limit.
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const s = recorder.getStatus();
      const l = toLevel(s.metering);
      level.value = withSpring(l, { damping: 14, stiffness: 180 });
      setLevels((prev) => [...prev.slice(1), l]);
      durationRef.current = s.durationMillis;
      setDuration(s.durationMillis);
      setQuietFor((q) => (l < QUIET_LEVEL ? q + TICK_MS : 0));
      if (s.durationMillis >= MAX_MS) void finish(true);
    }, TICK_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `finish` reads refs, a stale copy is fine
  }, [recording, recorder, level]);

  const start = async () => {
    if (active.current || starting) return;
    if (beforeStart && !beforeStart()) return;
    Keyboard.dismiss();
    setStarting(true);
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(tr().ai.micDenied, tr().ai.micDeniedHint, [
          { text: tr().common.cancel, style: 'cancel' },
          { text: tr().common.openSettings, onPress: () => Linking.openSettings() },
        ]);
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      setLevels(new Array(BARS).fill(0));
      setDuration(0);
      setQuietFor(0);
      durationRef.current = 0;
      recorder.record();
      active.current = true;
      setRecording(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } finally {
      setStarting(false);
    }
  };

  useImperativeHandle(ref, () => ({ start: () => void start() }));

  // Opened by holding «+»: start once, after the modal has finished sliding in.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    const timer = setTimeout(() => void start(), 450);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, [autoStart]);

  const seconds = Math.floor(duration / 1000);
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <>
      <View style={compact ? undefined : centered ? styles.column : styles.row}>
        <Pressable
          onPress={start}
          disabled={busy || starting || recording}
          accessibilityRole="button"
          accessibilityLabel={label ?? t.ai.micHint}
          style={({ pressed }) => [
            styles.button,
            centered && styles.buttonBig,
            compact && styles.buttonSmall,
            { backgroundColor: theme.accent, opacity: pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.95 : 1 }] },
          ]}>
          <Icon name="mic.fill" size={compact ? 16 : centered ? 28 : 24} color="accentText" />
        </Pressable>
        {compact ? null : (
          <AppText variant="caption" color="textSecondary" style={centered ? styles.centerHint : styles.flex}>
            {t.ai.micHint}
          </AppText>
        )}
      </View>

      <Modal visible={recording || busy} transparent animationType="fade" statusBarTranslucent>
        <Overlay
          processing={!recording}
          processingHint={processingHint}
          level={level}
          levels={levels}
          time={time}
          quiet={recording && quietFor > QUIET_MS}
          onDone={() => finish(true)}
          onCancel={() => finish(false)}
        />
      </Modal>
    </>
  );
}

function Overlay({
  processing,
  processingHint,
  level,
  levels,
  time,
  quiet,
  onDone,
  onCancel,
}: {
  processing: boolean;
  processingHint?: string;
  level: ReturnType<typeof useSharedValue<number>>;
  levels: number[];
  time: string;
  quiet: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();

  // Slow «breathing» so the mic looks alive even in silence; during processing it becomes a calm pulse.
  const breath = useSharedValue(0);
  const appear = useSharedValue(0);
  useEffect(() => {
    appear.value = withSpring(1, { damping: 13, stiffness: 140 });
    breath.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => {
      cancelAnimation(breath);
    };
  }, [appear, breath]);

  const micStyle = useAnimatedStyle(() => ({
    transform: [{ scale: appear.value * (1 + level.value * 0.12 + breath.value * 0.03) }],
  }));
  const ring1 = useAnimatedStyle(() => ({
    opacity: 0.28 + level.value * 0.3,
    transform: [{ scale: 1.25 + level.value * 0.55 + breath.value * 0.06 }],
  }));
  const ring2 = useAnimatedStyle(() => ({
    opacity: 0.14 + level.value * 0.22,
    transform: [{ scale: 1.55 + level.value * 0.95 + breath.value * 0.1 }],
  }));
  const ring3 = useAnimatedStyle(() => ({
    opacity: 0.07 + level.value * 0.14,
    transform: [{ scale: 1.9 + level.value * 1.35 + breath.value * 0.14 }],
  }));

  const color = processing ? theme.accent : theme.danger;

  return (
    <View style={[styles.overlay, { backgroundColor: theme.background, paddingTop: insets.top + Spacing.xl, paddingBottom: insets.bottom + Spacing.lg }]}>
      <View style={styles.top}>
        <AppText variant="largeTitle" style={styles.center}>
          {processing ? t.ai.processing : time}
        </AppText>
        <AppText color={quiet ? 'danger' : 'textSecondary'} style={styles.center}>
          {processing ? (processingHint ?? t.ai.processingHint) : quiet ? t.ai.quiet : t.ai.listening}
        </AppText>
      </View>

      <View style={styles.stage}>
        <Animated.View style={[styles.ring, { backgroundColor: color }, ring3]} />
        <Animated.View style={[styles.ring, { backgroundColor: color }, ring2]} />
        <Animated.View style={[styles.ring, { backgroundColor: color }, ring1]} />
        <Animated.View style={[styles.mic, { backgroundColor: color }, micStyle]}>
          {processing ? <ActivityIndicator size="large" color="#fff" /> : <Icon name="mic.fill" size={52} color="accentText" />}
        </Animated.View>
      </View>

      <View style={styles.wave}>
        {levels.map((l, i) => (
          <View
            key={i}
            style={[
              styles.bar,
              {
                height: 4 + (processing ? 0 : l) * 52,
                backgroundColor: processing ? theme.border : color,
                opacity: processing ? 0.6 : 0.35 + (i / levels.length) * 0.65,
              },
            ]}
          />
        ))}
      </View>

      {processing ? (
        <View style={styles.actions} />
      ) : (
        <View style={styles.actions}>
          <Pressable onPress={onDone} style={({ pressed }) => [styles.done, { backgroundColor: color, opacity: pressed ? 0.8 : 1 }]}>
            <Icon name="checkmark" size={20} color="accentText" />
            <AppText variant="bodyStrong" color="accentText">
              {t.ai.finish}
            </AppText>
          </Pressable>
          <Pressable onPress={onCancel} hitSlop={10} style={styles.cancel}>
            <AppText color="textSecondary">{t.ai.discard}</AppText>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const MIC = 132;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg },
  column: { alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.xl },
  buttonBig: { width: 68, height: 68, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  centerHint: { textAlign: 'center' },
  button: { width: 56, height: 56, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  buttonSmall: { width: 36, height: 36, marginBottom: 2 },
  flex: { flex: 1 },
  overlay: { flex: 1, justifyContent: 'space-between', alignItems: 'center' },
  top: { gap: Spacing.sm, paddingHorizontal: Spacing.xl, alignItems: 'center' },
  center: { textAlign: 'center' },
  stage: { width: MIC * 3, height: MIC * 3, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: MIC, height: MIC, borderRadius: MIC / 2 },
  mic: { width: MIC, height: MIC, borderRadius: MIC / 2, alignItems: 'center', justifyContent: 'center' },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 60 },
  bar: { width: 4, borderRadius: 2 },
  actions: { alignSelf: 'stretch', paddingHorizontal: Spacing.lg, gap: Spacing.sm, minHeight: 100 },
  done: { height: 56, borderRadius: Radius.lg, flexDirection: 'row', gap: Spacing.sm, alignItems: 'center', justifyContent: 'center' },
  cancel: { height: 36, alignItems: 'center', justifyContent: 'center' },
});
