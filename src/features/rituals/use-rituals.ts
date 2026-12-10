import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { checkRituals } from './runner';

/**
 * Lives in the tabs layout. Checks for a due ritual when the tabs come back into focus
 * (a modal closed), when the app returns to the foreground and once a minute, so the
 * morning screen appears at 06:00 even if the app is already open. Never interrupts a modal.
 */
export function useRituals(): void {
  const focused = useRef(false);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      // Let the closing modal finish its animation first.
      const timer = setTimeout(() => focused.current && checkRituals(), 700);
      return () => {
        focused.current = false;
        clearTimeout(timer);
      };
    }, []),
  );

  useEffect(() => {
    const run = () => focused.current && checkRituals();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setTimeout(run, 500));
    const timer = setInterval(run, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);
}
