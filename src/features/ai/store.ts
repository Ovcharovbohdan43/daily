import type { DraftTask } from './drafts';

/** Hand-off from the add screen to the review screen (too big for route params). */
interface Pending {
  transcript: string;
  drafts: DraftTask[];
  /** The photo the tasks were found in. */
  photoUri?: string;
}

let pending: Pending | null = null;

export function setPendingDrafts(value: Pending) {
  pending = value;
}

export function takePendingDrafts() {
  const v = pending;
  pending = null;
  return v;
}
