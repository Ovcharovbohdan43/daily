import { router } from 'expo-router';

import { Onboarding } from '@/components/onboarding';

/** Replay of the intro from Settings. */
export default function OnboardingScreen() {
  return <Onboarding onDone={() => router.back()} />;
}
