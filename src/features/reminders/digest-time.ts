/** PURE: how the morning digest time is kept in `meta.digest_time`. Tested in tests/digest-time.test.ts. */
export const DIGEST_DEFAULT = { hour: 8, minute: 30 };

/**
 * Up to 1.0.1 an unset time was read as 00:30 instead of 08:30 (Number('') is 0), and changing any
 * switch next to it saved that as «0:30». Times are now saved padded («00:30»), so exactly this
 * unpadded value means the old mistake, not a choice.
 */
const LEGACY_WRONG_DEFAULT = '0:30';

export function parseDigestTime(value: string | null): { hour: number; minute: number } {
  const m = value === LEGACY_WRONG_DEFAULT ? null : /^(\d{1,2}):(\d{1,2})$/.exec(value ?? '');
  if (!m) return DIGEST_DEFAULT;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  return hour < 24 && minute < 60 ? { hour, minute } : DIGEST_DEFAULT;
}

export function formatDigestTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
