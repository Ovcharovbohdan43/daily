import { getAccount, useAccount, type AccountState } from './session';
import { getAiStatus, useAiStatus, type AiStatus } from './wallet';

/**
 * Tasks from a photo are part of Pro; the free plan gets one photo, once per account (the server counts it).
 *   unknown: signed out, or the server has not answered yet. The tap goes on and the server decides.
 */
export type PhotoAccess = 'pro' | 'trial' | 'locked' | 'unknown';

function accessOf(account: AccountState, ai: AiStatus | null): PhotoAccess {
  if (account.status !== 'signedIn') return 'unknown';
  if (account.pro || ai?.pro) return 'pro';
  if (ai?.photoTrial == null) return 'unknown';
  return ai.photoTrial ? 'trial' : 'locked';
}

export const photoAccess = (): PhotoAccess => accessOf(getAccount(), getAiStatus());

export function usePhotoAccess(): PhotoAccess {
  return accessOf(useAccount(), useAiStatus());
}
