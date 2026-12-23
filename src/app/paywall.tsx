import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { ProOffer } from '@/components/pro-offer';
import { Illustrations, Ratio } from '@/constants/images';
import { Radius, Spacing } from '@/constants/theme';
import { useAccount } from '@/features/account/session';
import { syncPurchases, useAiStatus } from '@/features/account/wallet';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

/**
 * Daily Pro and AI credit packs. Pro: the assistant and dictation without the daily limit, with a
 * monthly allowance of AI credits; packs top the credits up and never expire. The plans and packs
 * themselves are ProOffer (shared with the assistant tab); purchases go through the App Store
 * (RevenueCat) and the server grants them (features/account/wallet.ts).
 */
export default function PaywallScreen() {
  const t = useT();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const account = useAccount();
  const ai = useAiStatus();
  const signedIn = account.status === 'signedIn';
  const pro = ai?.pro ?? account.pro;

  useEffect(() => {
    if (signedIn) void syncPurchases();
  }, [signedIn]);

  const resets = ai?.resetsAt ? new Date(ai.resetsAt) : null;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.md, paddingBottom: insets.bottom + Spacing.xl }]}>
        <View style={styles.top}>
          <Image source={Illustrations.mascot} style={[styles.hero, { aspectRatio: Ratio.mascot }]} contentFit="contain" transition={0} />
          <Pressable onPress={() => router.back()} hitSlop={12} style={[styles.close, { backgroundColor: theme.surfaceMuted }]} accessibilityLabel={t.common.close}>
            <Icon name="xmark" size={14} color="textSecondary" />
          </Pressable>
        </View>
        <AppText variant="largeTitle" style={styles.center}>
          {pro ? t.paywall.youArePro : t.paywall.title}
        </AppText>
        <AppText color="textSecondary" style={styles.center}>
          {t.paywall.subtitle}
        </AppText>

        {!pro ? (
          <View style={styles.perks}>
            {t.paywall.perks.map((p) => (
              <View key={p} style={styles.perk}>
                <Icon name="checkmark.circle.fill" size={20} color="accent" />
                <AppText style={styles.flex}>{p}</AppText>
              </View>
            ))}
          </View>
        ) : null}

        {!pro ? (
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <AppText variant="bodyStrong">{t.paywall.creditsTitle}</AppText>
            <AppText variant="caption" color="textSecondary">
              {t.paywall.creditsHint}
            </AppText>
            <AppText variant="bodyStrong">{t.paywall.freeTitle}</AppText>
            {t.paywall.freeList.map((p) => (
              <AppText key={p} variant="caption" color="textSecondary">
                {`• ${p}`}
              </AppText>
            ))}
          </View>
        ) : null}

        {signedIn && ai && (ai.pro || ai.bought > 0) ? (
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <AppText variant="bodyStrong">{t.paywall.credits}</AppText>
            {ai.pro ? <AppText>{t.paywall.monthLeft(ai.monthLeft, ai.monthTotal)}</AppText> : null}
            {ai.bought > 0 ? <AppText>{t.paywall.bought(ai.bought)}</AppText> : null}
            {ai.pro && resets ? (
              <AppText variant="caption" color="textSecondary">
                {t.paywall.resets(t.dates.dayMonth(resets.getDate(), t.dates.monthsGen[resets.getMonth()]))}
              </AppText>
            ) : null}
            {ai.pro ? (
              <AppText variant="caption" color="textSecondary">
                {t.paywall.creditsHint}
              </AppText>
            ) : null}
          </View>
        ) : null}

        {signedIn ? (
          <ProOffer onPro={() => router.back()} />
        ) : (
          <View style={styles.block}>
            <AppText color="textSecondary" style={styles.center}>
              {t.paywall.signInFirst}
            </AppText>
            <Pressable onPress={() => router.push('/account')} style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}>
              <AppText variant="bodyStrong" color="accentText">
                {t.paywall.signIn}
              </AppText>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: Spacing.lg, gap: Spacing.md },
  top: { alignItems: 'center' },
  hero: { height: 150 },
  close: { position: 'absolute', top: 0, right: 0, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  perks: { gap: Spacing.sm, paddingVertical: Spacing.sm },
  perk: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  block: { gap: Spacing.sm, marginTop: Spacing.sm },
  card: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.xs },
  primary: { height: 54, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.xs },
});
