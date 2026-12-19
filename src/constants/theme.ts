import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#111114',
    textSecondary: '#6B6F78',
    background: '#F4F4F7',
    surface: '#FFFFFF',
    surfaceMuted: '#ECECF1',
    border: '#E2E2E8',
    accent: '#E0466B', // Daily's coral, the colour of the mascot
    accentText: '#FFFFFF',
    danger: '#E5484D',
    success: '#2DA44E',
    warning: '#E8950C',
    textOnLight: '#111114',
  },
  dark: {
    text: '#F5F5F7',
    textSecondary: '#9A9EA8',
    background: '#000000',
    surface: '#1A1A1E',
    surfaceMuted: '#26262B',
    border: '#2E2E34',
    accent: '#E0466B',
    accentText: '#FFFFFF',
    danger: '#FF6369',
    success: '#3FB950',
    warning: '#F0A429',
    textOnLight: '#111114',
  },
} as const;

export type ThemeColors = { [K in keyof typeof Colors.light]: string };

export const Spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const Radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export const Fonts = Platform.select({
  ios: { sans: 'system-ui', rounded: 'ui-rounded', mono: 'ui-monospace' },
  default: { sans: 'normal', rounded: 'normal', mono: 'monospace' },
});
