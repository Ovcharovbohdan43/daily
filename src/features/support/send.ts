import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { accessToken, getAccount } from '@/features/account/session';
import { getSyncState } from '@/features/sync/engine';
import { getLang } from '@/i18n';
import { SUPABASE_KEY, SUPABASE_URL } from '@/lib/supabase';

export type SupportCategory = 'question' | 'bug' | 'idea' | 'billing' | 'account';
export const SUPPORT_CATEGORIES: SupportCategory[] = ['question', 'bug', 'idea', 'billing', 'account'];

export type SupportError = 'offline' | 'too_many' | 'bad_email' | 'bad_message' | 'failed';

export class SupportSendError extends Error {
  constructor(public code: SupportError) {
    super(code);
  }
}

/** What the ticket may carry besides the message, shown to the user before sending. */
export function deviceDetails(): Record<string, string> {
  let timezone = '';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    // no Intl: skip
  }
  const account = getAccount();
  const sync = getSyncState();
  const out: Record<string, string> = {
    app: Constants.expoConfig?.version ?? '',
    build: String(Constants.expoConfig?.ios?.buildNumber ?? Constants.nativeBuildVersion ?? ''),
    os: `${Platform.OS} ${Platform.Version}`,
    device: Device.modelName ?? '',
    locale: getLang(),
    timezone,
    pro: account.pro ? 'yes' : 'no',
  };
  out.sync = sync.enabled ? sync.phase : 'off';
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

/** Sends a ticket to the project's support inbox. Resolves the ticket number. */
export async function sendSupportTicket(input: {
  category: SupportCategory;
  message: string;
  email: string;
  includeDetails: boolean;
}): Promise<string> {
  const token = await accessToken().catch(() => null);
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/support`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_KEY,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        category: input.category,
        message: input.message.trim(),
        email: input.email.trim() || undefined,
        meta: input.includeDetails ? deviceDetails() : undefined,
      }),
    });
  } catch {
    throw new SupportSendError('offline');
  }
  const data = (await res.json().catch(() => ({}))) as { ticket?: string; error?: string };
  if (res.ok && data.ticket) return data.ticket;
  const code = data.error;
  throw new SupportSendError(code === 'too_many' || code === 'bad_email' || code === 'bad_message' ? code : 'failed');
}
