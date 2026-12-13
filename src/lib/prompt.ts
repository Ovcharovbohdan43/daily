import { Alert, Platform, type KeyboardTypeOptions } from 'react-native';

import { tr } from '@/i18n';

export interface PromptOptions {
  title: string;
  message?: string;
  defaultValue?: string;
  keyboardType?: KeyboardTypeOptions;
}

export interface PromptRequest extends PromptOptions {
  id: number;
  onSubmit: (value: string) => void;
}

type Listener = (r: PromptRequest | null) => void;
const listeners = new Set<Listener>();
let seq = 0;

/**
 * Asks for one line of text. iOS: the native Alert.prompt. Android and web, where Alert.prompt does
 * not exist: the app's own dialog (PromptHost in the root layout). `onSubmit` runs only on «Готово».
 */
export function showPrompt(opts: PromptOptions, onSubmit: (value: string) => void) {
  if (Platform.OS === 'ios') {
    const t = tr();
    Alert.prompt(
      opts.title,
      opts.message,
      [
        { text: t.common.cancel, style: 'cancel' },
        { text: t.common.done, onPress: (v?: string) => onSubmit(v ?? '') },
      ],
      'plain-text',
      opts.defaultValue,
      opts.keyboardType,
    );
    return;
  }
  if (listeners.size === 0) {
    console.warn('[showPrompt] PromptHost is not mounted');
    return;
  }
  const req: PromptRequest = { ...opts, id: ++seq, onSubmit };
  listeners.forEach((l) => l(req));
}

export function subscribePrompt(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
