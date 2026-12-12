export type MoveTarget = 'today' | 'tomorrow' | 'notime';

/** Where an overdue task lands: same clock time today (or the next full hour if that has passed) / tomorrow. */
export function moveTime(remindAt: number, target: Exclude<MoveTarget, 'notime'>, now: number): number {
  const src = new Date(remindAt);
  const d = new Date(now);
  if (target === 'tomorrow') return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, src.getHours(), src.getMinutes()).getTime();
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate(), src.getHours(), src.getMinutes()).getTime();
  if (today > now) return today;
  const nextHour = new Date(now);
  nextHour.setMinutes(0, 0, 0);
  return nextHour.getTime() + 3600_000;
}
