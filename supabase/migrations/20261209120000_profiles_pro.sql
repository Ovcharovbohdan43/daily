-- Accounts: one profile per signed-in user, created automatically on sign-up.
-- Pro status lives here and can be changed ONLY by the server (service role / SQL editor),
-- never by the app itself: there are no insert/update/delete policies for users.

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  pro_until   timestamptz,          -- null = free; in the past = expired
  pro_source  text,                 -- manual | appstore | promo
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

revoke insert, update, delete on public.profiles from anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Admin helper (SQL editor or `npm run pro`): grant or revoke Pro by e-mail.
--   select public.set_pro('me@example.com', now() + interval '1 year');
--   select public.set_pro('me@example.com', null);
create or replace function public.set_pro(p_email text, p_until timestamptz, p_source text default 'manual')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
begin
  update public.profiles
     set pro_until = p_until, pro_source = case when p_until is null then null else p_source end, updated_at = now()
   where lower(email) = lower(p_email);
  get diagnostics n = row_count;
  return case when n = 0 then 'no such user' else 'ok' end;
end;
$$;

revoke all on function public.set_pro(text, timestamptz, text) from public, anon, authenticated;

-- Profiles for users who signed up before this migration.
insert into public.profiles (id, email)
select id, email from auth.users
on conflict (id) do nothing;
