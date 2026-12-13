import { ActionSheetIOS, Platform } from 'react-native';

/** Same shape as ActionSheetIOS options, so call sites read the same on every platform. */
export interface ActionSheetOptions {
  options: string[];
  title?: string;
  message?: string;
  cancelButtonIndex?: number;
  destructiveButtonIndex?: number;
}

export interface ActionSheetRequest extends ActionSheetOptions {
  id: number;
  onSelect: (index: number) => void;
}

type Listener = (r: ActionSheetRequest | null) => void;
const listeners = new Set<Listener>();
let seq = 0;

/**
 * A choice sheet. iOS: the native action sheet. Android and web: the app's own bottom sheet
 * (ActionSheetHost in the root layout), since ActionSheetIOS does nothing there.
 * Closing without a choice reports `cancelButtonIndex` (or -1 when there is none), like iOS.
 */
export function showActionSheet(opts: ActionSheetOptions, onSelect: (index: number) => void) {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(opts, onSelect);
    return;
  }
  if (listeners.size === 0) {
    console.warn('[showActionSheet] ActionSheetHost is not mounted');
    onSelect(opts.cancelButtonIndex ?? -1);
    return;
  }
  const req: ActionSheetRequest = { ...opts, id: ++seq, onSelect };
  listeners.forEach((l) => l(req));
}

export function subscribeActionSheet(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
