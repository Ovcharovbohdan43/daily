-- «День сломался» (edge function plan-day, mode "rescue"): the free plan gets a few, once per account;
-- after that it needs Pro or bought credits. Counted here, so reinstalling the app does not reset it.

create table if not exists public.ai_rescues (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  used     integer not null default 0
);

alter table public.ai_rescues enable row level security;
revoke all on public.ai_rescues from anon, authenticated;

-- Takes one free rescue: how many are left after it, or -1 when they are used up (nothing taken).
create or replace function public.ai_rescue_take(p_user uuid, p_max integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if p_max < 1 then
    return -1;
  end if;
  insert into public.ai_rescues (user_id, used) values (p_user, 1)
  on conflict (user_id) do update
    set used = public.ai_rescues.used + 1
    where public.ai_rescues.used < p_max
  returning used into n;
  return case when n is null then -1 else p_max - n end;
end;
$$;

-- Gives it back when the call failed.
create or replace function public.ai_rescue_refund(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_rescues set used = greatest(used - 1, 0) where user_id = p_user;
$$;

revoke execute on function public.ai_rescue_take(uuid, integer) from public, anon, authenticated;
revoke execute on function public.ai_rescue_refund(uuid) from public, anon, authenticated;
grant execute on function public.ai_rescue_take(uuid, integer) to service_role;
grant execute on function public.ai_rescue_refund(uuid) to service_role;
