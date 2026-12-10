import { useMemo } from 'react';

import { Colors, type ThemeColors } from '@/constants/theme';
import { useAccent } from '@/features/appearance/accent';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function useTheme(): ThemeColors {
  const dark = useColorScheme() === 'dark';
  const accent = useAccent();
  return useMemo(() => {
    const base = dark ? Colors.dark : Colors.light;
    return accent ? { ...base, accent } : base;
  }, [dark, accent]);
}
