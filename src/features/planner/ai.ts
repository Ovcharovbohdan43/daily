import { accessToken } from '@/features/account/session';
import { AiError } from '@/features/ai/client';
import { hasAiConsent } from '@/features/ai/consent';
import { buildContext } from '@/features/ai/drafts';
import type { Task } from '@/features/tasks/types';
import { getLang } from '@/i18n';
import { SUPABASE_URL } from '@/lib/supabase';

/**
 * Asks the server (supabase/functions/plan-day) what matters and how long it takes. Only judgement
 * comes from there; the times are set on the phone (schedule.ts). Calendar events are not sent.
 */
const TIMEOUT_MS = 40_000;
const MAX_TASKS = 60;

export interface Advice {
  /** Ids, the most important first. */
  order: string[];
  /** «День сломался»: what stays today, at most three. */
  keep: string[];
  /** Appointments with a fixed time. */
  fixed: string[];
  minutes: Record<string, number>;
  /** Minutes left today, when the user said so. */
  minutesLeft: number | null;
  /** Free rebuilds left; null on Pro and for a day plan. */
  freeLeft: number | null;
}

export async function askAdvice(mode: 'day' | 'rescue', tasks: readonly Task[], said = ''): Promise<Advice> {
  if (!SUPABASE_URL) throw new AiError('not_configured');
  if (!(await hasAiConsent())) throw new AiError('consent_required');
  const token = await accessToken();
  if (!token) throw new AiError('signin_required');
  const sent = tasks.slice(0, MAX_TASKS);
  // Numbers instead of ids: shorter, and an answer about a task that does not exist is easy to drop.
  const { now, weekday, timezone } = buildContext(Date.now(), []);
  const body = {
    mode,
    now,
    weekday,
    timezone,
    lang: getLang(),
    said: said.trim().slice(0, 2000),
    tasks: sent.map((t, i) => ({
      n: i + 1,
      title: t.title.slice(0, 200),
      ...(t.notes.trim() ? { notes: t.notes.trim().slice(0, 200) } : {}),
      when: t.remindAt == null ? null : buildContext(t.remindAt, []).now,
      ...(t.priority > 0 ? { important: true } : {}),
      ...(t.repeatRule !== 'none' ? { repeats: true } : {}),
    })),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/plan-day`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    throw new AiError('offline', '', e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(timer);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401) throw new AiError('signin_required');
  if (data.error === 'pro_required') throw new AiError('rescue_pro');
  if (data.error === 'monthly_limit') throw new AiError('monthly_limit');
  if (data.error === 'daily_limit') throw new AiError(data.offer === 'pro' ? 'free_limit' : 'daily_limit');
  if (!res.ok) throw new AiError('failed', '', `HTTP ${res.status} ${String(data.error ?? '')}`.trim());

  const id = (n: unknown) => (typeof n === 'number' ? sent[n - 1]?.id : undefined);
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(id).filter((x): x is string => !!x))] : []);
  const minutes: Record<string, number> = {};
  for (const m of Array.isArray(data.minutes) ? (data.minutes as { n?: unknown; minutes?: unknown }[]) : []) {
    const key = id(m?.n);
    if (key && typeof m.minutes === 'number' && m.minutes > 0) minutes[key] = Math.min(240, Math.max(10, Math.round(m.minutes)));
  }
  return {
    order: ids(data.order),
    keep: ids(data.keep),
    fixed: ids(data.fixed),
    minutes,
    minutesLeft: typeof data.minutes_left === 'number' && data.minutes_left > 0 ? Math.min(960, Math.round(data.minutes_left)) : null,
    freeLeft: typeof data.free_left === 'number' ? data.free_left : null,
  };
}
