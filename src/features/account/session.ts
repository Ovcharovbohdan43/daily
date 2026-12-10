import type { AuthError, Session } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { getMeta, setMeta } from '@/db/client';
import { tr } from '@/i18n';
import { accountsConfigured, keychainError, SUPABASE_KEY, SUPABASE_URL, supabase } from '@/lib/supabase';

import { isProActive } from './pro';

export interface AccountState {
  status: 'loading' | 'signedOut' | 'signedIn';
  userId: string | null;
  email: string | null;
  /** ms timestamp; cached locally so Pro also works offline. */
  proUntil: number | null;
  pro: boolean;
}

let state: AccountState = { status: 'loading', userId: null, email: null, proUntil: null, pro: false };
const listeners = new Set<() => void>();

function set(next: Partial<AccountState>) {
  state = { ...state, ...next };
  state.pro = state.status === 'signedIn' && isProActive(state.proUntil);
  listeners.forEach((l) => l());
}

export function useAccount(): AccountState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const getAccount = () => state;

/** Last session seen from an auth event: a fallback if reading it back from storage fails. */
let lastSession: Session | null = null;

/** Pro status from the server; falls back to the cached value when offline. */
export async function refreshProfile(): Promise<void> {
  if (!state.userId) return;
  const token = await accessToken();
  if (!token) return;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=pro_until&id=eq.${state.userId}`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const rows = (await res.json()) as { pro_until: string | null }[];
    const proUntil = rows[0]?.pro_until ? Date.parse(rows[0].pro_until) : null;
    await setMeta('pro_until', proUntil == null ? '' : String(proUntil));
    set({ proUntil });
  } catch {
    // offline: keep the cached value
  }
}

async function applySession(session: Session | null) {
  lastSession = session;
  if (!session) {
    await setMeta('pro_until', '');
    return set({ status: 'signedOut', userId: null, email: null, proUntil: null });
  }
  const cached = Number(await getMeta('pro_until')) || null;
  set({ status: 'signedIn', userId: session.user.id, email: session.user.email ?? null, proUntil: cached });
  void refreshProfile();
}

let started = false;
/** Call once at startup: restores the session from the Keychain and follows sign-in changes. */
export function startAccount(): void {
  if (started) return;
  started = true;
  if (!accountsConfigured) return set({ status: 'signedOut' });
  supabase.auth.getSession().then(({ data }) => applySession(data.session));
  // Pro granted on the server shows up as soon as the user comes back to the app.
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void refreshProfile();
  });
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION') return;
    // Token refreshes keep the same user: skip the profile round-trip.
    if (event === 'TOKEN_REFRESHED' && session?.user.id === state.userId) return;
    void applySession(session);
  });
}

/** Access token for our own server functions, or null when signed out. Refreshes it if it has expired. */
export async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  let session = data.session ?? lastSession;
  if (session?.expires_at && session.expires_at * 1000 < Date.now() + 30_000) {
    const { data: refreshed } = await supabase.auth.refreshSession(session);
    session = refreshed.session ?? null;
  }
  return session?.access_token ?? null;
}

/** Step-by-step check of the sign-in chain, for the «Проверить соединение» button. */
export async function diagnose(): Promise<string[]> {
  const out: string[] = [];
  const line = (ok: boolean, text: string) => out.push(`${ok ? 'OK' : 'FAIL'}  ${text}`);
  line(accountsConfigured, `config ${SUPABASE_URL ? 'url' : 'NO URL'}, key ${SUPABASE_KEY.slice(0, 15)}`);
  line(state.status === 'signedIn', `app state: ${state.status}, user ${state.userId?.slice(0, 8) ?? '-'}`);
  try {
    const { getItemAsync, setItemAsync, deleteItemAsync } = await import('expo-secure-store');
    await setItemAsync('diag_test', 'x'.repeat(1500));
    const back = await getItemAsync('diag_test');
    await deleteItemAsync('diag_test');
    line(back?.length === 1500, 'keychain write/read');
  } catch (e) {
    line(false, `keychain: ${String(e).slice(0, 120)}`);
  }
  if (keychainError) line(false, `keychain earlier: ${keychainError.slice(0, 120)}`);
  const { data, error } = await supabase.auth.getSession();
  const s = data.session;
  line(!!s, s ? `stored session, expires in ${Math.round(((s.expires_at ?? 0) * 1000 - Date.now()) / 60000)} min` : `no stored session ${error?.message ?? ''}`);
  line(!!lastSession, `session in memory: ${lastSession ? 'yes' : 'no'}`);
  const token = await accessToken();
  if (!token) {
    line(false, 'no access token');
    return out;
  }
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=pro_until`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } });
    const body = await r.text();
    line(r.ok && body !== '[]', `profile: HTTP ${r.status} ${body.slice(0, 80)}`);
  } catch (e) {
    line(false, `profile: ${String(e).slice(0, 120)}`);
  }
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/whoami`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' });
    line(r.ok, `server: HTTP ${r.status} ${(await r.text()).slice(0, 100)}`);
  } catch (e) {
    line(false, `server: ${String(e).slice(0, 120)}`);
  }
  return out;
}

// ---------- Sign-in methods ----------

export class AccountError extends Error {}

function fail(e: AuthError | null): void {
  if (!e) return;
  const t = tr().account.errors;
  const code = e.code ?? '';
  const msg =
    code === 'invalid_credentials'
      ? t.invalid
      : code === 'user_already_exists' || code === 'email_exists'
        ? t.exists
        : code === 'email_not_confirmed'
          ? t.notConfirmed
          : code === 'weak_password'
            ? t.weak
            : code.includes('rate_limit')
              ? t.rateLimit
              : /network|fetch/i.test(e.message)
                ? t.offline
                : e.message;
  throw new AccountError(msg);
}

export async function signInWithApple(): Promise<'ok' | 'cancelled'> {
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL, AppleAuthentication.AppleAuthenticationScope.FULL_NAME],
    });
    if (!cred.identityToken) throw new AccountError(tr().account.errors.apple);
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken });
    fail(error);
    return 'ok';
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return 'cancelled';
    throw e;
  }
}

export async function signInWithPassword(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  fail(error);
}

/** 'signedIn' right away, or 'confirm' when the project asks to confirm the e-mail first. */
export async function signUp(email: string, password: string): Promise<'signedIn' | 'confirm'> {
  const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
  fail(error);
  return data.session ? 'signedIn' : 'confirm';
}

export async function resetPassword(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
  fail(error);
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}

/**
 * Deletes the account and its server data (App Store requires this option), then signs out locally.
 * Plain fetch, same as the AI client: supabase.functions.invoke misbehaves with Expo's fetch on device.
 */
export async function deleteAccount(): Promise<void> {
  const token = await accessToken();
  if (!token) throw new AccountError(tr().account.errors.deleteFailed);
  let status = 0;
  let detail = '';
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/delete-account`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    status = res.status;
    if (!res.ok) detail = `HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`;
  } catch (e) {
    detail = e instanceof Error ? e.message : String(e);
  }
  if (status !== 200) {
    console.warn('[account] delete failed', detail);
    throw new AccountError([tr().account.errors.deleteFailed, detail].filter(Boolean).join('\n\n'));
  }
  await supabase.auth.signOut({ scope: 'local' });
}
