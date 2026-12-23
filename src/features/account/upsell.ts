import { router } from 'expo-router';
import { Alert } from 'react-native';

import { tr } from '@/i18n';

/**
 * Explains an AI limit and offers the way out: Pro when the free daily parses are used up, a credit
 * pack when Pro's monthly credits are. Returns false for codes that are not such a limit.
 */
export function offerForLimit(code: string): boolean {
  const t = tr();
  if (code === 'free_limit' || code === 'pro_required') {
    const [title, body] = code === 'free_limit' ? [t.ai.freeLimit, t.ai.freeLimitHint] : [t.chat.lockedTitle, t.chat.lockedBody];
    Alert.alert(title, body, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.account.getPro, onPress: () => router.push('/paywall') },
    ]);
    return true;
  }
  if (code === 'photo_pro') {
    Alert.alert(t.aiPhoto.usedTitle, t.aiPhoto.usedBody, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.account.getPro, onPress: () => router.push('/paywall') },
    ]);
    return true;
  }
  if (code === 'rescue_pro') {
    Alert.alert(t.planner.usedTitle, t.planner.usedBody, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.account.getPro, onPress: () => router.push('/paywall') },
    ]);
    return true;
  }
  if (code === 'monthly_limit') {
    Alert.alert(t.ai.monthlyLimit, t.ai.monthlyLimitHint, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.account.buyCredits, onPress: () => router.push('/paywall') },
    ]);
    return true;
  }
  return false;
}
