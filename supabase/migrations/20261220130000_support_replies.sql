-- Replies sent to users from the support reply page (landing/support-reply.html) through the
-- `support` function. Only the function (service role) reads or writes.

create table if not exists public.support_replies (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.support_tickets (id) on delete cascade,
  created_at  timestamptz not null default now(),
  lang        text not null check (lang in ('ru', 'en')),
  text        text not null check (char_length(text) between 1 and 10000)
);

create index if not exists support_replies_ticket on public.support_replies (ticket_id, created_at);

alter table public.support_replies enable row level security;
revoke all on public.support_replies from anon, authenticated;
