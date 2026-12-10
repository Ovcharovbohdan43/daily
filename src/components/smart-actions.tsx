import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { detectActions } from '@/features/tasks/smart-actions';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

const ICON = { call: 'phone.fill', link: 'safari.fill', mail: 'envelope.fill' } as const;

/** Buttons for phone numbers, links and e-mails found in the task's title and notes. */
export function SmartActions({ text }: { text: string }) {
  const theme = useTheme();
  const t = useT();
  const actions = detectActions(text);
  if (!actions.length) return null;
  return (
    <View style={styles.wrap}>
      {actions.map((a) => (
        <Pressable
          key={a.key}
          onPress={() => Linking.openURL(a.url).catch(() => {})}
          style={({ pressed }) => [styles.btn, { backgroundColor: theme.surface, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name={ICON[a.kind]} size={15} color="accent" />
          <View style={styles.text}>
            <AppText variant="caption" color="accent" style={styles.verb}>
              {t.actions[a.kind]}
            </AppText>
            <AppText variant="caption" color="textSecondary" numberOfLines={1}>
              {a.label}
            </AppText>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  btn: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: Radius.md, maxWidth: '100%' },
  text: { flexShrink: 1 },
  verb: { fontWeight: '700' },
});
