-- Who actually uses the app.
--
-- The app reports «I am in use» (touch_active) when it opens or comes back, at most once an hour,
-- so profiles.last_seen_at is the last time the user had the app open while signed in.
-- users_overview (for the owner in the dashboard, not reachable from the app) shows each account
-- with a status: active (seen in the last 7 days), inactive (7-30 days), dormant (over 30 days, or
-- never since this was added). Accounts are not deleted automatically: an account costs nothing
-- while unused, and it may hold bought AI credits or Pro.
-- The server-side Daily (daily-agent) uses it too: inactive users get only the weekly review,
-- dormant ones nothing, so no AI money is spent on people who stopped opening the app.

alter table public.profiles add column if not exists last_seen_at timestamptz;
create index if not exists profiles_last_seen on public.profiles (last_seen_at);

create or replace function public.touch_active()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles set last_seen_at = now()
   where id = auth.uid() and (last_seen_at is null or last_seen_at < now() - interval '1 hour');
$$;
revoke execute on function public.touch_active() from public, anon;
grant execute on function public.touch_active() to authenticated;

create or replace view public.users_overview
with (security_invoker = true)
as
select
  p.id,
  p.email,
  p.created_at,
  p.last_seen_at,
  (p.pro_until is not null and p.pro_until > now()) as pro,
  p.pro_until,
  case
    when p.last_seen_at > now() - interval '7 days' then 'active'
    when p.last_seen_at > now() - interval '30 days' then 'inactive'
    else 'dormant'
  end as status,
  p.agent_enabled
from public.profiles p
order by p.last_seen_at desc nulls last;

revoke all on public.users_overview from public, anon, authenticated;
