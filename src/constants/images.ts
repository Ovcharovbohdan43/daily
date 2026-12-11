import type { ImageSource } from 'expo-image';

/**
 * Illustrations and the mascot (assets/images): transparent WebP, drawn straight on the app
 * background in both themes.
 */
export const Illustrations = {
  today: require('@/assets/images/empty/today.webp') as ImageSource,
  upcoming: require('@/assets/images/empty/upcoming.webp') as ImageSource,
  done: require('@/assets/images/empty/done.webp') as ImageSource,
  chat: require('@/assets/images/empty/chat.webp') as ImageSource,
  /** Daily the dog, waving (memory, welcome, launch). */
  mascot: require('@/assets/images/brand/mascot.webp') as ImageSource,
};

export type IllustrationName = keyof typeof Illustrations;

export const Brand = {
  mascot: Illustrations.mascot,
  /** The face, for the assistant's avatar; shown in a circle on the logo's yellow. */
  head: require('@/assets/images/brand/mascot-head.webp') as ImageSource,
};

/** Width / height of each picture, so layout is reserved before it decodes. */
export const Ratio: Record<IllustrationName, number> = {
  today: 832 / 710,
  upcoming: 705 / 652,
  done: 792 / 740,
  chat: 637 / 737,
  mascot: 508 / 633,
};

/** The logo's soft yellow, behind the avatar. */
export const BRAND_YELLOW = '#FBF1B4';

/** Tutorial pictures: onboarding (4 slides) and the assistant intro (slides 2-5; slide 1 is the mascot). */
export const Slides = {
  onboarding: [
    require('@/assets/images/slides/onboarding-1.webp'),
    require('@/assets/images/slides/onboarding-2.webp'),
    require('@/assets/images/slides/onboarding-3.webp'),
    require('@/assets/images/slides/onboarding-4.webp'),
  ] as ImageSource[],
  assistant: [
    Illustrations.mascot,
    require('@/assets/images/slides/assistant-2.webp'),
    require('@/assets/images/slides/assistant-3.webp'),
    require('@/assets/images/slides/assistant-4.webp'),
    require('@/assets/images/slides/assistant-5.webp'),
  ] as ImageSource[],
};
