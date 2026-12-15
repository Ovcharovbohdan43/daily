-- Free-plan cost cap: what the free AI calls of a user cost US this UTC month, in micro-dollars.
-- The free daily parses (parse-tasks) and, while AI_PAYWALL is off, the assistant are paid by us;
-- edge functions stop the free use once `free_micros` reaches AI_FREE_MONTHLY_MICROS (default $2).
-- Kept apart from `spent_micros` so free use never eats into a Pro allowance bought later that month.

alter table public.ai_wallet add column if not exists free_micros bigint not null default 0;

-- Same as before, and the monthly reset now clears the free counter too.
create or replace function public.ai_wallet_current(p_user uuid)
returns public.ai_wallet
language plpgsql
security definer
set search_path = ''
as $$
declare
  this_month date := (date_trunc('month', now() at time zone 'utc'))::date;
  w public.ai_wallet;
begin
  insert into public.ai_wallet (user_id, month) values (p_user, this_month)
  on conflict (user_id) do update
    set month = this_month, spent_micros = 0, free_micros = 0, updated_at = now()
    where public.ai_wallet.month < this_month;
  select * into w from public.ai_wallet where user_id = p_user;
  return w;
end;
$$;

-- What is left of the free-plan cap this month.
create or replace function public.ai_free_left(p_user uuid, p_cap bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.ai_wallet := public.ai_wallet_current(p_user);
begin
  return greatest(p_cap - w.free_micros, 0);
end;
$$;

-- Records what a free call cost us. Returns the month's free total afterwards.
create or replace function public.ai_free_spend(p_user uuid, p_cost bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.ai_wallet := public.ai_wallet_current(p_user);
  total bigint;
begin
  update public.ai_wallet
     set free_micros = free_micros + greatest(p_cost, 0), updated_at = now()
   where user_id = p_user
  returning free_micros into total;
  return total;
end;
$$;

revoke execute on function public.ai_wallet_current(uuid) from public, anon, authenticated;
revoke execute on function public.ai_free_left(uuid, bigint) from public, anon, authenticated;
revoke execute on function public.ai_free_spend(uuid, bigint) from public, anon, authenticated;
grant execute on function public.ai_wallet_current(uuid) to service_role;
grant execute on function public.ai_free_left(uuid, bigint) to service_role;
grant execute on function public.ai_free_spend(uuid, bigint) to service_role;
