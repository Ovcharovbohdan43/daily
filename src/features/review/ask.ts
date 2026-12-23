import { requireOptionalNativeModule } from 'expo';
import { AppState } from 'react-native';

import { db, getMeta, setMeta } from '@/db/client';
import { hadTrouble } from '@/lib/trouble';

import { shouldAskReview } from './rule';

const LAUNCHES = 'launches';
const ASKED = 'review_asked';

/** Call once at startup. */
export async function countLaunch(): Promise<void> {
  await setMeta(LAUNCHES, String((Number(await getMeta(LAUNCHES)) || 0) + 1));
}

/** After a task is ticked off: the system rating sheet, once, when the rule allows it. Never throws. */
export async function maybeAskReview(): Promise<void> {
  try {
    if (hadTrouble() || (await getMeta(ASKED))) return;
    const [launches, row] = await Promise.all([getMeta(LAUNCHES), db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM completions')]);
    if (!shouldAskReview({ launches: Number(launches) || 0, done: row?.n ?? 0, trouble: hadTrouble(), asked: false })) return;
    // Builds made before this was added have no native part.
    if (!requireOptionalNativeModule('ExpoStoreReview')) return;
    const StoreReview = await import('expo-store-review');
    if (!(await StoreReview.isAvailableAsync())) return;
    // Let the tick and its sound finish first.
    await new Promise((r) => setTimeout(r, 1500));
    if (AppState.currentState !== 'active' || hadTrouble() || (await getMeta(ASKED))) return;
    await setMeta(ASKED, '1');
    await StoreReview.requestReview();
  } catch (e) {
    console.warn('[review]', e);
  }
}
