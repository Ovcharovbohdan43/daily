/**
 * PURE: spots dictated tasks that are already on the user's list («позвонить маме» said again while
 * «Позвонить маме» is still open), so a long brain dump does not create the same task twice.
 * Runs on the phone against open tasks: no AI call, no cost. Unit-tested.
 *
 * Deliberately cautious: a false «already there» hides a real task, so only near-identical titles
 * match. Words are compared by their first letters (a rough stem: «маме» / «маму», «отчёт» / «отчёта»).
 */

/** Short words that carry no meaning for the comparison. */
const STOP = new Set([
  'в', 'во', 'на', 'и', 'с', 'со', 'к', 'ко', 'у', 'о', 'об', 'по', 'за', 'из', 'от', 'до', 'для', 'а', 'не', 'же', 'ли', 'бы',
  'мне', 'мой', 'моя', 'моё', 'мое', 'мои', 'свой', 'надо', 'нужно',
  'a', 'an', 'the', 'to', 'for', 'of', 'in', 'on', 'at', 'and', 'my', 'with', 'up',
]);
const STEM = 5;

/** Lower case, ё as е, letters and digits only, meaningless words dropped, each word cut to its stem. */
export function stems(title: string): string[] {
  const words = title
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w));
  // Long words keep their first letters; four-letter ones lose the ending («маме» / «маму»).
  return [...new Set(words.map((w) => (w.length > STEM ? w.slice(0, STEM) : w.length === 4 ? w.slice(0, 3) : w)))];
}

/** True when two titles name the same thing. */
export function sameTask(a: string, b: string): boolean {
  const x = stems(a);
  const y = stems(b);
  if (!x.length || !y.length) return false;
  const ys = new Set(y);
  const common = x.filter((s) => ys.has(s)).length;
  const [small, large] = x.length <= y.length ? [x.length, y.length] : [y.length, x.length];
  // One word each: only the same word.
  if (large === 1) return common === 1;
  // The shorter title wholly inside the longer one, at most one extra word («позвонить маме вечером»).
  if (common === small && small >= 2 && large - small <= 1) return true;
  // Otherwise nearly all words shared.
  return common / (x.length + y.length - common) >= 0.75;
}

/**
 * Marks drafts that repeat an open task or an earlier card of the same batch: unticked, with the
 * title they repeat, so the review screen can say «already on your list» and one tap brings it back.
 */
export function markDuplicates<D extends { title: string; include: boolean; duplicateOf?: string }>(
  drafts: D[],
  open: readonly { id: string; title: string }[],
): D[] {
  const seen: { id: string; title: string }[] = [];
  return drafts.map((d, i) => {
    const twin = findDuplicate(d.title, open) ?? findDuplicate(d.title, seen);
    seen.push({ id: String(i), title: d.title });
    return twin ? { ...d, include: false, duplicateOf: twin.title } : d;
  });
}

/** The first open task the title duplicates, if any. */
export function findDuplicate<T extends { id: string; title: string }>(title: string, open: readonly T[]): T | null {
  return open.find((t) => sameTask(title, t.title)) ?? null;
}
