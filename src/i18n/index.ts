import { useSyncExternalStore } from 'react';

import { en } from './en';
import { ru, type Dict } from './ru';

export type Lang = 'ru' | 'en';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'ru', label: 'Русский' },
  { id: 'en', label: 'English' },
];

const DICTS: Record<Lang, Dict> = { ru, en };

/** English until the saved choice is loaded (new installs stay in English). */
let lang: Lang = 'en';
const listeners = new Set<() => void>();

/** Current dictionary — for non-React code (notifications, toasts, date formatting). */
export function tr(): Dict {
  return DICTS[lang];
}

export function getLang(): Lang {
  return lang;
}

/** In-memory switch (persistence lives in ./persist so this module stays free of native deps). */
export function applyLang(next: Lang): void {
  if (next === lang) return;
  lang = next;
  listeners.forEach((l) => l());
}

export function onLangChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Re-renders the component when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, () => lang);
}

export function useT(): Dict {
  return DICTS[useLang()];
}

export type { Dict };
