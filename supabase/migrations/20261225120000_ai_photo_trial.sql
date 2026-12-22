-- Tasks from a photo (parse-tasks with `image`) are part of Pro. The free plan gets ONE photo, once per
-- account, to see what it does. Counted here, by the server: reinstalling the app does not bring it back.
--   used_at   set while the free photo is being read, and for good once it gave tasks;
--   attempts  photos the free plan had read in all: one with no tasks in it does not use up the free
--             photo, but only a few such tries are allowed, each of them costs us an AI call.

create table if not exists public.ai_photo_trial (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  attempts integer not null default 0,
  used_at  timestamptz
);

alter table public.ai_photo_trial enable row level security;
revoke all on public.ai_photo_trial from anon, authenticated;

-- Takes the free photo: true when it was still there. One statement, so two requests cannot both get it.
create or replace function public.ai_photo_take(p_user uuid, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.ai_photo_trial (user_id, attempts, used_at)
  values (p_user, 1, now())
  on conflict (user_id) do update
    set attempts = public.ai_photo_trial.attempts + 1, used_at = now()
    where public.ai_photo_trial.used_at is null and public.ai_photo_trial.attempts < p_max
  returning attempts into n;
  return n is not null;
end;
$$;

-- Gives it back: p_failed when our side failed (the try is not counted either).
create or replace function public.ai_photo_refund(p_user uuid, p_failed boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_photo_trial
     set used_at = null,
         attempts = greatest(attempts - case when p_failed then 1 else 0 end, 0)
   where user_id = p_user;
$$;

-- Whether the free photo is still there (shown on the button in the app).
create or replace function public.ai_photo_left(p_user uuid, p_max integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.ai_photo_trial where user_id = p_user and (used_at is not null or attempts >= p_max)
  );
$$;

revoke execute on function public.ai_photo_take(uuid, integer) from public, anon, authenticated;
revoke execute on function public.ai_photo_refund(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.ai_photo_left(uuid, integer) from public, anon, authenticated;
grant execute on function public.ai_photo_take(uuid, integer) to service_role;
grant execute on function public.ai_photo_refund(uuid, boolean) to service_role;
grant execute on function public.ai_photo_left(uuid, integer) to service_role;
