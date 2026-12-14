import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Chip } from '@/components/chip';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import { useAccount } from '@/features/account/session';
import { deviceDetails, sendSupportTicket, SUPPORT_CATEGORIES, SupportSendError, type SupportCategory } from '@/features/support/send';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_MESSAGE = 5;
const MAX_MESSAGE = 5000;

/** Contact support: a ticket that goes to the project's inbox; the answer comes by e-mail. */
export default function SupportScreen() {
  const theme = useTheme();
  const t = useT();
  const account = useAccount();
  const [category, setCategory] = useState<SupportCategory>('question');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState(account.email ?? '');
  const [includeDetails, setIncludeDetails] = useState(true);
  const [showDetails, setShowDetails] = useState(false);
  const [sending, setSending] = useState(false);
  const details = useMemo(() => deviceDetails(), []);

  const emailOk = EMAIL.test(email.trim());
  const canSend = !sending && message.trim().length >= MIN_MESSAGE && emailOk;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const ticket = await sendSupportTicket({ category, message, email, includeDetails });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(t.support.sentTitle, t.support.sentBody(ticket, email.trim()), [{ text: t.common.done, onPress: () => router.back() }]);
    } catch (e) {
      const code = e instanceof SupportSendError ? e.code : 'failed';
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert(t.support.failedTitle, t.support.errors[code]);
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={[styles.root, { backgroundColor: theme.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <AppText color="textSecondary">{t.common.cancel}</AppText>
        </Pressable>
        <AppText variant="bodyStrong">{t.support.title}</AppText>
        <Pressable onPress={send} disabled={!canSend} hitSlop={10}>
          {sending ? (
            <ActivityIndicator />
          ) : (
            <AppText variant="bodyStrong" color={canSend ? 'accent' : 'textSecondary'}>
              {t.support.send}
            </AppText>
          )}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AppText color="textSecondary">{t.support.intro}</AppText>

        <AppText variant="section" color="textSecondary">
          {t.support.topic}
        </AppText>
        <View style={styles.chips}>
          {SUPPORT_CATEGORIES.map((c) => (
            <Chip key={c} label={t.support.categories[c]} selected={c === category} onPress={() => setCategory(c)} />
          ))}
        </View>

        <AppText variant="section" color="textSecondary">
          {t.support.message}
        </AppText>
        <TextInput
          value={message}
          onChangeText={setMessage}
          placeholder={t.support.placeholders[category]}
          placeholderTextColor={theme.textSecondary}
          multiline
          maxLength={MAX_MESSAGE}
          textAlignVertical="top"
          style={[styles.message, { color: theme.text, backgroundColor: theme.surface }]}
        />

        <AppText variant="section" color="textSecondary">
          {t.support.replyTo}
        </AppText>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={theme.textSecondary}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          maxLength={254}
          style={[styles.input, { color: theme.text, backgroundColor: theme.surface }]}
        />
        {email.trim() && !emailOk ? (
          <AppText variant="caption" color="danger">
            {t.support.errors.bad_email}
          </AppText>
        ) : null}

        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <View style={styles.row}>
            <Icon name="doc.fill" size={18} color="accent" />
            <AppText style={styles.flex}>{t.support.details}</AppText>
            <Switch value={includeDetails} onValueChange={setIncludeDetails} />
          </View>
          {includeDetails ? (
            <Pressable onPress={() => setShowDetails((v) => !v)} hitSlop={6}>
              <AppText variant="caption" color="accent">
                {showDetails ? t.support.hideDetails : t.support.showDetails}
              </AppText>
            </Pressable>
          ) : null}
          {includeDetails && showDetails ? (
            <AppText variant="caption" color="textSecondary" selectable>
              {Object.entries(details)
                .map(([k, v]) => `${k}: ${v}`)
                .join('\n')}
            </AppText>
          ) : null}
        </View>
        <AppText variant="caption" color="textSecondary">
          {t.support.privacy}
        </AppText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.lg },
  content: { padding: Spacing.lg, paddingTop: 0, gap: Spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  message: { minHeight: 160, fontSize: 17, padding: Spacing.lg, borderRadius: Radius.md },
  input: { fontSize: 17, padding: Spacing.lg, borderRadius: Radius.md },
  card: { borderRadius: Radius.md, padding: Spacing.lg, gap: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  flex: { flex: 1 },
});
