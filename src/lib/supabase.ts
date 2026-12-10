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

const keychain = chunkedStorage(SecureStore);

/** Last Keychain error, shown by the account diagnostics. */
export let keychainError: string | null = null;

/**
 * The session lives in the iOS Keychain. If the Keychain refuses (seen in Expo Go), it falls back
 * to the app's private SQLite store, so sign-in keeps working instead of silently getting lost.
 */
const sessionStorage = {
  async getItem(key: string): Promise<string | null> {
    try {
      const v = await keychain.getItem(key);
      if (v != null) return v;
    } catch (e) {
      keychainError = String(e);
    }
    return SQLiteKV.getItemAsync(key);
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
