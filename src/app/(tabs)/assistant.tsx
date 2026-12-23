import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Alert, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View, type KeyboardEvent } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { AgentAnswers } from '@/components/agent-note';
import { AppText } from '@/components/app-text';
import { Chip } from '@/components/chip';
import { DailyAvatar } from '@/components/daily-avatar';
import { EmptyState } from '@/components/empty-state';
import { Icon } from '@/components/icon';
import { ProOffer } from '@/components/pro-offer';
import { Screen } from '@/components/screen';
import { VoiceCapture } from '@/components/voice-capture';
import { Radius, Spacing } from '@/constants/theme';
import { offerForLimit } from '@/features/account/upsell';
import { useAccount } from '@/features/account/session';
import { creditsLeft, useAiStatus } from '@/features/account/wallet';
import { markSeen, refreshInbox, useAgent, type AgentMessage } from '@/features/agent/agent';
import { AiError, transcribeAudio } from '@/features/ai/client';
import { ensureAiConsent } from '@/features/ai/consent';
import {
  addNote,
  chatConfigured,
  loadChat,
  MAX_INPUT_CHARS,
  newChat,
  retry,
  sendMessage,
  stopChat,
  undoAction,
  useChat,
  userText,
  type ChatErrorCode,
  type ChatState,
} from '@/features/chat/session';
import { SCREENS, type ChatAction, type ScreenName } from '@/features/chat/tools';
import { takePendingQuestion } from '@/features/chat/ask';
import { isAssistantIntroSeen } from '@/features/onboarding/state';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { showActionSheet } from '@/lib/action-sheet';

type Item =
  | { key: string; type: 'user'; text: string }
  | { key: string; type: 'assistant'; text: string; first?: boolean }
  | { key: string; type: 'action'; action: ChatAction }
  | { key: string; type: 'answers'; message: AgentMessage }
  | { key: string; type: 'status'; status: Exclude<ChatState['status'], 'idle'>; first?: boolean }
  | { key: string; type: 'error'; code: ChatErrorCode; detail?: string };

/** Conversation → rows: user words, assistant text, one card per change; thinking and tool plumbing hidden. */
function toItems(chat: ChatState, inbox: AgentMessage[]): Item[] {
  const items: Item[] = [];
  // Messages Daily wrote first, answered: in their place in the conversation, cards under them.
  const notesBefore = (i: number) => {
    for (const n of chat.notes) {
      if (n.after !== i) continue;
      items.push({ key: `n${n.id}`, type: 'assistant', text: n.text });
      const waiting = inbox.find((m) => m.id === n.id);
      if (waiting) items.push({ key: `q${n.id}`, type: 'answers', message: waiting });
      for (const id of n.actionIds) if (chat.actions[id]) items.push({ key: id, type: 'action', action: chat.actions[id] });
    }
  };
  chat.messages.forEach((m, i) => {
    notesBefore(i);
    if (m.role === 'user') {
      // Tool results are user messages too; only messages with typed words are shown.
      const hasWords = typeof m.content === 'string' || (m.content ?? []).some((b) => b.type === 'text');
      const text = hasWords ? userText(m) : null;
      if (text) items.push({ key: `u${i}`, type: 'user', text });
      return;
    }
    if (!m.content) return;
    if (typeof m.content === 'string') {
      if (m.content.trim()) items.push({ key: `a${i}`, type: 'assistant', text: m.content.trim() });
      return;
    }
    m.content.forEach((b, j) => {
      if (b.type === 'text' && b.text.trim()) items.push({ key: `a${i}_${j}`, type: 'assistant', text: b.text.trim() });
      else if (b.type === 'tool_use' && chat.actions[b.id]) items.push({ key: b.id, type: 'action', action: chat.actions[b.id] });
    });
  });
  notesBefore(chat.messages.length);
  if (chat.streaming.trim()) items.push({ key: 'stream', type: 'assistant', text: chat.streaming.trim() });
  if (chat.status !== 'idle' && !chat.streaming.trim()) items.push({ key: 'status', type: 'status', status: chat.status });
  else if (chat.error) items.push({ key: 'error', type: 'error', code: chat.error.code, detail: chat.error.detail });
  // Daily's avatar goes on the first of its bubbles in a row (cards in between start a new run).
  items.forEach((it, i) => {
    if (it.type === 'assistant' || it.type === 'status') {
      const prev = items[i - 1];
      it.first = !(prev && (prev.type === 'assistant' || prev.type === 'status'));
    }
  });
  return items;
}

