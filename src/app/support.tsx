import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useAccount } from '@/features/account/session';
import { deviceDetails, sendSupportTicket, SUPPORT_CATEGORIES, SupportSendError, type SupportCategory } from '@/features/support/send';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_MESSAGE = 5;
const MAX_MESSAGE = 5000;
/** The character counter shows from here on, so it does not nag while writing. */
const COUNTER_FROM = MAX_MESSAGE - 500;

type IconName = Parameters<typeof Icon>[0]['name'];
const CATEGORY_ICONS: Record<SupportCategory, IconName> = {
  question: 'questionmark.circle.fill',
  bug: 'ladybug.fill',
  idea: 'lightbulb.fill',
  billing: 'creditcard.fill',
  account: 'person.crop.circle.fill',
};

/** Contact support: a ticket that goes to the project's inbox; the answer comes by e-mail. */
export default function SupportScreen() {
  const theme = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const account = useAccount();
  const [category, setCategory] = useState<SupportCategory>('question');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState(account.email ?? '');
  const [includeDetails, setIncludeDetails] = useState(true);
  const [showDetails, setShowDetails] = useState(false);
  const [focused, setFocused] = useState<'message' | 'email' | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ ticket: string; email: string } | null>(null);
  const details = useMemo(() => deviceDetails(), []);

  const emailOk = EMAIL.test(email.trim());
  const emailBad = email.trim().length > 0 && !emailOk && focused !== 'email';
  const canSend = !sending && message.trim().length >= MIN_MESSAGE && emailOk;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const ticket = await sendSupportTicket({ category, message, email, includeDetails });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSent({ ticket, email: email.trim() });
    } catch (e) {
      const code = e instanceof SupportSendError ? e.code : 'failed';
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert(t.support.failedTitle, t.support.errors[code]);
    } finally {
      setSending(false);
    }
  };

  const header = (
    <View style={styles.header}>
      <View style={[styles.grabber, { backgroundColor: theme.border }]} />
      <View style={styles.headerRow}>
        <AppText variant="bodyStrong">{t.support.title}</AppText>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={sent ? t.common.done : t.common.cancel}
          style={({ pressed }) => [styles.close, { backgroundColor: theme.surfaceMuted, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="xmark" size={13} color="textSecondary" />
        </Pressable>
      </View>
    </View>
  );

  if (sent) {
    return (
      <View style={[styles.root, { backgroundColor: theme.background, paddingBottom: insets.bottom + Spacing.lg }]}>
        {header}
        <Animated.View entering={FadeIn.duration(250)} style={styles.sentBody}>
          <View style={[styles.sentBadge, { backgroundColor: theme.success + '1F' }]}>
            <Icon name="checkmark.circle.fill" size={44} color="success" />
          </View>
          <AppText variant="title" style={styles.center}>
            {t.support.sentTitle}
          </AppText>
          <AppText color="textSecondary" style={styles.center}>
            {t.support.sentReply(sent.email)}
          </AppText>
          <View style={[styles.ticket, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <AppText variant="caption" color="textSecondary">
              {t.support.ticketLabel}
            </AppText>
            <AppText variant="bodyStrong" selectable style={styles.mono}>
              {sent.ticket}
            </AppText>
          </View>
        </Animated.View>
        <View style={styles.sentFooter}>
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}>
            <AppText variant="bodyStrong" color="accentText">
              {t.common.done}
            </AppText>
          </Pressable>
        </View>
      </View>
    );
  }

  const fieldBorder = (active: boolean, bad = false) => ({
    borderColor: bad ? theme.danger : active ? theme.accent : theme.border,
  });

  return (
    <KeyboardAvoidingView style={[styles.root, { backgroundColor: theme.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {header}

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <Animated.View entering={FadeInDown.duration(300)} style={styles.hero}>
          <View style={[styles.heroIcon, { backgroundColor: theme.accent + '1A' }]}>
            <Icon name="bubble.left.and.bubble.right.fill" size={28} color="accent" />
          </View>
          <AppText variant="title" style={styles.center}>
            {t.support.heroTitle}
          </AppText>
          <AppText color="textSecondary" style={[styles.center, styles.heroText]}>
            {t.support.intro}
          </AppText>
          <View style={[styles.pill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Icon name="clock.fill" size={12} color="success" />
            <AppText variant="caption" color="textSecondary">
              {t.support.replyTime}
            </AppText>
          </View>
        </Animated.View>

        <View style={styles.section}>
          <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
            {t.support.topic}
          </AppText>
          <View style={styles.grid}>
            {SUPPORT_CATEGORIES.map((c) => {
              const selected = c === category;
              return (
                <Pressable
                  key={c}
                  onPress={() => {
                    if (!selected) Haptics.selectionAsync();
                    setCategory(c);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.tile,
                    {
                      backgroundColor: selected ? theme.accent + '14' : theme.surface,
                      borderColor: selected ? theme.accent : theme.border,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}>
                  <Icon name={CATEGORY_ICONS[c]} size={20} color={selected ? 'accent' : 'textSecondary'} />
                  <AppText variant="caption" numberOfLines={1} style={styles.tileLabel} color={selected ? 'accent' : 'text'}>
                    {t.support.categories[c]}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.section}>
          <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
            {t.support.message}
          </AppText>
          <View style={[styles.field, { backgroundColor: theme.surface }, fieldBorder(focused === 'message')]}>
            <TextInput
              value={message}
              onChangeText={setMessage}
              onFocus={() => setFocused('message')}
              onBlur={() => setFocused(null)}
              placeholder={t.support.placeholders[category]}
              placeholderTextColor={theme.textSecondary}
              multiline
              maxLength={MAX_MESSAGE}
              textAlignVertical="top"
              style={[styles.message, { color: theme.text }]}
            />
            {message.length >= COUNTER_FROM ? (
              <AppText variant="caption" color={message.length >= MAX_MESSAGE ? 'danger' : 'textSecondary'} style={styles.counter}>
                {message.length} / {MAX_MESSAGE}
              </AppText>
            ) : null}
          </View>
        </View>

        <View style={styles.section}>
          <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
            {t.support.replyTo}
          </AppText>
          <View style={[styles.field, styles.emailField, { backgroundColor: theme.surface }, fieldBorder(focused === 'email', emailBad)]}>
            <Icon name="envelope.fill" size={16} color={emailBad ? 'danger' : 'textSecondary'} />
            <TextInput
              value={email}
              onChangeText={setEmail}
              onFocus={() => setFocused('email')}
              onBlur={() => setFocused(null)}
              placeholder="you@example.com"
              placeholderTextColor={theme.textSecondary}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              maxLength={254}
              style={[styles.input, { color: theme.text }]}
            />
            {emailOk ? <Icon name="checkmark.circle.fill" size={16} color="success" /> : null}
          </View>
          {emailBad ? (
            <AppText variant="caption" color="danger" style={styles.sectionTitle}>
              {t.support.errors.bad_email}
            </AppText>
          ) : null}
        </View>

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.row}>
            <View style={[styles.rowIcon, { backgroundColor: theme.accent }]}>
              <Icon name="iphone" size={15} color="accentText" />
            </View>
            <View style={styles.flex}>
              <AppText>{t.support.details}</AppText>
              <AppText variant="caption" color="textSecondary">
                {t.support.detailsHint}
              </AppText>
            </View>
            <Switch value={includeDetails} onValueChange={setIncludeDetails} />
          </View>
          {includeDetails ? (
            <>
              <View style={[styles.hr, { backgroundColor: theme.border }]} />
              <Pressable onPress={() => setShowDetails((v) => !v)} hitSlop={6} style={styles.disclosure} accessibilityRole="button">
                <AppText variant="caption" color="accent" style={styles.flex}>
                  {showDetails ? t.support.hideDetails : t.support.showDetails}
                </AppText>
                <Icon name={showDetails ? 'chevron.up' : 'chevron.down'} size={12} color="accent" />
              </Pressable>
              {showDetails ? (
                <Animated.View entering={FadeIn.duration(200)} style={[styles.detailsBox, { backgroundColor: theme.surfaceMuted }]}>
                  <AppText variant="caption" color="textSecondary" selectable style={styles.mono}>
                    {Object.entries(details)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join('\n')}
                  </AppText>
                </Animated.View>
              ) : null}
            </>
          ) : null}
        </View>

        <View style={styles.privacy}>
          <Icon name="lock.shield.fill" size={13} color="textSecondary" />
          <AppText variant="caption" color="textSecondary" style={styles.flex}>
            {t.support.privacy}
          </AppText>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Spacing.lg), borderTopColor: theme.border, backgroundColor: theme.background }]}>
        <Pressable
          onPress={send}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSend, busy: sending }}
          style={({ pressed }) => [
            styles.primary,
            { backgroundColor: canSend || sending ? theme.accent : theme.surfaceMuted, opacity: pressed ? 0.85 : 1 },
          ]}>
          {sending ? (
            <ActivityIndicator color={theme.accentText} />
          ) : (
            <>
              <Icon name="paperplane.fill" size={16} color={canSend ? 'accentText' : 'textSecondary'} />
              <AppText variant="bodyStrong" color={canSend ? 'accentText' : 'textSecondary'}>
                {t.support.send}
              </AppText>
            </>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingTop: Spacing.sm, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.sm },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, marginBottom: Spacing.sm },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 30 },
  close: { position: 'absolute', right: 0, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xl, gap: Spacing.xl },
  hero: { alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.md },
  heroIcon: { width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.xs },
  heroText: { paddingHorizontal: Spacing.md },
  center: { textAlign: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  section: { gap: Spacing.sm },
  sectionTitle: { paddingHorizontal: Spacing.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  tile: {
    flexBasis: '31%',
    flexGrow: 1,
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1.5,
  },
  tileLabel: { fontWeight: '600', fontSize: 14 },
  field: { borderRadius: Radius.md, borderWidth: 1.5 },
  message: { minHeight: 150, fontSize: 17, lineHeight: 22, padding: Spacing.lg },
  counter: { alignSelf: 'flex-end', paddingHorizontal: Spacing.lg, paddingBottom: Spacing.sm },
  emailField: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.lg },
  input: { flex: 1, fontSize: 17, paddingVertical: 14 },
  card: { borderRadius: Radius.md, borderWidth: StyleSheet.hairlineWidth, padding: Spacing.lg, gap: Spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  rowIcon: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  hr: { height: StyleSheet.hairlineWidth },
  disclosure: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  detailsBox: { borderRadius: Radius.sm, padding: Spacing.md },
  mono: { fontFamily: Fonts?.mono },
  privacy: { flexDirection: 'row', gap: Spacing.sm, paddingHorizontal: Spacing.xs, marginTop: -Spacing.md },
  footer: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  sentFooter: { paddingHorizontal: Spacing.lg },
  primary: { height: 52, borderRadius: Radius.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm },
  flex: { flex: 1 },
  sentBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.md, paddingHorizontal: Spacing.xl },
  sentBadge: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.sm },
  ticket: {
    alignItems: 'center',
    gap: 2,
    marginTop: Spacing.sm,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
