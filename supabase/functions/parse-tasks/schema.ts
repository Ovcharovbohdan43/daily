import { REPEAT_OBJECT } from '../_shared/repeat.ts';

/**
 * Shared contract between the edge function and the app.
 * The app copies this shape in src/features/ai/types.ts and validates every field again.
 */
export const TASKS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['tasks'],
  properties: {
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'notes', 'remind_at', 'time_said', 'repeat', 'list_id', 'important', 'pre_remind_min', 'checklist'],
        properties: {
          title: { type: 'string', description: 'Short task title in the language the user spoke, starting with a capital letter.' },
          notes: { type: 'string', description: 'Extra details worth keeping (phone numbers, addresses, names, context). Empty string if none.' },
          remind_at: {
            anyOf: [{ type: 'string', description: 'Local wall-clock time, format YYYY-MM-DDTHH:MM, no timezone.' }, { type: 'null' }],
          },
          time_said: {
            type: 'boolean',
            description: 'True only if the speaker named a time of day ("в 3", "вечером", "через 20 минут"). False when only a date or day was said and the time was filled in by default.',
          },
          repeat: REPEAT_OBJECT,
          list_id: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'One of the provided list ids, or null for the inbox.' },
          important: { type: 'boolean' },
          pre_remind_min: {
            anyOf: [{ type: 'integer', enum: [15, 60, 1440, 4320, 10080, 43200] }, { type: 'null' }],
            description: 'Early reminder before remind_at, only when the user asked for one.',
          },
          checklist: { type: 'array', items: { type: 'string' }, description: 'Sub-items when the user lists several things for one goal. Empty otherwise.' },
        },
      },
    },
  },
} as const;