export default function AssistantTab() {
  // A nested provider measures THIS screen's safe area, which includes the tab bar.
  return (
    <SafeAreaProvider>
      <AssistantScreen />
    </SafeAreaProvider>
  );
}

function AssistantScreen() {
  const theme = useTheme();
  const t = useT();
  const account = useAccount();
  const ai = useAiStatus();
  const credits = creditsLeft(ai);
  const chat = useChat();
  const agent = useAgent();
  const items = useMemo(() => toItems(chat, agent.inbox), [chat, agent.inbox]);
  const list = useRef<FlatList<Item>>(null);
  const [draft, setDraft] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const busy = chat.status !== 'idle';
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const box = useRef<ComponentRef<typeof View>>(null);
  /** Bottom edge of the chat area in window coordinates, for the keyboard overlap. */
  const boxBottom = useRef(0);
  const liftStyle = useKeyboardLift(boxBottom);
  const [chatLoaded, setChatLoaded] = useState(false);
  useEffect(() => {
    void loadChat().finally(() => setChatLoaded(true));
  }, []);
  // Each message Daily wrote first joins the conversation where it stands now, its buttons under it.
  // Only after the saved chat is restored, so it lands after it and does not stop the restore.
  useEffect(() => {
    if (chatLoaded) for (const m of agent.inbox) addNote(m.id, m.text);
  }, [chatLoaded, agent.inbox]);
  // First visit: explain who Daily is before the first chat. On focus, not on mount: native tabs
  // mount every tab at launch, so a mount effect would open the intro right after onboarding.
  const introOpening = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (introOpening.current) return;
      introOpening.current = true;
      isAssistantIntroSeen()
        .then((seen) => {
          if (!seen) router.push('/assistant-intro');
        })
        .catch(() => {})
        .finally(() => {
          introOpening.current = false;
        });
    }, []),
  );
  const measure = () => {
    box.current?.measureInWindow((_x, y, _w, h) => {
      boxBottom.current = y + h;
    });
  };

  /** Voice → text into the input (not sent right away: the user can fix a misheard word first). */
  /** Bumped by «Отмена» on the «Разбираю...» screen: a late transcript is then ignored. */
  const voiceRun = useRef(0);
  const cancelVoice = () => {
    voiceRun.current += 1;
    setTranscribing(false);
  };
  const onRecorded = async (uri: string) => {
    const run = ++voiceRun.current;
    setTranscribing(true);
    try {
      const text = await transcribeAudio(uri);
      if (run !== voiceRun.current) return;
      if (text) {
        setDraft((d) => (d.trim() ? `${d.trim()} ${text}` : text).slice(0, MAX_INPUT_CHARS));
        setTimeout(() => input.current?.focus(), 300);
      }
    } catch (e) {
      if (run !== voiceRun.current) return;
      const code = e instanceof AiError ? e.code : 'failed';
      if (offerForLimit(code)) return;
      Alert.alert(code === 'offline' ? t.chat.offline : code === 'daily_limit' ? t.ai.dailyLimit : t.chat.voiceFailed);
    } finally {
      if (run === voiceRun.current) setTranscribing(false);
    }
  };

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    if (!(await ensureAiConsent())) return; // the text stays in the input
    Haptics.selectionAsync();
    setDraft('');
    void sendMessage(text);
  };

  // A question asked from a task's screen: sent once the chat is usable (signed in, Pro or credits).
  const usable = chatConfigured() && account.status === 'signedIn' && (account.pro || (ai != null && ai.bought > 0));
  useFocusEffect(
    useCallback(() => {
      if (!usable || busy) return;
      const q = takePendingQuestion();
      if (q) void send(q);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `send` is recreated each render; run on focus and when access changes
    }, [usable, busy]),
  );

  // Messages the server-side Daily wrote first: fetched when the tab opens, then no longer «new».
  useFocusEffect(
    useCallback(() => {
      void refreshInbox().then(markSeen);
    }, []),
  );
  // One arriving while the chat is open is seen at once (no dot on the tab being looked at).
  const unseen = agent.inbox.filter((m) => m.status === 'new').length;
  useFocusEffect(
    useCallback(() => {
      if (unseen) markSeen();
    }, [unseen]),
  );

  const headerBtn = (icon: Parameters<typeof Icon>[0]['name'], label: string, onPress: () => void) => (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      hitSlop={10}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.headerBtn, { backgroundColor: theme.surface, opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={icon} size={17} color="text" />
    </Pressable>
  );
  const help = headerBtn('questionmark', t.chat.help, () => router.push('/assistant-intro'));
  // Help and memory are occasional: one «…» for both, so the header keeps only what is used often.
  const more = headerBtn('ellipsis', t.chat.menu, () => {
    const options = [t.chat.help, t.chat.memory, t.common.cancel];
    showActionSheet({ options, cancelButtonIndex: 2 }, (i) => {
      if (i === 0) router.push('/assistant-intro');
      if (i === 1) router.push('/memory');
    });
  });
  const action = (
    <View style={styles.headerActions}>
      {more}
      {chat.messages.length > 0 || chat.notes.length > 0 ? headerBtn('square.and.pencil', t.chat.newChat, newChat) : null}
    </View>
  );

  if (!chatConfigured()) {
    return (
      <Screen title={t.chat.title} action={help}>
        <EmptyState icon="sparkles" title={t.chat.notConfigured} hint={t.chat.notConfiguredHint} />
      </Screen>
    );
  }
  if (account.status === 'signedOut') {
    return (
      <Screen title={t.chat.title} action={help}>
        <EmptyState icon="person.crop.circle.badge.questionmark" title={t.chat.signInTitle} hint={t.chat.signInHint} />
        <View style={styles.center}>
          <Chip icon="person.fill" label={t.chat.signIn} selected onPress={() => router.push('/account')} />
        </View>
      </Screen>
    );
  }

  // The assistant is Pro (or bought credits). The server decides; this only saves a refused request.
  // Pro comes from the profile (it runs out on time even offline), credits from the server.
  if (account.status === 'signedIn' && !account.pro && !(ai && ai.bought > 0)) {
    return (
      <Screen title={t.chat.title} action={help}>
        <ScrollView contentContainerStyle={styles.offer}>
          <AppText variant="title">{t.chat.lockedTitle}</AppText>
          <AppText color="textSecondary">{t.chat.lockedLead}</AppText>
          <ProOffer />
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen title={t.chat.title} action={action} compact>
      <Animated.View style={[styles.flex, liftStyle]} onLayout={measure} ref={box}>
        <View style={styles.flex}>
        <FlatList
          ref={list}
          data={items}
          keyExtractor={(x) => x.key}
          contentContainerStyle={styles.list}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
          // The list gets shorter when the follow-up chips appear: keep the last reply in view.
          onLayout={() => list.current?.scrollToEnd({ animated: false })}
          ListHeaderComponent={
            chat.notice === 'fresh' ? (
              <AppText variant="caption" color="textSecondary" style={styles.notice}>
                {t.chat.freshNotice}
              </AppText>
            ) : undefined
          }
          ListEmptyComponent={<Intro onPick={send} />}
          // After a reply, a few next steps right under it: they scroll with the chat instead of
          // taking a fixed strip (the empty chat shows them large instead).
          ListFooterComponent={
            chat.messages.length > 0 && !busy && agent.inbox.length === 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.followUpsBar} contentContainerStyle={styles.followUps}>
                {pickSuggestions(t.chat.suggestions, new Date().getHours()).slice(0, 3).map((s) => (
                  <Chip key={s} label={s} onPress={() => send(s)} />
                ))}
              </ScrollView>
            ) : undefined
          }
          renderItem={({ item }) =>
            item.type === 'answers' ? <AgentAnswers message={item.message} onDiscuss={(q) => void send(q)} /> : <Row item={item} />
          }
        />
          {/* Messages fade out under the title and above the input instead of being cut off. */}
          <EdgeFade edge="top" color={theme.background} />
          <EdgeFade edge="bottom" color={theme.background} />
        </View>
        {credits != null && credits <= 50 ? (
          <Pressable onPress={() => router.push('/paywall')} hitSlop={6}>
            <AppText variant="caption" color={credits <= 10 ? 'danger' : 'textSecondary'} style={styles.remaining}>
              {t.chat.creditsLeft(credits)}
            </AppText>
          </Pressable>
        ) : chat.remaining != null && chat.remaining <= 10 ? (
          <AppText variant="caption" color={chat.remaining <= 3 ? 'danger' : 'textSecondary'} style={styles.remaining}>
            {t.chat.remaining(chat.remaining)}
          </AppText>
        ) : null}
        <View style={[styles.inputBar, { backgroundColor: theme.background }]}>
          <TextInput
            ref={input}
            value={draft}
            onChangeText={setDraft}
            placeholder={t.chat.placeholder}
            placeholderTextColor={theme.textSecondary}
            multiline
            maxLength={MAX_INPUT_CHARS}
            style={[styles.input, { color: theme.text, backgroundColor: theme.surface }]}
          />
          {busy ? (
            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                stopChat();
              }}
              hitSlop={8}
              accessibilityLabel={t.chat.stop}
              style={({ pressed }) => [styles.sendBtn, { backgroundColor: theme.text, opacity: pressed ? 0.7 : 1 }]}>
              <Icon name="stop.fill" size={13} color="background" />
            </Pressable>
          ) : !draft.trim() ? (
            <VoiceCapture
              compact
              busy={transcribing}
              onRecorded={onRecorded}
              onCancelProcessing={cancelVoice}
              label={t.chat.voice}
              processingHint={t.chat.voiceProcessing}
            />
          ) : (
            <Pressable
              onPress={() => send(draft)}
              disabled={!draft.trim()}
              hitSlop={8}
              accessibilityLabel={t.chat.send}
              style={({ pressed }) => [styles.sendBtn, { backgroundColor: draft.trim() ? theme.accent : theme.surfaceMuted, opacity: pressed ? 0.7 : 1 }]}>
              <Icon name="arrow.up" size={17} color={draft.trim() ? 'accentText' : 'textSecondary'} />
            </Pressable>
          )}
        </View>
      </Animated.View>
    </Screen>
  );
}

