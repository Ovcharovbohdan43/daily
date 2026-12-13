import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { getMeta, setMeta } from '@/db/client';
import { tr } from '@/i18n';

/**
 * Permission to send data to third-party AI (App Store guideline 5.1.2(i)): asked once, before the
 * first request that would leave the phone for Anthropic or OpenAI (assistant chat, dictation, AI
 * parsing on the add screen). Stored on the phone; withdrawn in Settings. Bump VERSION when what is
 * sent or who receives it changes, so everyone is asked again.
 */
const KEY = 'ai_consent';
const VERSION = '1';

export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL ?? '';
export const SUPPORT_URL = process.env.EXPO_PUBLIC_SUPPORT_URL ?? '';

let cached: boolean | null = null;
let asking: Promise<boolean> | null = null;
const listeners = new Set<(v: boolean) => void>();

function set(v: boolean) {
  cached = v;
  listeners.forEach((fn) => fn(v));
}

export async function hasAiConsent(): Promise<boolean> {
  if (cached === null) cached = (await getMeta(KEY)) === VERSION;
  return cached;
}

/** True when allowed (now or earlier). Otherwise asks; «Not now» or closing the alert gives false. */
export async function ensureAiConsent(): Promise<boolean> {
  if (await hasAiConsent()) return true;
  if (asking) return asking;
  asking = new Promise<boolean>((resolve) => {
    const t = tr().aiConsent;
    Alert.alert(
      t.title,
      t.body,
      [
        ...(PRIVACY_URL
          ? [{ text: t.policy, onPress: () => { void WebBrowser.openBrowserAsync(PRIVACY_URL); resolve(false); } }]
          : []),
        { text: t.notNow, style: 'cancel' as const, onPress: () => resolve(false) },
        {
          text: t.allow,
          onPress: () => {
            setMeta(KEY, VERSION)
              .then(() => { set(true); resolve(true); })
              .catch(() => resolve(false));
          },
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  }).finally(() => {
    asking = null;
  });
  return asking;
}

export async function revokeAiConsent(): Promise<void> {
  await setMeta(KEY, '');
  set(false);
}

/** For Settings: null while loading. */
export function useAiConsent(): boolean | null {
  const [v, setV] = useState<boolean | null>(cached);
  useEffect(() => {
    listeners.add(setV);
    hasAiConsent().then(setV, () => setV(false));
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
}
