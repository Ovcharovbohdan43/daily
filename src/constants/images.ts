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

/**
 * Pictures that replace the plain icon tile of a list (by list id) on the «Списки» tab.
 * Square, transparent WebP at 3x of the shown size.
 */
export const ListArt: Partial<Record<string, ImageSource>> = {
  inbox: require('@/assets/images/lists/inbox.webp') as ImageSource,
  work: require('@/assets/images/lists/work.webp') as ImageSource,
  personal: require('@/assets/images/lists/personal.webp') as ImageSource,
};

/**
 * The same for lists the user made (their ids are random): chosen by the list's icon, so any list
 * with the cart gets the shopping picture.
 */
export const ListArtByIcon: Partial<Record<string, ImageSource>> = {
  'cart.fill': require('@/assets/images/lists/shopping.webp') as ImageSource,
};

/** Picture for a list: by its id (built-in lists), else by its icon; undefined → the plain icon tile. */
export function listArt(list: { id: string; icon: string }): ImageSource | undefined {
  return ListArt[list.id] ?? ListArtByIcon[list.icon];
}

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

/** Daily sitting on the left and looking up-right: the task input goes where he looks. */
export const AddScene = require('@/assets/images/scenes/add.webp') as ImageSource;
export const ADD_SCENE_RATIO = 553 / 600;
/** Heroes of the morning plan (Daily under a rising sun) and the evening review (moon and setting sun). */
export const RitualScene = {
  morning: require('@/assets/images/scenes/morning.webp') as ImageSource,
  evening: require('@/assets/images/scenes/evening.webp') as ImageSource,
};
/** Plan cards: Pro for a year (calendar), Pro for a month (crown), the free plan (gift). */
export const PlanArt = {
  annual: require('@/assets/images/plans/yearly.webp') as ImageSource,
  monthly: require('@/assets/images/plans/pro.webp') as ImageSource,
  free: require('@/assets/images/plans/free.webp') as ImageSource,
};
export const RITUAL_SCENE_RATIO = { morning: 640 / 651, evening: 640 / 562 } as const;
/** Daily the dog's own colours (sampled from the mascot): spots, deeper spots, collar, fur, backdrop. */
export const DAILY = {
  pink: '#F7487A',
  pinkDeep: '#D84868',
  gold: '#F2C94C',
  cream: '#FBF7E6',
  yellow: '#FBF1B4',
} as const;
