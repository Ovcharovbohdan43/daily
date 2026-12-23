/**
 * What the free plan gets, as told to the user. The server decides: keep in step with its secrets
 * PARSE_DAILY_FREE (parse-tasks) and RESCUES_FREE (plan-day), whose defaults are these numbers
 * while AI_PAYWALL is on.
 */
export const FREE_LIMITS = { parsesADay: 5, rescues: 3 } as const;
