-- Refunded AI packs: RevenueCat reports a refunded purchase (status «refunded»); its credits are taken
-- back once (what is left of them, never below zero). Called by the edge functions only.

alter table public.iap_grants add column if not exists refunded_at timestamptz;

create or replace function public.ai_revoke(p_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.iap_grants;
begin
  update public.iap_grants set refunded_at = now()
   where id = p_id and refunded_at is null
  returning * into g;
  if g.id is null then
    return false;
  end if;
  update public.ai_wallet
     set credits_micros = greatest(credits_micros - g.micros, 0), updated_at = now()
   where user_id = g.user_id;
  return true;
end;
$$;

revoke execute on function public.ai_revoke(text) from public, anon, authenticated;
grant execute on function public.ai_revoke(text) to service_role;
