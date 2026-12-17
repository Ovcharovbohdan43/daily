-- E-mails received at the support inbox (hello@, Resend Receiving), from the `email.received`
-- webhook of the `support` function. One row per received e-mail: email_id is Resend's id, so a
-- webhook retry finds the row instead of forwarding twice. ticket_id is set when the e-mail is a
-- user's answer to a ticket (its number in the subject, sent from the ticket's address); the reply
-- page then shows it in the ticket's history. Only the function (service role) reads or writes.

create table if not exists public.support_inbound (
  email_id      text primary key,
  received_at   timestamptz not null default now(),
  ticket_id     uuid references public.support_tickets (id) on delete cascade,
  from_email    text not null,
  subject       text not null default '',
  -- The new part of the message (quoted history cut off), for the ticket history.
  text          text not null default '' check (char_length(text) <= 10000),
  forwarded_at  timestamptz
);

create index if not exists support_inbound_ticket on public.support_inbound (ticket_id, received_at) where ticket_id is not null;

alter table public.support_inbound enable row level security;
revoke all on public.support_inbound from anon, authenticated;
