import { getMeta, setMeta } from '@/db/client';

export interface ReminderSettings {
  digestEnabled: boolean;
  digestHour: number;
  digestMinute: number;
  /**
   * Time Sensitive: reminders at the due time (and «не отстану» repeats) break through Focus and
   * Do Not Disturb. Early reminders and the morning digest never do. Undefined = on.
   */
  timeSensitive?: boolean;
}

const DEFAULTS: ReminderSettings = { digestEnabled: true, digestHour: 8, digestMinute: 30, timeSensitive: true };

export async function getReminderSettings(): Promise<ReminderSettings> {
  const [enabled, time, urgent] = await Promise.all([getMeta('digest_enabled'), getMeta('digest_time'), getMeta('time_sensitive')]);
  const [h, m] = (time ?? '').split(':').map(Number);
  return {
    digestEnabled: enabled == null ? DEFAULTS.digestEnabled : enabled === '1',
    digestHour: Number.isFinite(h) ? h : DEFAULTS.digestHour,
    digestMinute: Number.isFinite(m) ? m : DEFAULTS.digestMinute,
    timeSensitive: urgent == null ? DEFAULTS.timeSensitive : urgent === '1',
  };
}

export async function saveReminderSettings(s: ReminderSettings): Promise<void> {
  await setMeta('digest_enabled', s.digestEnabled ? '1' : '0');
  await setMeta('digest_time', `${s.digestHour}:${s.digestMinute}`);
  await setMeta('time_sensitive', s.timeSensitive === false ? '0' : '1');
}
