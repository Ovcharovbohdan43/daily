import { router } from 'expo-router';
import { Alert } from 'react-native';

import { tr } from '@/i18n';

import { getAccount } from './session';

/** Runs `action` if Pro is active; otherwise explains and offers the account screen. */
export function requirePro(action: () => void): void {
  if (getAccount().pro) return action();
  const t = tr().account;
  Alert.alert(t.proOnlyTitle, t.proOnlyBody, [
    { text: tr().common.cancel, style: 'cancel' },
    { text: t.more, onPress: () => router.push('/account') },
  ]);
}
