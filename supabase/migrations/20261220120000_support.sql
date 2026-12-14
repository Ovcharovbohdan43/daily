-- Support tickets from the app (Settings → Contact support), sent by the `support` function.
-- Kept as a backup of what was e-mailed and for the rate limit; only the function (service role) reads or writes.

create table if not exists public.support_tickets (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  user_id     uuid references auth.users (id) on delete set null,
  email       text not null check (char_length(email) <= 254),
  category    text not null check (category in ('question', 'bug', 'idea', 'billing', 'account')),
  message     text not null check (char_length(message) between 1 and 5000),
  meta        jsonb not null default '{}'::jsonb,
  ip_hash     text not null,
  sent_at     timestamptz
);

create index if not exists support_tickets_ip_recent on public.support_tickets (ip_hash, created_at desc);
create index if not exists support_tickets_user_recent on public.support_tickets (user_id, created_at desc);

alter table public.support_tickets enable row level security;
revoke all on public.support_tickets from anon, authenticated;
