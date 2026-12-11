/** Tiny typed pub/sub so data changes reach screens and the reminder engine. */
type Listener = () => void;
const listeners = new Map<string, Set<Listener>>();

export type AppEvent = 'tasks:changed' | 'memory:changed';

export function on(event: AppEvent, fn: Listener): () => void {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event)!.add(fn);
  return () => listeners.get(event)?.delete(fn);
}

export function emit(event: AppEvent) {
  listeners.get(event)?.forEach((fn) => fn());
}
