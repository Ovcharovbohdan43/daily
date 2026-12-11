/**
 * PURE: how a recall query becomes a search. The model passes several keywords and synonyms
 * («паспорт загранпаспорт документ срок»); any of them may match (OR), best matches first.
 *
 * Russian changes word endings (паспорт, паспорта, паспортом), so each word is cut to a stem and
 * searched as a prefix: «паспорта» → «паспор*» finds «паспорт» too. Crude, but it needs no
 * dictionary, works the same for English, and the model adds synonyms for the rest.
 */
const MAX_TERMS = 12;

/** Lower case, ё = е, й kept apart from и only by the index's own folding. */
export function normalize(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е');
}

/** Words of a query: letters and digits only, no FTS operators, at least 2 characters, unique. */
export function queryWords(query: string): string[] {
  const words = normalize(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  const out: string[] = [];
  for (const w of words) {
    if (w.length < 2 || w === 'or' || w === 'and' || w === 'not' || w === 'near') continue;
    if (!out.includes(w)) out.push(w);
    if (out.length === MAX_TERMS) break;
  }
  return out;
}

/**
 * «паспорта» → «паспор», «мама» → «мам»: words of 3 letters and numbers stay whole, words up to 6
 * letters lose one (a likely ending), longer ones two.
 */
export function stem(word: string): string {
  const n = word.length;
  if (n <= 3 || /^\p{N}+$/u.test(word)) return word;
  return word.slice(0, n <= 6 ? n - 1 : n - 2);
}

/** FTS5 MATCH expression: `"паспор"* OR "срок"*`; null when the query has no usable words. */
export function ftsQuery(query: string): string | null {
  const stems = [...new Set(queryWords(query).map(stem))];
  return stems.length ? stems.map((s) => `"${s}"*`).join(' OR ') : null;
}

/**
 * Fallback ranking without FTS (web build): how many query stems start a word of the text.
 * 0 means no match.
 */
export function scoreText(text: string, query: string): number {
  const stems = [...new Set(queryWords(query).map(stem))];
  if (!stems.length) return 0;
  const words = normalize(text).match(/[\p{L}\p{N}]+/gu) ?? [];
  return stems.filter((s) => words.some((w) => w.startsWith(s))).length;
}
