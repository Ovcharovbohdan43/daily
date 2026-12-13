-- Waitlist: a secret per address for the unsubscribe link in the launch e-mail
-- (https://dailyplannerai.site/unsubscribe.html?t=<token>, handled by the `waitlist` function).

alter table public.waitlist
  add column if not exists unsubscribe_token uuid not null default gen_random_uuid();

create unique index if not exists waitlist_unsubscribe_token on public.waitlist (unsubscribe_token);
