/**
 * Landing settings.
 * waitlistUrl   where the form posts: the Supabase edge function `waitlist` (supabase/functions/waitlist).
 *               Empty string: the form works in demo mode and only pretends to send (local preview).
 * showCountFrom «Уже N в листе ожидания» under the forms, once at least this many have signed up. 0: never.
 * proPrice      Pro price for the plans card, e.g. { ru: '299 ₽ в месяц', en: '$3.99 a month' }.
 *               null: the card says «Подписка» / «Subscription».
 */
window.DAILY_CONFIG = {
  waitlistUrl: 'https://pcrlfulofryrayvywbzl.supabase.co/functions/v1/waitlist',
  showCountFrom: 0, // the forms are for Android only now: a total with iPhone sign-ups would mislead
  proPrice: null,
};
