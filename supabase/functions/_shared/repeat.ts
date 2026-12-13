/**
 * The repeat object both AI functions return (structured output in parse-tasks, tool input in chat).
 * The app converts it in src/features/ai/drafts.ts (toRepeat) and validates every field again.
 */
export const REPEAT_OBJECT = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'every_n', 'every_unit', 'weekdays', 'nth', 'until', 'count'],
  properties: {
    kind: {
      type: 'string',
      enum: ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'last_day_of_month', 'every_n', 'on_weekdays', 'monthly_nth'],
    },
    every_n: { anyOf: [{ type: 'integer' }, { type: 'null' }], description: 'For every_n: the interval, 2 or more.' },
    every_unit: { anyOf: [{ type: 'string', enum: ['day', 'week', 'month'] }, { type: 'null' }] },
    weekdays: {
      type: 'array',
      items: { type: 'integer' },
      description: 'For on_weekdays: the days; for monthly_nth: exactly one day. 0=Sunday, 1=Monday ... 6=Saturday. Empty otherwise.',
    },
    nth: {
      anyOf: [{ type: 'integer' }, { type: 'null' }],
      description: 'For monthly_nth: which one in the month, 1 to 4, or -1 for the last ("последняя пятница месяца").',
    },
    until: {
      anyOf: [{ type: 'string' }, { type: 'null' }],
      description: 'Last day of the series, YYYY-MM-DD, inclusive, only when an end was said ("до 20 декабря", "в течение недели", "until March").',
    },
    count: {
      anyOf: [{ type: 'integer' }, { type: 'null' }],
      description: 'Total number of times, only when said ("10 раз", "5 times"). Use either until or count.',
    },
  },
} as const;

/** Prompt lines explaining the repeat object (shared by both functions). */
export const REPEAT_RULES_TEXT = `Repeats: kind "none" unless a repeat is asked for. every_n with every_n and every_unit for "каждые 2 недели", "раз в 3 дня", "every other week" ("раз в полгода" = every 6 months, "раз в квартал" = every 3 months). on_weekdays with weekdays for sets of days ("по понедельникам и пятницам", "по выходным" = [6, 0]). "по будням" is weekdays. "в последний день месяца" is last_day_of_month. monthly_nth with nth and one weekday for "каждый первый понедельник месяца" (nth 1) or "последняя пятница месяца" (nth -1). An end of the series goes to until (a date) or count (a number of times); otherwise both null. For a repeating task remind_at is the first occurrence.`;
