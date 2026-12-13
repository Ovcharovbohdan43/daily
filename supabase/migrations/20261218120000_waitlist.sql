-- Landing page waitlist (landing/, form posts to the `waitlist` edge function).
-- Written ONLY by that function (service role); nobody can read or write it with the public key.

create table if not exists public.waitlist (
  id          uuid primary key default gen_random_uuid(),
  email       text not null check (char_length(email) <= 254),
  -- One row per address, whatever the case or spaces.
  email_norm  text generated always as (lower(btrim(email))) stored unique,
  platform    text not null default 'ios' check (platform in ('ios', 'android')),
  locale      text check (locale in ('ru', 'en')),
  source      text check (char_length(source) <= 40),
  utm         text check (char_length(utm) <= 80),
  -- SHA-256 of the client IP with a server-side salt: enough to slow down floods, not to identify anyone.
  ip_hash     text,
  created_at  timestamptz not null default now(),
  -- Set when the launch e-mail goes out or the person unsubscribes.
  notified_at timestamptz,
  unsubscribed_at timestamptz
);

create index if not exists waitlist_ip_recent on public.waitlist (ip_hash, created_at desc);

alter table public.waitlist enable row level security;
revoke all on public.waitlist from anon, authenticated;
