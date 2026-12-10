import * as AppleAuthentication from 'expo-apple-authentication';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import {
  AccountError,
  deleteAccount,
  diagnose,
  refreshProfile,
  resetPassword,
  signInWithApple,
  signInWithPassword,
  signOut,
  signUp,
  useAccount,
} from '@/features/account/session';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { accountsConfigured } from '@/lib/supabase';

/** Sign in (Apple or e-mail + password) or, when signed in, plan, sign out and delete. */
export default function AccountScreen() {
  const t = useT();
  const theme = useTheme();
  const account = useAccount();

  useEffect(() => {
    if (account.status === 'signedIn') void refreshProfile();
  }, [account.status]);

  return (
    <>
      <Stack.Screen
        options={{
          title: account.status === 'signedIn' ? t.account.title : t.account.signInTitle,
          headerRight: () => (
            <Pressable onPress={() => router.back()} hitSlop={10}>
              <AppText variant="bodyStrong" color="accent">
                {t.common.done}
              </AppText>
            </Pressable>
          ),
        }}
      />
      <KeyboardAvoidingView behavior="padding" style={[styles.flex, { backgroundColor: theme.background }]}>
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {account.status === 'loading' ? <ActivityIndicator /> : account.status === 'signedIn' ? <SignedIn /> : <SignIn />}
        </ScrollView>
      </KeyboardAvoidingView>
    </>
  );
}

function SignIn() {
  const t = useT();
  const theme = useTheme();
  const scheme = useColorScheme();
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    AppleAuthentication.isAvailableAsync().then(setAppleAvailable, () => setAppleAvailable(false));
  }, []);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert(e instanceof AccountError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const valid = /\S+@\S+\.\S+/.test(email) && password.length >= 8;

  const submit = () =>
    run(async () => {
      if (mode === 'signIn') return signInWithPassword(email, password);
      const res = await signUp(email, password);
      if (res === 'confirm') {
        Alert.alert(tr().account.confirmTitle, tr().account.confirmBody(email.trim()));
        setMode('signIn');
      }
    });

  const forgot = () =>
    run(async () => {
      if (!/\S+@\S+\.\S+/.test(email)) return void Alert.alert(tr().account.email);
      await resetPassword(email);
      Alert.alert(tr().account.resetSent);
    });

  if (!accountsConfigured) {
    return <AppText color="danger">{t.account.notConfigured}</AppText>;
  }

  const input = [styles.input, { backgroundColor: theme.surface, color: theme.text }];

  return (
    <View style={styles.stack}>
      <View style={[styles.lock, { backgroundColor: theme.surface }]}>
        <Icon name="lock.shield.fill" size={34} color="accent" />
      </View>
      <AppText color="textSecondary" style={styles.center}>
        {t.account.why}
      </AppText>

      {appleAvailable ? (
        <>
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
            buttonStyle={
              scheme === 'dark' ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
            }
            cornerRadius={Radius.lg}
            style={styles.apple}
            onPress={() => run(async () => void (await signInWithApple()))}
          />
          <AppText variant="caption" color="textSecondary" style={styles.center}>
            {t.account.or}
          </AppText>
        </>
      ) : null}

      <TextInput
        value={email}
        onChangeText={setEmail}
        placeholder={t.account.email}
        placeholderTextColor={theme.textSecondary}
        style={input}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        textContentType="emailAddress"
        autoComplete="email"
      />
      <TextInput
        value={password}
        onChangeText={setPassword}
        placeholder={t.account.password}
        placeholderTextColor={theme.textSecondary}
        style={input}
        secureTextEntry
        textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
        autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
        onSubmitEditing={valid ? submit : undefined}
      />
      <Pressable
        onPress={submit}
        disabled={!valid || busy}
        style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent, opacity: !valid || busy ? 0.4 : pressed ? 0.8 : 1 }]}>
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <AppText variant="bodyStrong" color="accentText">
            {mode === 'signIn' ? t.account.signIn : t.account.signUp}
          </AppText>
        )}
      </Pressable>
      <Pressable onPress={() => setMode(mode === 'signIn' ? 'signUp' : 'signIn')} hitSlop={8}>
        <AppText color="accent" style={styles.center}>
          {mode === 'signIn' ? t.account.noAccount : t.account.haveAccount}
        </AppText>
      </Pressable>
      {mode === 'signIn' ? (
        <Pressable onPress={forgot} hitSlop={8}>
          <AppText variant="caption" color="textSecondary" style={styles.center}>
            {t.account.forgot}
          </AppText>
        </Pressable>
      ) : null}
      <DiagnoseLink />
    </View>
  );
}

