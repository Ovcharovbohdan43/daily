import 'react-native-url-polyfill/auto';

import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import SQLiteKV from 'expo-sqlite/kv-store';
import { AppState } from 'react-native';

import { chunkedStorage } from './chunked-storage';

export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
/** Publishable key: safe to ship in the app; all access is guarded by row-level security. */
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';

export const accountsConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

/**
 * Readable once the phone has been unlocked after a reboot, also while it is locked again. The default
 * (WHEN_UNLOCKED) made the session unreadable when iOS started the app in the background with the
 * screen locked (prewarming): the app then believed the user had signed out.
 * Reads do not filter on this attribute, so entries written with the old default still read, and
 * they move to it when written again (the next token refresh, at most about an hour of use away).
 */
const KEYCHAIN_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
const keychain = chunkedStorage({
  getItemAsync: (k) => SecureStore.getItemAsync(k, KEYCHAIN_OPTIONS),
  setItemAsync: (k, v) => SecureStore.setItemAsync(k, v, KEYCHAIN_OPTIONS),
  deleteItemAsync: (k) => SecureStore.deleteItemAsync(k, KEYCHAIN_OPTIONS),
});

/** Last Keychain error, shown by the account diagnostics. */
export let keychainError: string | null = null;

/**
 * True when the last read of the session could not tell whether there is one (Keychain locked or
 * broken, or a half-written value): "unknown", which must not be taken for "signed out".
 */
let lastReadFailed = false;
export const sessionReadFailed = () => lastReadFailed;

const isJson = (v: string) => {
  try {
    JSON.parse(v);
    return true;
  } catch {
    return false;
  }
};

/**
 * The session lives in the iOS Keychain. If the Keychain refuses a write (seen in Expo Go), it goes
 * to the app's private SQLite store instead, so sign-in keeps working instead of silently getting lost.
 * That copy is the newer one whenever it exists (it is removed after every good Keychain write), so it
 * is read first: the Keychain may still hold the session from before, with a used refresh token.
 */
const sessionStorage = {
  async getItem(key: string): Promise<string | null> {
    lastReadFailed = false;
    const local = await SQLiteKV.getItemAsync(key);
    if (local != null) return local;
    try {
      const v = await keychain.getItem(key);
      if (v != null && !isJson(v)) {
        lastReadFailed = true;
        return null;
      }
      return v;
    } catch (e) {
      keychainError = String(e);
      lastReadFailed = true;
      return null;
    }
  },
  async setItem(key: string, value: string): Promise<void> {
    try {
      await keychain.setItem(key, value);
      await SQLiteKV.removeItemAsync(key);
    } catch (e) {
      keychainError = String(e);
      console.warn('[auth] keychain write failed, using app storage', e);
      await SQLiteKV.setItemAsync(key, value);
    }
  },
  async removeItem(key: string): Promise<void> {
    try {
      await keychain.removeItem(key);
    } catch (e) {
      keychainError = String(e);
    }
    await SQLiteKV.removeItemAsync(key);
  },
};

export const supabase = createClient(SUPABASE_URL || 'https://invalid.local', SUPABASE_KEY || 'missing', {
  auth: {
    storage: sessionStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// React Native has no background timers: refresh tokens while the app is in the foreground,
// including right now (the app starts already active, so no 'change' event fires for that).
supabase.auth.startAutoRefresh();
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
