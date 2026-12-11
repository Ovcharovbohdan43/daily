-- Daily budget for the assistant chat: one row per user per UTC day, counting model turns.
-- Written ONLY by the chat edge function (service role) through chat_take_turn();
-- users can neither read nor change it.

create table if not exists public.chat_usage (
  user_id  uuid not null references auth.users (id) on delete cascade,
  day      date not null,
  turns    integer not null default 0,
  primary key (user_id, day)
);

alter table public.chat_usage enable row level security;
revoke all on public.chat_usage from anon, authenticated;

-- Atomically takes one turn from today's budget. Returns false when the budget is used up.
create or replace function public.chat_take_turn(p_user uuid, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.chat_usage (user_id, day, turns)
  values (p_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update
    set turns = public.chat_usage.turns + 1
    where public.chat_usage.turns < p_limit
  returning turns into n;
  return n is not null;
end;
$$;

revoke execute on function public.chat_take_turn(uuid, integer) from public, anon, authenticated;
grant execute on function public.chat_take_turn(uuid, integer) to service_role;

-- Old rows are useless after a day; keep the table small.
-- (Run from time to time, or schedule with pg_cron: delete from public.chat_usage where day < current_date - 7;)