/** Runs the sign-in chain check and shows each step; a screenshot of it pinpoints the problem. */
async function runDiagnostics() {
  const lines = await diagnose().catch((e) => [`FAIL  ${String(e)}`]);
  Alert.alert(tr().account.diagnoseTitle, lines.join('\n'));
}

function DiagnoseLink() {
  const t = useT();
  return (
    <Pressable onPress={runDiagnostics} hitSlop={8}>
      <AppText variant="caption" color="textSecondary" style={styles.center}>
        {t.account.diagnose}
      </AppText>
    </Pressable>
  );
}

function SignedIn() {
  const t = useT();
  const theme = useTheme();
  const account = useAccount();

  const until = account.proUntil ? new Date(account.proUntil) : null;
  const planLabel = !account.pro
    ? t.account.free
    : until && until.getFullYear() < 2100
      ? t.account.proUntil(t.dates.withYear(t.dates.dayMonth(until.getDate(), t.dates.monthsGen[until.getMonth()]), until.getFullYear()))
      : t.account.proForever;

  const askSignOut = () =>
    Alert.alert(t.account.signOutConfirm, undefined, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.account.signOut, style: 'destructive', onPress: () => void signOut() },
    ]);

  const askDelete = () =>
    Alert.alert(t.account.delete, t.account.deleteConfirm, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAccount();
            Alert.alert(tr().account.deleted);
          } catch (e) {
            Alert.alert(e instanceof AccountError ? e.message : String(e));
          }
        },
      },
    ]);

  return (
    <View style={styles.stack}>
      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        <View style={styles.row}>
          <Icon name="person.crop.circle.fill" size={22} color="accent" />
          <View style={styles.flex}>
            <AppText variant="caption" color="textSecondary">
              {t.account.signedInAs}
            </AppText>
            <AppText numberOfLines={1}>{account.email ?? 'Apple ID'}</AppText>
          </View>
        </View>
        <View style={[styles.sep, { backgroundColor: theme.border }]} />
        <View style={styles.row}>
          <Icon name={account.pro ? 'star.fill' : 'star'} size={22} color="accent" />
          <AppText style={styles.flex}>{t.account.plan}</AppText>
          <AppText variant="bodyStrong" color={account.pro ? 'accent' : 'textSecondary'}>
            {planLabel}
          </AppText>
        </View>
      </View>
      <AppText variant="caption" color="textSecondary" style={styles.note}>
        {t.account.proHint}
      </AppText>

      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        <Pressable onPress={askSignOut} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="rectangle.portrait.and.arrow.right" size={20} color="accent" />
          <AppText style={styles.flex}>{t.account.signOut}</AppText>
        </Pressable>
        <View style={[styles.sep, { backgroundColor: theme.border }]} />
        <Pressable onPress={askDelete} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="trash" size={20} color="danger" />
          <AppText color="danger" style={styles.flex}>
            {t.account.delete}
          </AppText>
        </Pressable>
      </View>
      <DiagnoseLink />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: Spacing.lg, paddingBottom: 60 },
  stack: { gap: Spacing.md },
  center: { textAlign: 'center' },
  lock: { alignSelf: 'center', width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.md },
  apple: { height: 50 },
  input: { height: 50, borderRadius: Radius.md, paddingHorizontal: Spacing.md, fontSize: 17 },
  primary: { height: 50, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: Radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingVertical: 14 },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: 52 },
  note: { paddingHorizontal: Spacing.xs },
});