/**
 * Keeps the input bar above the keyboard. Resting: the screen's bottom inset (tab bar);
 * keyboard up: however much of this view the keyboard covers. Follows the keyboard's own animation.
 */
function useKeyboardLift(bottom: { current: number }) {
  const insets = useSafeAreaInsets();
  const pad = useSharedValue(insets.bottom);
  const kbTop = useRef<number | null>(null);

  useEffect(() => {
    const apply = (duration: number) => {
      const covered = kbTop.current == null ? 0 : bottom.current - kbTop.current;
      pad.value = withTiming(Math.max(insets.bottom, covered), { duration: duration || 250, easing: Easing.bezier(0.25, 0.1, 0.25, 1) });
    };
    const show = Keyboard.addListener('keyboardWillShow', (e: KeyboardEvent) => {
      kbTop.current = e.endCoordinates.screenY;
      apply(e.duration);
    });
    const hide = Keyboard.addListener('keyboardWillHide', (e: KeyboardEvent) => {
      kbTop.current = null;
      apply(e.duration);
    });
    apply(0);
    return () => {
      show.remove();
      hide.remove();
    };
  }, [insets.bottom, pad, bottom]);

  return useAnimatedStyle(() => ({ paddingBottom: pad.value }));
}

/** Height of the soft edge where messages fade into the background. */
const FADE = 24;

