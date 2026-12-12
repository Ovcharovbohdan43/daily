-- AI wallet: what AI calls may still cost for a user, in micro-dollars (1 USD = 1,000,000) of OUR cost
-- (model tokens at list price, speech recognition by length).
--   * Pro gets a monthly allowance (edge function secret AI_PRO_MONTHLY_MICROS); it resets at the
--     start of every UTC calendar month. `spent_micros` is what was used of it this month.
--   * Bought packs (App Store consumables, through RevenueCat) add `credits_micros`. They never expire
--     and are used only after the monthly allowance (or right away on the free plan).
-- Written ONLY by the edge functions (service role). The app reads its own row through the
-- `sync-purchases` / `whoami` functions, not directly.

create table if not exists public.ai_wallet (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  month           date not null default (date_trunc('month', now() at time zone 'utc'))::date,
  spent_micros    bigint not null default 0,
  credits_micros  bigint not null default 0,
  updated_at      timestamptz not null default now()
);

alter table public.ai_wallet enable row level security;
revoke all on public.ai_wallet from anon, authenticated;

-- One row per credited purchase, so the same purchase is never credited twice
-- (id = RevenueCat's purchase id from the subscriber's non_subscriptions).
create table if not exists public.iap_grants (
  id          text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  product_id  text not null,
  micros      bigint not null,
  sandbox     boolean not null default false,
  created_at  timestamptz not null default now()
);

alter table public.iap_grants enable row level security;
revoke all on public.iap_grants from anon, authenticated;

-- The user's wallet row for the current month (created or reset as needed).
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
    set month = this_month, spent_micros = 0, updated_at = now()
    where public.ai_wallet.month < this_month;
  select * into w from public.ai_wallet where user_id = p_user;
  return w;
end;
$$;

-- What the user may still spend: what is left of the monthly allowance (Pro only) plus bought credits.
create or replace function public.ai_available(p_user uuid, p_allowance bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.ai_wallet := public.ai_wallet_current(p_user);
begin
  return greatest(p_allowance - w.spent_micros, 0) + w.credits_micros;
end;
$$;

-- Charges a finished AI call: first from the monthly allowance (p_allowance is 0 on the free plan),
-- the rest from bought credits, never below zero. Returns what is still available afterwards.
create or replace function public.ai_spend(p_user uuid, p_allowance bigint, p_cost bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.ai_wallet := public.ai_wallet_current(p_user);
  from_allowance bigint := least(greatest(p_allowance - w.spent_micros, 0), greatest(p_cost, 0));
  from_credits bigint := greatest(p_cost, 0) - from_allowance;
  left_after bigint;
begin
  update public.ai_wallet
     set spent_micros = spent_micros + from_allowance,
         credits_micros = greatest(credits_micros - from_credits, 0),
         updated_at = now()
   where user_id = p_user
  returning greatest(p_allowance - spent_micros, 0) + credits_micros into left_after;
  return left_after;
end;
$$;

-- Credits a bought pack once. Returns true when it was new.
create or replace function public.ai_grant(p_id text, p_user uuid, p_product text, p_micros bigint, p_sandbox boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
begin
  insert into public.iap_grants (id, user_id, product_id, micros, sandbox)
  values (p_id, p_user, p_product, p_micros, p_sandbox)
  on conflict (id) do nothing;
  get diagnostics n = row_count;
  if n = 0 then
    return false;
  end if;
  perform public.ai_wallet_current(p_user);
  update public.ai_wallet set credits_micros = credits_micros + greatest(p_micros, 0), updated_at = now() where user_id = p_user;
  return true;
end;
$$;

-- Pro from the App Store (through RevenueCat). Leaves Pro granted by hand (`set_pro`, source
-- manual/promo) alone unless the store date is later.
create or replace function public.set_store_pro(p_user uuid, p_until timestamptz)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
     set pro_until = p_until, pro_source = 'appstore', updated_at = now()
   where id = p_user
     and (pro_source is null or pro_source = 'appstore' or pro_until is null or pro_until < p_until);
$$;

revoke execute on function public.ai_wallet_current(uuid) from public, anon, authenticated;
revoke execute on function public.ai_available(uuid, bigint) from public, anon, authenticated;
revoke execute on function public.ai_spend(uuid, bigint, bigint) from public, anon, authenticated;
revoke execute on function public.ai_grant(text, uuid, text, bigint, boolean) from public, anon, authenticated;
revoke execute on function public.set_store_pro(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_wallet_current(uuid) to service_role;
grant execute on function public.ai_available(uuid, bigint) to service_role;
grant execute on function public.ai_spend(uuid, bigint, bigint) to service_role;
grant execute on function public.ai_grant(text, uuid, text, bigint, boolean) to service_role;
grant execute on function public.set_store_pro(uuid, timestamptz) to service_role;
