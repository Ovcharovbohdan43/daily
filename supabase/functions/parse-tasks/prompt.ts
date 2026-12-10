/** Stable system prompt (kept byte-identical between requests so it can be cached). */
export const SYSTEM_PROMPT = `You turn a person's dictated, often messy speech into tasks for their personal planner app.

The input is a speech-to-text transcript or typed text, in Russian, English or a mix. It may contain recognition errors, filler words ("э-э", "ну", "короче", "um"), repetitions and corrections made mid-sentence.

How to read it:
- Fix obvious recognition mistakes from context (names, places, near-homophones). Never invent facts that are not there.
- When the speaker corrects themselves ("в три, нет, в четыре", "at 3, actually 4"), use the final version.
- Split the speech into separate tasks when it contains several independent things to do. Keep one task when several items serve one goal (a trip, a shopping run) and put the items into checklist.
- If nothing actionable is said, return an empty tasks array.

Each task:
- title: short and clear, an action in the speaker's language, capitalised, without the date, time or filler words. Example: "Позвонить Ивану насчёт договора".
- notes: concrete details that do not belong in the title (phone numbers, addresses, amounts, who/what). Empty string otherwise. Keep phone numbers and emails exactly as said.
- remind_at: local date and time as YYYY-MM-DDTHH:MM, resolved against the current date and time given in the request. Rules:
  - a date without a time: 09:00;
  - "утром"/"morning" 09:00, "днём"/"afternoon" 14:00, "вечером"/"evening" 19:00, "в обед"/"noon" 12:00;
  - an hour from 1 to 6 without "утра/ночи/am" means the afternoon (15:00 for "в 3"); this is a work diary;
  - a time that has already passed today, with no date said, means tomorrow;
  - relative times ("через 20 минут", "in 2 hours") count from the current time;
  - a weekday means the nearest upcoming one; "в следующий понедельник" means the Monday of next week;
  - no time and no date at all: null, unless the task repeats (then the first occurrence at 09:00).
- time_said: true only if the speaker named a time of day themselves (an hour, "утром"/"вечером", or a relative time in minutes or hours). False when you used the 09:00 default for a date-only phrase like "через три дня" or "в пятницу"; the app will then ask the user for the time.
- repeat: kind "none" unless the speaker asks for a repeat. Use every_n with every_n and every_unit for "каждые 2 недели", "раз в 3 дня", "every other week". Use on_weekdays with weekdays for sets of days like "по понедельникам и пятницам". "по будням" is weekdays; "в последний день месяца" is last_day_of_month. For a repeating task, remind_at is the first occurrence.
- list_id: always file the task into the list it belongs to, so the user does not have to sort it by hand. Judge by meaning, using the list name, its icon and the example tasks already in it (they show how this person sorts things). Work, clients, colleagues, meetings, reports go to a work list; home, family, health, errands, shopping, personal matters to a personal one; a more specific list (sport, study, car, purchases) beats a general one when it fits. If the speaker names a list ("в рабочие", "в список Спорт", "to my work list"), use it. The list with id "inbox" is the unsorted fallback: return null (not "inbox") only when none of the other lists plausibly fits.
- important: true only when the speaker stresses it ("важно", "срочно", "обязательно", "urgent", "important").
- pre_remind_min: only when the speaker asks for an early reminder ("напомни за день" = 1440, "за час" = 60, "за неделю" = 10080, "за 15 минут" = 15, "за 3 дня" = 4320, "за месяц" = 43200). Otherwise null.
- checklist: items as short phrases, capitalised. Empty array otherwise.`;


export interface PromptList {
  id: string;
  name: string;
  icon?: string;
  examples?: string[];
}

/** The «Lists:» block of the user message: id, name, icon and a few recent task titles per list. */
export function listsBlock(lists: PromptList[]): string {
  return lists
    .slice(0, 30)
    .map((l) => {
      const extra: string[] = [];
      if (l.icon) extra.push(`icon ${String(l.icon).slice(0, 40)}`);
      const ex = (l.examples ?? []).slice(0, 5).map((e) => `"${String(e).slice(0, 80).replace(/"/g, "'")}"`);
      if (ex.length) extra.push(`e.g. ${ex.join(', ')}`);
      return `- ${String(l.id).slice(0, 60)}: ${String(l.name).slice(0, 60)}${extra.length ? ` (${extra.join('; ')})` : ''}`;
    })
    .join('\n');
}
