import * as Notifications from 'expo-notifications';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ScrollView, Text, useColorScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ActionSheetHost } from '@/components/action-sheet-host';
import { LaunchScreen } from '@/components/launch-screen';
import { Onboarding } from '@/components/onboarding';
import { PromptHost } from '@/components/prompt-host';
import { UndoToast } from '@/components/undo-toast';
import { getMeta, initDatabase, setMeta } from '@/db/client';
import { startAccount } from '@/features/account/session';
import { startBilling } from '@/features/account/wallet';
import { startSync } from '@/features/sync/engine';
import { startWidgets } from '@/features/widgets';
import { AppIntentsHost } from '@/features/intents/host';
import { loadAccent } from '@/features/appearance/accent';
import { startBriefs } from '@/features/reminders/brief';
import { startAgent } from '@/features/agent/agent';
import { loadSounds } from '@/features/sounds/sounds';
import { startComeback } from '@/features/comeback/comeback';
import { countLaunch } from '@/features/review/ask';
import { isOnboarded } from '@/features/onboarding/state';
import { tr, useT } from '@/i18n';
import { loadLang } from '@/i18n/persist';
import { handleNotificationResponse, requestPermission, startReminderEngine } from '@/features/reminders';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [launching, setLaunching] = useState(true);
  const endLaunch = useCallback(() => setLaunching(false), []);
  const [booted, setBooted] = useState(false);
  const [langReady, setLangReady] = useState(false);
  return (
    <View style={{ flex: 1 }}>
      <App onLang={() => setLangReady(true)} onBooted={() => setBooted(true)} />
      {launching ? <LaunchScreen ready={booted} langReady={langReady || booted} onDone={endLaunch} /> : null}
    </View>
  );
}

/** Everything behind the launch screen: boot, onboarding or the app itself. */
function App({ onBooted, onLang }: { onBooted: () => void; onLang: () => void }): ReactNode {
  const scheme = useColorScheme();
  const t = useT();
  const [ready, setReady] = useState(false);
  /** null until known; false shows the intro instead of the app. */
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const lastResponse = Notifications.useLastNotificationResponse();

  useEffect(() => {
    (async () => {
      // Only the database blocks the UI; everything else runs in the background.
      try {
        await withTimeout(initDatabase(), 10_000, tr().boot.dbTimeout);
        await Promise.all([loadAccent().catch(() => {}), loadLang().catch(() => {}).then(onLang)]);
        void loadSounds().catch(() => {});
        setOnboarded(await isOnboarded().catch(() => true));
        await startComeback().catch((e) => console.warn('[boot] comeback', e));
        void countLaunch().catch(() => {});
        startAccount();
        startBilling();
        startSync();
        startWidgets();
        startBriefs();
        startAgent();
        setReady(true);
      } catch (e) {
        console.error('[boot] database', e);
        setBootError(String(e instanceof Error ? e.stack ?? e.message : e));
      } finally {
        // The launch screen takes over from the native splash and fades out once we are ready.
        onBooted();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boot runs once
  }, []);

  useEffect(() => {
    if (!ready) return;
    (async () => {
      try {
        await startReminderEngine();
        // The intro asks for permission itself, with an explanation first.
        if (onboarded && !(await getMeta('asked_notifications'))) {
          await requestPermission();
          await setMeta('asked_notifications', '1');
        }
      } catch (e) {
        console.error('[boot] reminders', e);
      }
    })();
  }, [ready, onboarded]);

  // Cold start from a notification: apply the action / open the task once the router is ready.
  useEffect(() => {
    if (ready && lastResponse) {
      handleNotificationResponse(lastResponse, { navigate: true }).catch((e) => console.warn(e));
    }
  }, [ready, lastResponse]);

  if (bootError) {
    return (
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 80 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', marginBottom: 12 }}>{t.boot.error}</Text>
        {/* The stack trace is for development; people get a plain next step instead. */}
        {__DEV__ ? (
          <Text selectable style={{ fontFamily: 'Menlo', fontSize: 12 }}>
            {bootError}
          </Text>
        ) : (
          <Text style={{ fontSize: 16 }}>{t.boot.hint}</Text>
        )}
      </ScrollView>
    );
  }
  if (!ready) return null;

  if (!onboarded) {
    return (
      <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
        <Onboarding onDone={() => setOnboarded(true)} />
      </ThemeProvider>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="add" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="task/[id]" options={{ presentation: 'modal', title: t.task.title }} />
          <Stack.Screen name="settings" options={{ presentation: 'modal', title: t.settings.title }} />
          <Stack.Screen name="list/[id]" options={{ title: '', headerBackTitle: t.lists.title }} />
          <Stack.Screen name="list-edit" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="template-edit" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="support" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="stats" options={{ presentation: 'modal', title: t.stats.title }} />
          <Stack.Screen name="journal" options={{ presentation: 'modal', title: t.journal.title }} />
          <Stack.Screen name="account" options={{ presentation: 'modal', title: t.account.title }} />
          <Stack.Screen name="ai-review" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="morning" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="evening" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="plan" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="week" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="onboarding" options={{ presentation: 'fullScreenModal', headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="assistant-intro" options={{ presentation: 'fullScreenModal', headerShown: false }} />
          <Stack.Screen name="memory" options={{ presentation: 'modal', title: t.memory.title }} />
          <Stack.Screen name="paywall" options={{ presentation: 'modal', headerShown: false }} />
        </Stack>
        <AppIntentsHost />
        <UndoToast />
        <ActionSheetHost />
        <PromptHost />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), ms))]);
}
