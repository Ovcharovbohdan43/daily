import * as Haptics from 'expo-haptics';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';
import { HOUR } from '@/lib/dates';
import { showToast } from '@/lib/toast';

import { AppText } from './app-text';
import { Icon } from './icon';

/** iOS looks for an update by itself only on a cold start; an app kept open looks this often on return. */
const CHECK_EVERY_MS = HOUR;
let lastCheck = Date.now();

async function checkOnReturn(): Promise<void> {
  if (__DEV__ || !Updates.isEnabled || Date.now() - lastCheck < CHECK_EVERY_MS) return;
  lastCheck = Date.now();
  try {
    if ((await Updates.checkForUpdateAsync()).isAvailable) await Updates.fetchUpdateAsync();
  } catch (e) {
    // Offline or the server is busy: the next return or launch tries again.
    console.warn('[updates] check', e);
  }
}

/**
 * «Доступно обновление»: shown on Today once an over-the-air update is downloaded, so a restart is
 * instant. Closed or ignored, the update still applies by itself on the next launch.
 */
export function UpdateCard() {
  const theme = useTheme();
  const t = useT();
  const { isUpdatePending, downloadedUpdate } = Updates.useUpdates();
  const [closedId, setClosedId] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void checkOnReturn();
    });
    return () => sub.remove();
  }, []);

  const id = downloadedUpdate?.updateId ?? 'pending';
  if (!isUpdatePending || closedId === id) return null;

  const restart = async () => {
    setRestarting(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await Updates.reloadAsync();
    } catch (e) {
      console.warn('[updates] reload', e);
      setRestarting(false);
      showToast(t.today.updateFailed);
    }
  };

  return (
    <Animated.View entering={FadeIn.duration(250)} exiting={FadeOut.duration(200)} style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={[styles.badge, { backgroundColor: `${theme.accent}22` }]}>
        <Icon name="arrow.down.circle.fill" size={20} color="accent" />
      </View>
      <View style={styles.text}>
        <AppText variant="bodyStrong">{t.today.updateTitle}</AppText>
        <AppText variant="caption" color="textSecondary">
          {t.today.updateBody}
        </AppText>
        <Pressable
          onPress={restart}
          disabled={restarting}
          hitSlop={8}
          style={[styles.action, { backgroundColor: theme.accent, opacity: restarting ? 0.6 : 1 }]}
          accessibilityRole="button">
          <AppText variant="caption" color="accentText" style={styles.actionText}>
            {t.today.updateAction}
          </AppText>
        </Pressable>
      </View>
      <Pressable onPress={() => setClosedId(id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t.common.close}>
        <Icon name="xmark.circle.fill" size={20} color="textSecondary" />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.lg, marginTop: Spacing.md },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 4 },
  action: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.pill, marginTop: 6 },
  actionText: { fontWeight: '600' },
});
