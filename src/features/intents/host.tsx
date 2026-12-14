import * as AppIntents from 'expo-app-intents';
import { router } from 'expo-router';

/**
 * Siri, Shortcuts and the Action button (app-intents/DailyIntents.swift). Both actions only open
 * the add screen, so replaying one (delivery is at least once) shows the screen again and never
 * saves a task twice. If several piled up while the app was closed, only the latest opens a screen
 * (stacking add screens would help no one). Mounted once, inside the navigator, after onboarding:
 * invocations made before that stay queued natively until then.
 */
export function AppIntentsHost() {
  AppIntents.useAppIntents(async (pending) => {
    if (pending.length === 0) return;
    const latest = [...pending].sort((a, b) => a.createdAt - b.createdAt).at(-1)!;
    try {
      if (latest.name === 'addTask') {
        const text = typeof latest.params.text === 'string' ? latest.params.text.trim().slice(0, 500) : '';
        router.push(text ? { pathname: '/add', params: { text } } : '/add');
      } else if (latest.name === 'dictateTask') {
        router.push({ pathname: '/add', params: { voice: '1' } });
      } else {
        console.warn('[intents] unknown', latest.name);
      }
    } catch (e) {
      console.warn('[intents] kept for later', latest.id, e);
      return; // keep the queue: the next launch or invocation tries again
    }
    for (const invocation of pending) {
      await AppIntents.removePendingInvocationAsync(invocation.id).catch((e) => console.warn('[intents] remove', e));
    }
  });
  return null;
}
