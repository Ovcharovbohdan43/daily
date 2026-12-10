import { useEffect, useState } from 'react';
import { AppState, type TextProps } from 'react-native';

import type { ThemeColors } from '@/constants/theme';
import { useLang } from '@/i18n';
import { formatCountdown } from '@/lib/dates';

import { AppText } from './app-text';

/**
 * Live «через 25 мин» label with its own clock (every 15 s + on foreground),
 * independent of how often the parent re-renders.
 */
export function Countdown({
  to,
  prefix = '',
  onElapsed,
  ...rest
}: TextProps & { to: number; prefix?: string; onElapsed?: () => void; variant?: 'caption' | 'body' | 'bodyStrong'; color?: keyof ThemeColors }) {
  useLang(); // re-render on language change
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 15_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && tick());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (now >= to) onElapsed?.();
  }, [now, to, onElapsed]);

  return (
    <AppText {...rest}>
      {prefix}
      {formatCountdown(to, now)}
    </AppText>
  );
}
