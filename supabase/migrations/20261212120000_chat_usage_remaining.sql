-- Chat budget, part 2: report what is left, and give a turn back when the model call failed.
-- chat_take_turn (boolean) from 20261211120000 stays for function versions deployed before this one.

-- Takes one turn from today's budget. Returns the turns left after it (0 or more),
-- or -1 when the budget was already used up (nothing taken).
create or replace function public.chat_take(p_user uuid, p_limit integer)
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
    where public.chat_usage.turns < p_limit
  returning turns into n;
  if n is null then
    return -1;
  end if;
  return greatest(p_limit - n, 0);
end;
$$;

-- Gives back one turn taken today (the model call failed, so the user got nothing for it).
create or replace function public.chat_refund_turn(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.chat_usage
     set turns = turns - 1
   where user_id = p_user and day = (now() at time zone 'utc')::date and turns > 0;
$$;

revoke execute on function public.chat_take(uuid, integer) from public, anon, authenticated;
revoke execute on function public.chat_refund_turn(uuid) from public, anon, authenticated;
grant execute on function public.chat_take(uuid, integer) to service_role;
grant execute on function public.chat_refund_turn(uuid) to service_role;
