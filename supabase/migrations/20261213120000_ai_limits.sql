-- AI cost guards, part 3.
--  1. parse-tasks (speech/text -> tasks, and voice transcription for the chat) gets a daily
--     per-user budget too: table ai_usage, functions ai_take / ai_refund.
--  2. The chat budget also counts tokens, not only turns: a turn can be small or huge, so a
--     daily cap on «cost units» (see the chat function) stops oversized requests from adding up.
-- Everything here is called by the edge functions with the service role only.

create table if not exists public.ai_usage (
  user_id  uuid not null references auth.users (id) on delete cascade,
  day      date not null,
  calls    integer not null default 0,
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

-- Takes one call from today's budget: calls left after it, or -1 when used up (nothing taken).
create or replace function public.ai_take(p_user uuid, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.ai_usage (user_id, day, calls)
  values (p_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update
    set calls = public.ai_usage.calls + 1
    where public.ai_usage.calls < p_limit
  returning calls into n;
  if n is null then
    return -1;
  end if;
  return greatest(p_limit - n, 0);
end;
$$;

-- Gives one call back (the AI call failed, the user got nothing).
create or replace function public.ai_refund(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_usage
     set calls = calls - 1
   where user_id = p_user and day = (now() at time zone 'utc')::date and calls > 0;
$$;

-- Chat: cost units used today, next to the turns.
alter table public.chat_usage add column if not exists units bigint not null default 0;

-- Like chat_take, but also refuses when today's cost units have reached p_unit_limit.
create or replace function public.chat_take_units(p_user uuid, p_limit integer, p_unit_limit bigint)
returns integer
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
    where public.chat_usage.turns < p_limit and public.chat_usage.units < p_unit_limit
  returning turns into n;
  if n is null then
    return -1;
  end if;
  return greatest(p_limit - n, 0);
end;
$$;

-- Adds what a finished turn cost.
create or replace function public.chat_add_units(p_user uuid, p_units bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.chat_usage
     set units = units + greatest(p_units, 0)
   where user_id = p_user and day = (now() at time zone 'utc')::date;
$$;

-- Old rows are useless after a week: each day's first call clears them (cheap, small tables).
create or replace function public.ai_usage_cleanup()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.chat_usage where day < (now() at time zone 'utc')::date - 7;
  delete from public.ai_usage where day < (now() at time zone 'utc')::date - 7;
$$;

revoke execute on function public.ai_take(uuid, integer) from public, anon, authenticated;
revoke execute on function public.ai_refund(uuid) from public, anon, authenticated;
revoke execute on function public.chat_take_units(uuid, integer, bigint) from public, anon, authenticated;
revoke execute on function public.chat_add_units(uuid, bigint) from public, anon, authenticated;
revoke execute on function public.ai_usage_cleanup() from public, anon, authenticated;
grant execute on function public.ai_take(uuid, integer) to service_role;
grant execute on function public.ai_refund(uuid) to service_role;
grant execute on function public.chat_take_units(uuid, integer, bigint) to service_role;
grant execute on function public.chat_add_units(uuid, bigint) to service_role;
grant execute on function public.ai_usage_cleanup() to service_role;
