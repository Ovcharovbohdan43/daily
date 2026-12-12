-- Store Pro (RevenueCat sync) no longer overwrites a manual decision: it writes only to profiles whose Pro
-- came from the App Store (or never was set), or when the store date is later than a manual one.
-- To take Pro away by hand: pro_source = 'manual', pro_until = null (an empty pro_source would be
-- filled again from an active store subscription).
create or replace function public.set_store_pro(p_user uuid, p_until timestamptz)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
     set pro_until = p_until, pro_source = 'appstore', updated_at = now()
   where id = p_user
     and (pro_source is null or pro_source = 'appstore' or pro_until < p_until);
$$;
