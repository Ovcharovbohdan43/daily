import { SymbolView, type SymbolViewProps } from 'expo-symbols';

import type { ThemeColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** SF Symbols wrapper (iOS-first app). */
export function Icon({
  name,
  size = 22,
  color = 'text',
}: {
  name: SymbolViewProps['name'];
  size?: number;
  color?: keyof ThemeColors;
}) {
  const theme = useTheme();
  return <SymbolView name={name} size={size} tintColor={theme[color]} />;
}
