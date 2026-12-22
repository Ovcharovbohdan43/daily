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
/** Photos came later (tasks from a photo): those who allowed AI before are asked about them once. */
const PHOTO_KEY = 'ai_consent_photo';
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
  const { title, body } = tr().aiConsent;
  asking = ask(title, body, async () => {
    // The text asked about photos too.
    await setMeta(PHOTO_KEY, VERSION);
    await setMeta(KEY, VERSION);
    set(true);
  }).finally(() => {
    asking = null;
  });
  return asking;
}

/** Before a photo is taken for the AI: the general permission, and the one for photos. */
export async function ensurePhotoConsent(): Promise<boolean> {
  if (!(await ensureAiConsent())) return false;
  if ((await getMeta(PHOTO_KEY)) === VERSION) return true;
  const { photoTitle, photoBody } = tr().aiConsent;
  return ask(photoTitle, photoBody, () => setMeta(PHOTO_KEY, VERSION));
}

function ask(title: string, body: string, allow: () => Promise<void>): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const t = tr().aiConsent;
    Alert.alert(
      title,
      body,
      [
        ...(PRIVACY_URL
          ? [{ text: t.policy, onPress: () => { void WebBrowser.openBrowserAsync(PRIVACY_URL); resolve(false); } }]
          : []),
        { text: t.notNow, style: 'cancel' as const, onPress: () => resolve(false) },
        {
          text: t.allow,
          onPress: () => {
            allow().then(() => resolve(true), () => resolve(false));
          },
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export async function revokeAiConsent(): Promise<void> {
  await setMeta(KEY, '');
  await setMeta(PHOTO_KEY, '');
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