/** A strip that goes from the background colour to transparent: a soft edge over the scrolling chat. */
function EdgeFade({ edge, color }: { edge: 'top' | 'bottom'; color: string }) {
  const id = `fade_${edge}`;
  return (
    <Svg pointerEvents="none" style={[styles.fade, edge === 'top' ? styles.fadeTop : styles.fadeBottom]} width="100%" height={FADE}>
      <Defs>
        <LinearGradient id={id} x1="0" y1={edge === 'top' ? '0' : '1'} x2="0" y2={edge === 'top' ? '1' : '0'}>
          <Stop offset="0" stopColor={color} stopOpacity={1} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height={FADE} fill={`url(#${id})`} />
    </Svg>
  );
}

/** Four starters that fit the time of day: planning in the morning, a review in the evening. */
function pickSuggestions(s: ReturnType<typeof useT>['chat']['suggestions'], hour: number): string[] {
  const first = hour < 12 ? s.plan : hour >= 18 ? s.review : s.today;
  const second = hour >= 18 ? s.tomorrow : hour < 12 ? s.today : s.overdue;
  return [first, second, s.free, s.checklist];
}

/** «- », «• » or «1. » at the start of a line: an item of a list. */
const BULLET = /^\s*(?:[-•*]|(\d+)[.)])\s+(.*)$/;

