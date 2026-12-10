import { getMeta, setMeta } from '@/db/client';

export interface ReminderSettings {
  digestEnabled: boolean;
  digestHour: number;
  digestMinute: number;
}

const DEFAULTS: ReminderSettings = { digestEnabled: true, digestHour: 8, digestMinute: 30 };

export async function getReminderSettings(): Promise<ReminderSettings> {
  const [enabled, time] = await Promise.all([getMeta('digest_enabled'), getMeta('digest_time')]);
  const [h, m] = (time ?? '').split(':').map(Number);
  return {
    digestEnabled: enabled == null ? DEFAULTS.digestEnabled : enabled === '1',
    digestHour: Number.isFinite(h) ? h : DEFAULTS.digestHour,
    digestMinute: Number.isFinite(m) ? m : DEFAULTS.digestMinute,
  };
}

export async function saveReminderSettings(s: ReminderSettings): Promise<void> {
  await setMeta('digest_enabled', s.digestEnabled ? '1' : '0');
  await setMeta('digest_time', `${s.digestHour}:${s.digestMinute}`);
}
