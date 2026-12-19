import * as AppleAuthentication from 'expo-apple-authentication';
import { router, Stack } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { Illustrations, Ratio } from '@/constants/images';
import { Radius, Spacing } from '@/constants/theme';
import {
  AccountError,
  deleteAccount,
  diagnose,
  refreshProfile,
  signInWithApple,
  signInWithPassword,
  signOut,
  resendEmailCode,
  resetWithCode,
  sendResetCode,
  signUp,
  verifyEmailCode,
  useAccount,
} from '@/features/account/session';
import { openCustomerCenter, purchasesAvailable } from '@/features/account/purchases';
import { syncPurchases, useAiStatus } from '@/features/account/wallet';
import { setAgentEnabled, useAgent } from '@/features/agent/agent';
import { disableSync, enableSync, syncNow, useSync } from '@/features/sync/engine';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { formatWhen } from '@/lib/dates';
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
  /** After sign-up (or signing in unconfirmed): the e-mail code; after «forgot»: code + new password. */
  const [step, setStep] = useState<{ kind: 'confirm' | 'reset'; email: string } | null>(null);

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
      if (mode === 'signIn') {
        try {
          await signInWithPassword(email, password);
        } catch (e) {
          // Registered but never confirmed: send a fresh code and ask for it.
          if (e instanceof AccountError && e.message === tr().account.errors.notConfirmed) {
            await resendEmailCode(email).catch(() => {});
            setStep({ kind: 'confirm', email: email.trim() });
            return;
          }
          throw e;
        }
        return;
      }
      if ((await signUp(email, password)) === 'confirm') setStep({ kind: 'confirm', email: email.trim() });
    });

  const forgot = () =>
    run(async () => {
      if (!/\S+@\S+\.\S+/.test(email)) return void Alert.alert(tr().account.email);
      await sendResetCode(email);
      setStep({ kind: 'reset', email: email.trim() });
    });

  if (!accountsConfigured) {
    return <AppText color="danger">{t.account.notConfigured}</AppText>;
  }

  const input = [styles.input, { backgroundColor: theme.surface, color: theme.text }];

  if (step) return <CodeStep kind={step.kind} email={step.email} onBack={() => setStep(null)} />;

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
      {__DEV__ ? <DiagnoseLink /> : null}
    </View>
  );
}

/**
 * The 6-digit code from the e-mail: confirms a new account, or (kind «reset») sets a new password.
 * Either way a correct code signs in, and the account screen switches to the signed-in view.
 */
