import type { DraftTask } from './drafts';

/** Hand-off from the add screen to the review screen (too big for route params). */
let pending: { transcript: string; drafts: DraftTask[] } | null = null;

export function setPendingDrafts(value: { transcript: string; drafts: DraftTask[] }) {
  pending = value;
}

export function takePendingDrafts() {
  const v = pending;
  pending = null;
  return v;
}
