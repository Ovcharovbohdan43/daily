import { SymbolView, type SymbolViewProps } from 'expo-symbols';

import { materialFor } from '@/constants/symbols';
import type { ThemeColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** SF Symbols on iOS; the matching Material Symbol on Android and web (src/constants/symbols.ts). */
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
  const sf = name as string;
  const material = materialFor(sf);
  return <SymbolView name={{ ios: sf as never, android: material, web: material }} size={size} tintColor={theme[color]} />;
}