function CodeStep({ kind, email, onBack }: { kind: 'confirm' | 'reset'; email: string; onBack: () => void }) {
  const t = useT();
  const theme = useTheme();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  /** Seconds until «send again» works (Supabase allows one e-mail a minute). */
  const [wait, setWait] = useState(60);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const valid = code.length === 6 && (kind === 'confirm' || password.length >= 8);

  const submit = async (value = code) => {
    if (busy) return;
    setBusy(true);
    try {
      if (kind === 'confirm') await verifyEmailCode(email, value);
      else {
        await resetWithCode(email, value, password);
        Alert.alert(tr().account.passwordChanged);
      }
    } catch (e) {
      Alert.alert(e instanceof AccountError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (busy || wait > 0) return;
    setBusy(true);
    try {
      await (kind === 'confirm' ? resendEmailCode(email) : sendResetCode(email));
      setWait(60);
      Alert.alert(tr().account.resent);
    } catch (e) {
      Alert.alert(e instanceof AccountError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const input = [styles.input, { backgroundColor: theme.surface, color: theme.text }];

  return (
    <View style={styles.stack}>
      <Image source={Illustrations.mascot} style={[styles.codeArt, { aspectRatio: Ratio.mascot }]} contentFit="contain" transition={0} />
      <AppText variant="title" style={styles.center}>
        {kind === 'confirm' ? t.account.confirmTitle : t.account.resetTitle}
      </AppText>
      <AppText color="textSecondary" style={styles.center}>
        {kind === 'confirm' ? t.account.codeSent(email) : t.account.resetBody(email)}
      </AppText>
      <TextInput
        value={code}
        onChangeText={(v) => {
          const digits = v.replace(/\D/g, '').slice(0, 6);
          setCode(digits);
          // A confirmation needs nothing else: go as soon as the sixth digit is in (or pasted).
          if (kind === 'confirm' && digits.length === 6) void submit(digits);
        }}
        placeholder="000000"
        placeholderTextColor={theme.textSecondary}
        style={[...input, styles.code]}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={6}
        autoFocus
        accessibilityLabel={t.account.code}
      />
      {kind === 'reset' ? (
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder={t.account.newPassword}
          placeholderTextColor={theme.textSecondary}
          style={input}
          secureTextEntry
          textContentType="newPassword"
          autoComplete="new-password"
          onSubmitEditing={valid ? () => void submit() : undefined}
        />
      ) : null}
      <Pressable
        onPress={() => void submit()}
        disabled={!valid || busy}
        style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent, opacity: !valid || busy ? 0.4 : pressed ? 0.8 : 1 }]}>
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <AppText variant="bodyStrong" color="accentText">
            {kind === 'confirm' ? t.account.confirm : t.account.savePassword}
          </AppText>
        )}
      </Pressable>
      <Pressable onPress={resend} disabled={wait > 0 || busy} hitSlop={8}>
        <AppText color={wait > 0 ? 'textSecondary' : 'accent'} style={styles.center}>
          {wait > 0 ? t.account.resendIn(wait) : t.account.resend}
        </AppText>
      </Pressable>
      <Pressable onPress={onBack} hitSlop={8}>
        <AppText variant="caption" color="textSecondary" style={styles.center}>
          {kind === 'confirm' ? t.account.changeEmail : t.account.back}
        </AppText>
      </Pressable>
    </View>
  );
}

/** «Дейли пишет первым»: the server-side Daily (Pro, needs sync). Turning it on asks for consent. */
function AgentCard() {
  const t = useT();
  const theme = useTheme();
  const account = useAccount();
  const sync = useSync();
  const agent = useAgent();
  const [busy, setBusy] = useState(false);

  const apply = async (on: boolean) => {
    setBusy(true);
    const r = await setAgentEnabled(on);
    setBusy(false);
    if (r === 'no_permission') Alert.alert(tr().agent.noPermission);
    else if (r === 'failed') Alert.alert(tr().agent.failed);
  };

  const toggle = (on: boolean) => {
    const s = tr().agent;
    if (!on) return void apply(false);
    if (!account.pro) return void router.push('/paywall');
    if (!sync.enabled) return void Alert.alert(s.needSync);
    Alert.alert(s.enableTitle, s.enableBody, [
      { text: tr().common.cancel, style: 'cancel' },
      { text: s.enable, onPress: () => void apply(true) },
    ]);
  };

  return (
    <>
      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        <View style={styles.row}>
          <Icon name="sparkles" size={22} color="accent" />
          <AppText style={styles.flex}>{t.agent.toggle}</AppText>
          {busy ? <ActivityIndicator /> : <Switch value={!!agent.enabled} onValueChange={toggle} />}
        </View>
      </View>
      <AppText variant="caption" color="textSecondary" style={styles.note}>
        {t.agent.hint}
      </AppText>
    </>
  );
}

