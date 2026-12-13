import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { on, type AppEvent } from '@/lib/events';

/**
 * Runs `loader`, then re-runs it whenever tasks change or the app returns to foreground
 * (so «Сегодня» rolls over at midnight and reflects actions taken from notifications).
 * Pass a stable loader (wrap in useCallback with its inputs as deps).
 * `event` picks which data change re-runs it (the memory screen listens to «memory:changed»).
 */
export function useLiveQuery<T>(loader: () => Promise<T>, event: AppEvent = 'tasks:changed'): T | undefined {
  const [data, setData] = useState<T>();

  useEffect(() => {
    let alive = true;
    const reload = () => {
      loader()
        .then((d) => alive && setData(d))
        .catch((e) => console.warn('[useLiveQuery]', e));
    };
    reload();
    const off = on(event, reload);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && reload());
    return () => {
      alive = false;
      off();
      sub.remove();
    };
  }, [loader, event]);

  return data;
}

/** Current time that refreshes every 30 s and on foreground — keeps «просрочено» labels honest. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 30_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && tick());
    const off = on('tasks:changed', tick);
    return () => {
      clearInterval(timer);
      sub.remove();
      off();
    };
  }, []);
  return now;
}
