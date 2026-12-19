import { normalize, stem } from '@/features/memory/search';

/**
 * PURE: which of the assistant's memory facts a dictation or typed text is about, so the task
 * parser can use them («забрать Мишу» + «Миша заканчивает в 17:00» → a task at 16:40).
 * Only these few facts leave the phone, never the whole memory. Unit-tested.
 *
 * Words shorter than 4 letters and everyday words («завтра», «надо») are ignored: they would tie
 * any text to any fact. A fact counts when one of the remaining word stems starts a word in it.
 */
const STOP = new Set([
  'завтра', 'сегодня', 'послезавтра', 'вечером', 'утром', 'днем', 'ночью', 'потом', 'сейчас', 'после', 'перед', 'через',
  'надо', 'нужно', 'хочу', 'можно', 'будет', 'сделать', 'напомни', 'напомнить', 'пожалуйста', 'также', 'тоже', 'ещё', 'еще',
  'понедельник', 'вторник', 'среду', 'среда', 'четверг', 'пятницу', 'пятница', 'субботу', 'суббота', 'воскресенье',
  'минут', 'часов', 'часа', 'неделю', 'месяц', 'каждый', 'каждую', 'каждое',
  'tomorrow', 'today', 'tonight', 'morning', 'evening', 'afternoon', 'need', 'have', 'remind', 'please', 'every', 'also',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'week', 'month', 'hour', 'hours', 'minutes',
  'that', 'this', 'with', 'from', 'then', 'after', 'before',
]);
export const MAX_FACTS = 6;
const MAX_FACT_CHARS = 300;

function stems(text: string): string[] {
  const words = normalize(text).match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter((w) => w.length >= 4 && !STOP.has(w) && !/^\p{N}+$/u.test(w)).map(stem))];
}

export function relevantFacts(text: string, facts: readonly string[], limit = MAX_FACTS): string[] {
  const query = stems(text);
  if (!query.length) return [];
  const scored = facts
    .map((fact) => {
      const words = normalize(fact).match(/[\p{L}\p{N}]+/gu) ?? [];
      return { fact, score: query.filter((s) => words.some((w) => w.startsWith(s))).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  // A fact sharing a single word is kept only when nothing shares more: «поздравить маму с днём
  // рождения» takes the birthday, not the other fact that merely mentions mum.
  const best = scored[0]?.score ?? 0;
  return scored
    .filter((x) => x.score >= 2 || x.score === best)
    .slice(0, limit)
    .map((x) => x.fact.slice(0, MAX_FACT_CHARS));
}