/** A reply as text, with list lines shown as a real list (a dot or the number, the text hanging beside it). */
function BotText({ text }: { text: string }) {
  const lines = text.split('\n');
  if (!lines.some((l) => BULLET.test(l))) return <AppText selectable>{text}</AppText>;
  return (
    <View style={styles.botText}>
      {lines.map((line, i) => {
        const m = BULLET.exec(line);
        if (!m) return line.trim() ? <AppText key={i} selectable>{line}</AppText> : null;
        return (
          <View key={i} style={styles.bulletRow}>
            <AppText color="textSecondary" style={styles.bulletMark}>
              {m[1] ? `${m[1]}.` : '•'}
            </AppText>
            <AppText selectable style={styles.flex}>
              {m[2]}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

function Intro({ onPick }: { onPick: (text: string) => void }) {
  const t = useT();
  return (
    <Animated.View entering={FadeIn.duration(400)} style={styles.intro}>
      <EmptyState image="chat" compact title={t.chat.emptyTitle} hint={t.chat.emptyHint}>
        <View style={styles.suggestions}>
          {pickSuggestions(t.chat.suggestions, new Date().getHours()).map((s) => (
            <Chip key={s} label={s} onPress={() => onPick(s)} />
          ))}
        </View>
      </EmptyState>
    </Animated.View>
  );
}

const ENTER = FadeInDown.duration(320).easing(Easing.bezier(0.22, 1, 0.36, 1)).withInitialValues({ opacity: 0, transform: [{ translateY: 10 }] });

function Row({ item }: { item: Exclude<Item, { type: 'answers' }> }) {
  const theme = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const entering = reduced ? undefined : ENTER;

  if (item.type === 'user') {
    return (
      <Animated.View entering={entering} style={[styles.bubble, styles.userBubble, { backgroundColor: theme.accent }]}>
        <AppText color="accentText" selectable>
          {item.text}
        </AppText>
      </Animated.View>
    );
  }
  if (item.type === 'assistant') {
    return (
      <Animated.View entering={entering} style={styles.botRow}>
        {item.first ? <DailyAvatar /> : <View style={styles.avatarSpace} />}
        <View style={[styles.bubble, styles.botBubble, styles.botBubbleInRow, { backgroundColor: theme.surface }]}>
          <BotText text={item.text} />
        </View>
      </Animated.View>
    );
  }
  if (item.type === 'action') {
    const a = item.action;
    const icon = {
      created: 'plus.circle.fill',
      updated: 'clock.arrow.circlepath',
      completed: 'checkmark.circle.fill',
      skipped: 'forward.end.circle.fill',
      reopened: 'arrow.uturn.backward.circle.fill',
      deleted: 'trash.circle.fill',
      remembered: 'brain.head.profile',
      memoryUpdated: 'brain.head.profile',
      forgotten: 'brain.head.profile',
      checklistAdded: 'checklist',
      templateCreated: 'doc.on.clipboard',
      checklistUpdated: 'checklist',
      listCreated: 'folder.fill',
      journalSaved: 'book.closed.fill',
      planned: 'calendar.badge.clock',
      bulk: 'checklist',
      nagging: 'bell.badge.fill',
      listUpdated: 'folder.fill',
      listDeleted: 'trash.circle.fill',
      openScreen: 'arrow.up.right',
    }[a.kind] as Parameters<typeof Icon>[0]['name'];
    const openable = !a.undone && a.kind !== 'deleted' && a.kind !== 'forgotten' && a.kind !== 'listDeleted' && a.kind !== 'bulk';
    return (
      <Animated.View entering={entering}>
      <Pressable
        disabled={!openable}
        onPress={() =>
          router.push(
            a.target === 'screen'
              ? SCREENS[a.taskId as ScreenName]
              : a.kind === 'planned'
                ? '/upcoming'
                : a.target === 'memory'
              ? '/memory'
              : a.target === 'template'
                ? { pathname: '/template-edit', params: { id: a.taskId } }
                : a.target === 'list'
                  ? `/list/${a.taskId}`
                  : a.target === 'journal'
                    ? '/journal'
                    : `/task/${a.taskId}`,
          )
        }
        style={({ pressed }) => [styles.action, { backgroundColor: theme.surfaceMuted, opacity: a.undone ? 0.55 : pressed ? 0.75 : 1 }]}>
        <Icon name={icon} size={20} color={a.kind === 'deleted' || a.kind === 'forgotten' ? 'danger' : a.kind === 'completed' ? 'success' : 'accent'} />
        <View style={styles.flex}>
          <AppText variant="caption" color="textSecondary">
            {a.undone ? t.chat.undone : t.chat[a.kind]}
            {a.detail ? ` · ${a.detail}` : ''}
          </AppText>
          <AppText variant="bodyStrong" numberOfLines={a.kind === 'planned' ? 12 : 2} style={a.undone ? styles.struck : undefined}>
            {a.title}
          </AppText>
        </View>
        {!a.undone && a.undo.type !== 'none' ? (
          <Pressable
            hitSlop={8}
            onPress={() => {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
              void undoAction(a.toolUseId);
            }}>
            <AppText variant="caption" color="accent">
              {t.chat.undo}
            </AppText>
          </Pressable>
        ) : null}
      </Pressable>
      </Animated.View>
    );
  }
  if (item.type === 'status') {
    const label = item.status === 'looking' ? t.chat.looking : item.status === 'changing' ? t.chat.changing : t.chat.thinking;
    return (
      <Animated.View entering={FadeIn.duration(250)} style={styles.botRow}>
        {item.first ? <DailyAvatar /> : <View style={styles.avatarSpace} />}
        <View style={[styles.bubble, styles.botBubble, styles.botBubbleInRow, styles.status, { backgroundColor: theme.surface }]}>
          <Dots />
          <AppText variant="caption" color="textSecondary">
            {label}
          </AppText>
        </View>
      </Animated.View>
    );
  }
  const message = {
    offline: t.chat.offline,
    failed: t.chat.failed,
    refused: t.chat.refused,
    too_long: t.chat.tooLong,
    rate_limited: t.chat.rateLimited,
    daily_limit: t.chat.dailyLimit,
    pro_required: t.chat.proRequired,
    monthly_limit: t.chat.monthlyLimit,
    message_too_long: t.chat.messageTooLong,
    bad_request: t.chat.badRequest,
    signin_required: t.chat.signInHint,
    too_many_steps: t.chat.tooManySteps,
  }[item.code];
  return (
    <Animated.View entering={FadeIn.duration(250)} style={styles.error}>
      <AppText variant="caption" color="danger" style={styles.errorText}>
        {message}
      </AppText>
      {__DEV__ && item.detail && item.code === 'failed' ? (
        <AppText variant="caption" color="textSecondary" style={styles.errorText} numberOfLines={3}>
          {item.detail}
        </AppText>
      ) : null}
      <View style={styles.suggestions}>
        {item.code === 'too_long' || item.code === 'bad_request' ? (
          <Chip icon="square.and.pencil" label={t.chat.newChat} onPress={newChat} />
        ) : item.code === 'pro_required' || item.code === 'monthly_limit' ? (
          <Chip
            icon={item.code === 'pro_required' ? 'star.fill' : 'sparkles'}
            label={item.code === 'pro_required' ? t.account.getPro : t.account.buyCredits}
            onPress={() => router.push('/paywall')}
          />
        ) : item.code === 'signin_required' ? (
          <Chip icon="person.fill" label={t.chat.signIn} onPress={() => router.push('/account')} />
        ) : item.code !== 'refused' && item.code !== 'daily_limit' && item.code !== 'message_too_long' ? (
          <Chip
            icon={item.code === 'too_many_steps' ? 'play.fill' : 'arrow.clockwise'}
            label={item.code === 'too_many_steps' ? t.chat.continue : t.chat.retry}
            onPress={() => void retry()}
          />
        ) : null}
      </View>
    </Animated.View>
  );
}

/** Three softly pulsing dots while the assistant works. */
function Dots() {
  return (
    <View style={styles.dots}>
      {[0, 1, 2].map((i) => (
        <Dot key={i} index={i} />
      ))}
    </View>
  );
}

function Dot({ index }: { index: number }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const v = useSharedValue(0.3);
  useEffect(() => {
    if (reduced) return;
    v.value = withDelay(
      index * 160,
      withRepeat(withSequence(withTiming(1, { duration: 420, easing: Easing.inOut(Easing.quad) }), withTiming(0.3, { duration: 420, easing: Easing.inOut(Easing.quad) })), -1),
    );
  }, [index, reduced, v]);
  const style = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ scale: 0.8 + v.value * 0.25 }] }));
  return <Animated.View style={[styles.dot, { backgroundColor: theme.textSecondary }, style]} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center', paddingTop: Spacing.lg },
  headerBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  headerActions: { flexDirection: 'row', gap: Spacing.sm },
  notice: { textAlign: 'center', paddingVertical: Spacing.sm },
  remaining: { textAlign: 'center', paddingVertical: Spacing.xs },
  offer: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm, paddingBottom: 120, gap: Spacing.md },
  list: { paddingHorizontal: Spacing.lg, paddingTop: FADE / 2, paddingBottom: FADE, gap: Spacing.sm, flexGrow: 1 },
  intro: { gap: Spacing.lg },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, justifyContent: 'center' },
  /** A horizontal ScrollView in a column grows to fill it: keep the strip as tall as its chips. */
  followUpsBar: { flexGrow: 0, flexShrink: 0, marginHorizontal: -Spacing.lg, marginTop: Spacing.xs },
  followUps: { gap: Spacing.sm, paddingHorizontal: Spacing.lg, alignItems: 'center' },
  fade: { position: 'absolute', left: 0, right: 0, height: FADE },
  fadeTop: { top: 0 },
  fadeBottom: { bottom: 0 },
  botText: { gap: 4 },
  bulletRow: { flexDirection: 'row', gap: 6 },
  bulletMark: { minWidth: 14 },
  bubble: { maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  userBubble: { alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  botBubble: { alignSelf: 'flex-start', borderBottomLeftRadius: 6 },
  botRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm, maxWidth: '92%' },
  botBubbleInRow: { maxWidth: undefined, flexShrink: 1 },
  avatarSpace: { width: 30 },
  status: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  // Indented by the avatar's width, so cards line up with Daily's bubbles.
  action: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.md, maxWidth: '92%', marginLeft: 30 + Spacing.sm },
  struck: { textDecorationLine: 'line-through' },
  error: { alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm },
  errorText: { textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm, paddingHorizontal: Spacing.lg, paddingTop: Spacing.xs, paddingBottom: Spacing.sm },
  input: { flex: 1, fontSize: 17, lineHeight: 22, maxHeight: 120, minHeight: 40, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 9, borderRadius: 20 },
  sendBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
});
