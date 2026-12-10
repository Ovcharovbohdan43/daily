import { getMeta, setMeta } from '@/db/client';

import { RITUAL_DEFAULTS, type RitualSettings } from './schedule';

function parseTime(v: string | null, h: number, m: number): [number, number] {
  const [a, b] = (v ?? '').split(':').map(Number);
  return Number.isFinite(a) && Number.isFinite(b) && v ? [a, b] : [h, m];
}

const flag = (v: string | null, def: boolean) => (v == null ? def : v === '1');

export async function getRitualSettings(): Promise<RitualSettings> {
  const [me, mt, ee, et, we] = await Promise.all([
    getMeta('ritual_morning'),
    getMeta('ritual_morning_time'),
    getMeta('ritual_evening'),
    getMeta('ritual_evening_time'),
    getMeta('ritual_weekly'),
  ]);
  const d = RITUAL_DEFAULTS;
  const [mh, mm] = parseTime(mt, d.morningHour, d.morningMinute);
  const [eh, em] = parseTime(et, d.eveningHour, d.eveningMinute);
  return {
    morningEnabled: flag(me, d.morningEnabled),
    morningHour: mh,
    morningMinute: mm,
    eveningEnabled: flag(ee, d.eveningEnabled),
    eveningHour: eh,
    eveningMinute: em,
    weeklyEnabled: flag(we, d.weeklyEnabled),
  };
}

export async function saveRitualSettings(s: RitualSettings): Promise<void> {
  await Promise.all([
    setMeta('ritual_morning', s.morningEnabled ? '1' : '0'),
    setMeta('ritual_morning_time', `${s.morningHour}:${s.morningMinute}`),
    setMeta('ritual_evening', s.eveningEnabled ? '1' : '0'),
    setMeta('ritual_evening_time', `${s.eveningHour}:${s.eveningMinute}`),
    setMeta('ritual_weekly', s.weeklyEnabled ? '1' : '0'),
  ]);
}
