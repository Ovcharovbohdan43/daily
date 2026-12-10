/** Global «undo» toast: one at a time, newest wins. */
export interface ToastData {
  id: number;
  message: string;
  undo?: () => void | Promise<void>;
}

type Listener = (t: ToastData | null) => void;
const listeners = new Set<Listener>();
let seq = 0;

export function showToast(message: string, undo?: ToastData['undo']) {
  const t = { id: ++seq, message, undo };
  listeners.forEach((l) => l(t));
}

export function hideToast() {
  listeners.forEach((l) => l(null));
}

export function subscribeToast(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
