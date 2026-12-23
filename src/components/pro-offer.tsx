import * as Haptics from 'expo-haptics';
import { Image, type ImageSource } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { PlanArt } from '@/constants/images';
import { Radius, Spacing } from '@/constants/theme';
import { buy, loadOffer, purchasesAvailable, restore, type Offer, type Plan } from '@/features/account/purchases';
import { useAccount } from '@/features/account/session';
import { syncPurchases, useAiStatus } from '@/features/account/wallet';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';
import { noteTrouble } from '@/lib/trouble';

import { AppText } from './app-text';
import { Icon } from './icon';

/** Apple's standard licence agreement; our own privacy policy comes from EXPO_PUBLIC_PRIVACY_URL. */
const TERMS_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL ?? '';

/**
 * The plans as cards with pictures (Pro for a year, for a month, the free plan) and the AI credit
 * packs; a tap on a card buys it. Shared by the paywall and the assistant tab on the free plan.
 * `onPro` runs once Pro is on (the paywall closes itself).
 */
export function ProOffer({ onPro }: { onPro?: () => void }) {
  const t = useT();
  const theme = useTheme();
  const account = useAccount();
  const ai = useAiStatus();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [loadFailed, setLoadFailed] = useState(() => !purchasesAvailable());
  const [busy, setBusy] = useState<string | null>(null);
  const signedIn = account.status === 'signedIn';
  const pro = ai?.pro ?? account.pro;

  useEffect(() => {
    if (!purchasesAvailable()) return;
    loadOffer()
      .then(setOffer)
      .catch((e) => {
        console.warn('[offer]', e);
        setLoadFailed(true);
      });
  }, []);

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      console.warn('[offer]', e);
      noteTrouble();
      Alert.alert(tr().paywall.failed, e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const subscribe = (key: string, plan: Plan) =>
    run(key, async () => {
      if ((await buy({ pkg: plan.pkg })) === 'cancelled') return;
      const next = await syncPurchases({ waitForChange: true });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(next?.pro ? tr().paywall.thanksPro : tr().paywall.pending);
      if (next?.pro) onPro?.();
    });

  const buyPack = (pack: Offer['packs'][number]) =>
    run(pack.id, async () => {
      const before = ai?.bought ?? 0;
      if ((await buy({ product: pack.product })) === 'cancelled') return;
      const next = await syncPurchases({ waitForChange: true });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(next && next.bought > before ? tr().paywall.thanksPack(pack.credits) : tr().paywall.pending);
    });

  const doRestore = () =>
    run('restore', async () => {
      await restore();
      await syncPurchases();
      Alert.alert(tr().paywall.restored);
    });

  if (!signedIn) return null;
  if (loadFailed) {
    return (
      <AppText color="textSecondary" style={styles.center}>
        {t.paywall.unavailable}
      </AppText>
    );
  }
  if (!offer) return <ActivityIndicator style={styles.loading} />;

  const trialNote = (plan: Plan) => (plan.trial ? t.paywall.trial(plan.trial.n, plan.trial.unit) : null);

  return (
    <View style={styles.stack}>
      {!pro && offer.annual ? (
        <PlanCard
          art={PlanArt.annual}
          title={t.paywall.planAnnual}
          price={t.paywall.perYear(offer.annual.pkg.product.priceString)}
          note={trialNote(offer.annual) ?? (offer.annual.pkg.product.pricePerMonthString ? t.paywall.perMonth(offer.annual.pkg.product.pricePerMonthString) : null)}
          badge={offer.monthly ? t.paywall.best : null}
          body={t.paywall.proPerks}
          highlight
          busy={busy === 'annual'}
          onPress={() => subscribe('annual', offer.annual!)}
        />
      ) : null}
      {!pro && offer.monthly ? (
        <PlanCard
          art={PlanArt.monthly}
          title={t.paywall.planMonthly}
          price={t.paywall.perMonth(offer.monthly.pkg.product.priceString)}
          note={trialNote(offer.monthly)}
          badge={null}
          body={t.paywall.proPerks}
          busy={busy === 'monthly'}
          onPress={() => subscribe('monthly', offer.monthly!)}
        />
      ) : null}
      {!pro ? <PlanCard art={PlanArt.free} title={t.paywall.planFree} price={null} note={null} badge={t.paywall.current} body={t.paywall.freePerks} /> : null}

      {offer.packs.length > 0 ? (
        <View style={styles.block}>
          <AppText variant="section" color="textSecondary">
            {t.paywall.packsTitle}
          </AppText>
          <View style={styles.packs}>
            {offer.packs.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => buyPack(p)}
                disabled={!!busy}
                style={({ pressed }) => [styles.pack, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}>
                <Icon name="sparkles" size={22} color="accent" />
                <AppText variant="bodyStrong">{t.paywall.pack(p.credits)}</AppText>
                {busy === p.id ? (
                  <ActivityIndicator />
                ) : (
                  <AppText variant="bodyStrong" color="accent">
                    {p.product.priceString}
                  </AppText>
                )}
              </Pressable>
            ))}
          </View>
          <AppText variant="caption" color="textSecondary">
            {t.paywall.packsHint}
          </AppText>
        </View>
      ) : null}

      <Pressable onPress={doRestore} disabled={!!busy} hitSlop={8} style={styles.link}>
        {busy === 'restore' ? <ActivityIndicator /> : <AppText color="accent">{t.paywall.restore}</AppText>}
      </Pressable>
      <AppText variant="caption" color="textSecondary" style={styles.center}>
        {t.paywall.terms}
      </AppText>
      <View style={styles.links}>
        <Pressable onPress={() => WebBrowser.openBrowserAsync(TERMS_URL)} hitSlop={8}>
          <AppText variant="caption" color="accent">
            {t.paywall.termsLink}
          </AppText>
        </Pressable>
        {PRIVACY_URL ? (
          <Pressable onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL)} hitSlop={8}>
            <AppText variant="caption" color="accent">
              {t.paywall.privacyLink}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function PlanCard({
  art,
  title,
  price,
  note,
  badge,
  body,
  highlight,
  busy,
  onPress,
}: {
  art: ImageSource;
  title: string;
  price: string | null;
  note: string | null;
  badge: string | null;
  body: string;
  highlight?: boolean;
  busy?: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const content = (
    <>
      <Image source={art} style={styles.art} contentFit="contain" transition={0} />
      <View style={styles.flex}>
        <View style={styles.titleRow}>
          <AppText variant="bodyStrong" style={styles.flexShrink}>
            {title}
          </AppText>
          {badge ? (
            <View style={[styles.badge, { backgroundColor: onPress ? theme.accent : theme.surfaceMuted }]}>
              <AppText variant="caption" color={onPress ? 'accentText' : 'textSecondary'} style={styles.bold}>
                {badge}
              </AppText>
            </View>
          ) : null}
        </View>
        {price ? <AppText variant="bodyStrong">{price}</AppText> : null}
        {note ? (
          <AppText variant="caption" color="accent">
            {note}
          </AppText>
        ) : null}
        <AppText variant="caption" color="textSecondary">
          {body}
        </AppText>
      </View>
      {onPress ? busy ? <ActivityIndicator /> : <Icon name="chevron.right" size={14} color="textSecondary" /> : null}
    </>
  );
  const cardStyle = [styles.card, { backgroundColor: theme.surface, borderColor: highlight ? theme.accent : 'transparent' }];
  if (!onPress) return <View style={cardStyle}>{content}</View>;
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      disabled={busy}
      style={({ pressed }) => [...cardStyle, { opacity: pressed ? 0.8 : 1 }]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.md },
  flex: { flex: 1, gap: 2 },
  flexShrink: { flexShrink: 1 },
  center: { textAlign: 'center' },
  bold: { fontWeight: '600' },
  loading: { marginVertical: Spacing.xl },
  card: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.lg, borderWidth: 2 },
  art: { width: 88, height: 88 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.pill },
  block: { gap: Spacing.sm, marginTop: Spacing.sm },
  packs: { flexDirection: 'row', gap: Spacing.md },
  pack: { flex: 1, alignItems: 'center', gap: Spacing.xs, paddingVertical: Spacing.lg, borderRadius: Radius.lg },
  link: { alignSelf: 'center', paddingVertical: Spacing.sm },
  links: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.lg },
});
