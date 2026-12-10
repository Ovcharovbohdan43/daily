/**
 * PURE. Pro features are registered here as they are built; this is the single place
 * that decides what is Pro. Example: `export const PRO = { photosSync: 'photosSync' } as const`.
 * The UI guard is `requirePro` in ./require-pro.
 */
export type ProFeature = string;

/** Pro is active while pro_until is in the future. */
export function isProActive(proUntil: number | null | undefined, now = Date.now()): boolean {
  return proUntil != null && proUntil > now;
}
