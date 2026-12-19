import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { AppText } from './app-text';

/** Tab screen shell: large title + subtitle, themed background. */
export function Screen({
  title,
  subtitle,
  action,
  compact,
  children,
}: {
  title: string;
  subtitle?: string;
  /** Element at the right of the title (e.g. settings button). */
  action?: ReactNode;
  /** A smaller title and less space under it, for screens that need the height (the chat). */
  compact?: boolean;
  children: ReactNode;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingTop: insets.top + Spacing.sm }]}>
      <View style={[styles.header, compact && styles.headerCompact]}>
        <View style={styles.titleRow}>
          <AppText variant={compact ? 'title' : 'largeTitle'} style={styles.title} numberOfLines={1}>
            {title}
          </AppText>
          {action}
        </View>
        {subtitle ? (
          <AppText variant="caption" color="textSecondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md },
  headerCompact: { paddingBottom: Spacing.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  title: { flex: 1 },
});

/** Shared list styles: gap between rows and room for the FAB + tab bar. */
export const listStyles = StyleSheet.create({
  /** The last row can scroll clear of the floating tab bar and the «+» above it. */
  content: { paddingHorizontal: Spacing.lg, paddingBottom: 220, gap: Spacing.sm },
  sectionHeader: { paddingTop: Spacing.lg, paddingBottom: Spacing.xs, paddingHorizontal: Spacing.xs },
});