/** Sync between devices: a switch, the state of the last run and «Sync now». */
function SyncCard() {
  const t = useT();
  const theme = useTheme();
  const account = useAccount();
  const sync = useSync();

  const toggle = (on: boolean) => {
    const s = tr().sync;
    if (on) {
      if (!account.pro) return void router.push('/paywall');
      Alert.alert(s.enableTitle, s.enableBody, [
        { text: tr().common.cancel, style: 'cancel' },
        { text: s.enable, onPress: () => void enableSync() },
      ]);
    } else {
      Alert.alert(s.disableTitle, s.disableBody, [
        { text: tr().common.cancel, style: 'cancel' },
        { text: s.disable, style: 'destructive', onPress: () => void disableSync() },
      ]);
    }
  };

  const status = !sync.enabled
    ? null
    : sync.phase === 'syncing'
      ? t.sync.syncing
      : sync.phase === 'offline'
        ? t.sync.offline
        : sync.phase === 'pro_required'
          ? t.sync.proRequired
          : sync.phase === 'error'
            ? t.sync.failed
            : sync.lastAt
              ? t.sync.syncedAt(formatWhen(sync.lastAt))
              : t.sync.never;

  return (
    <>
      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        <View style={styles.row}>
          <Icon name="arrow.triangle.2.circlepath" size={22} color="accent" />
          <AppText style={styles.flex}>{t.sync.toggle}</AppText>
          <Switch value={sync.enabled} onValueChange={toggle} />
        </View>
        {sync.enabled ? (
          <>
            <View style={[styles.sep, { backgroundColor: theme.border }]} />
            <Pressable
              onPress={() => void syncNow()}
              disabled={sync.phase === 'syncing'}
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
              {sync.phase === 'syncing' ? <ActivityIndicator /> : <Icon name="arrow.clockwise" size={20} color="accent" />}
              <View style={styles.flex}>
                <AppText color="accent">{t.sync.now}</AppText>
                {status ? (
                  <AppText variant="caption" color={sync.phase === 'error' ? 'danger' : 'textSecondary'}>
                    {status}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
          </>
        ) : null}
      </View>
      <AppText variant="caption" color="textSecondary" style={styles.note}>
        {t.sync.hint}
      </AppText>
    </>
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
  const ai = useAiStatus();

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
        {ai && (ai.pro || ai.bought > 0) ? (
          <>
            <View style={[styles.sep, { backgroundColor: theme.border }]} />
            <View style={styles.row}>
              <Icon name="sparkles" size={22} color="accent" />
              <AppText style={styles.flex}>{t.paywall.credits}</AppText>
              <AppText variant="bodyStrong" color="textSecondary">
                {ai.monthLeft + ai.bought}
              </AppText>
            </View>
          </>
        ) : null}
        <View style={[styles.sep, { backgroundColor: theme.border }]} />
        <Pressable onPress={() => router.push('/paywall')} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
          <Icon name={account.pro ? 'plus.circle.fill' : 'star.circle.fill'} size={22} color="accent" />
          <AppText color="accent" style={styles.flex}>
            {account.pro ? t.account.buyCredits : t.account.getPro}
          </AppText>
          <Icon name="chevron.right" size={14} color="textSecondary" />
        </Pressable>
        {account.pro && purchasesAvailable() ? (
          <>
            <View style={[styles.sep, { backgroundColor: theme.border }]} />
            <Pressable
              onPress={() =>
                openCustomerCenter()
                  .then(() => syncPurchases())
                  .catch((e) => console.warn('[account] customer center', e))
              }
              style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
              <Icon name="gearshape.fill" size={22} color="accent" />
              <AppText color="accent" style={styles.flex}>
                {t.account.manage}
              </AppText>
              <Icon name="chevron.right" size={14} color="textSecondary" />
            </Pressable>
          </>
        ) : null}
      </View>
      <AppText variant="caption" color="textSecondary" style={styles.note}>
        {t.account.proHint}
      </AppText>

      <SyncCard />
      <AgentCard />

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
      {__DEV__ ? <DiagnoseLink /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: Spacing.lg, paddingBottom: 60 },
  stack: { gap: Spacing.md },
  center: { textAlign: 'center' },
  lock: { alignSelf: 'center', width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.md },
  codeArt: { height: 120, alignSelf: 'center' },
  code: { fontSize: 28, letterSpacing: 10, textAlign: 'center', fontVariant: ['tabular-nums'] },
  apple: { height: 50 },
  input: { height: 50, borderRadius: Radius.md, paddingHorizontal: Spacing.md, fontSize: 17 },
  primary: { height: 50, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: Radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingVertical: 14 },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: 52 },
  note: { paddingHorizontal: Spacing.xs },
});
