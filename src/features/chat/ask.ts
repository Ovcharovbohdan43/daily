import { router } from 'expo-router';

/**
 * «Спросить Дейли» from elsewhere in the app (a task's screen): the question waits here while the
 * assistant tab opens, and the chat sends it as soon as it can (signed in, Pro or credits, consent).
 * Without access the tab shows its usual offer and the question is dropped.
 */
let pending: string | null = null;

export function askDaily(question: string) {
  pending = question;
  // Asked from a modal (the task screen): close it first, or the tab opens behind it as a card.
  if (router.canDismiss()) router.dismissAll();
  router.navigate('/assistant');
}

export function takePendingQuestion(): string | null {
  const q = pending;
  pending = null;
  return q;
}
