import { Image } from 'expo-image';
import type { SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, useReducedMotion } from 'react-native-reanimated';

import { Illustrations, Ratio, type IllustrationName } from '@/constants/images';
import { Spacing } from '@/constants/theme';

import { AppText } from './app-text';
import { Icon } from './icon';

/**
 * Empty screen: an illustration (or an icon for minor cases), a title and a hint.
 * `compact` makes the picture smaller for places with less room (a single day, a list).
 */
export function EmptyState({
  icon,
  image,
  title,
  hint,
  compact,
  children,
}: {
  icon?: SymbolViewProps['name'];
  image?: IllustrationName;
  title: string;
  hint?: string;
  compact?: boolean;
  /** Extra content under the text (e.g. suggestion chips). */
  children?: ReactNode;
}) {
  const reduced = useReducedMotion();
  const width = compact ? 180 : 250;

  return (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(350)} style={[styles.wrap, image ? styles.wrapImage : null]}>
      {image ? (
        <Animated.View
          entering={reduced ? undefined : FadeInDown.duration(500).easing(Easing.bezier(0.22, 1, 0.36, 1))}>
          <Image
            source={Illustrations[image]}
            style={{ width, height: width / Ratio[image] }}
            contentFit="contain"
            transition={0}
            accessibilityIgnoresInvertColors
          />
        </Animated.View>
      ) : icon ? (
        <Icon name={icon} size={44} color="textSecondary" />
      ) : null}
      <View style={styles.texts}>
        <AppText variant={image ? 'title' : 'bodyStrong'} style={styles.center}>
          {title}
        </AppText>
        {hint ? (
          <AppText color="textSecondary" style={[styles.center, styles.hint]}>
            {hint}
          </AppText>
        ) : null}
      </View>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 40, gap: Spacing.sm },
  wrapImage: { paddingTop: Spacing.xl, gap: Spacing.lg },
  texts: { alignItems: 'center', gap: Spacing.xs, maxWidth: 320 },
  center: { textAlign: 'center' },
  hint: { fontSize: 15, lineHeight: 21 },
});
