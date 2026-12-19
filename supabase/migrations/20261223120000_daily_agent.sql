-- Server-side Daily («Дейли пишет первым», Daily Pro with sync).
--
-- Every hour pg_cron calls the edge function `daily-agent`. For each user who turned it on, whose
-- local hour is a slot (8:00, 19:00, Sunday 18:00) and who got nothing today, it looks at the
-- synced tasks (sync_rows) for a reason to write: an event to prepare for, a deadline, a task stuck
-- for days, the week in review. Found one: the AI words a short message with an optional proposal
-- (move a task, add one, add a checklist), it is stored here and sent as a push. The app shows it in
-- the chat; the user accepts (applied on the phone, with undo), talks it over, or turns it down.
-- Nothing is changed on the server: proposals are only applied by the app after the user agrees.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Devices that receive Daily's messages (Expo push tokens).
create table if not exists public.push_tokens (
  token      text primary key check (length(token) between 10 and 300),
  user_id    uuid not null references auth.users (id) on delete cascade,
  time_zone  text not null default 'UTC' check (length(time_zone) between 1 and 64),
  lang       text not null default 'ru' check (lang in ('ru', 'en')),
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user on public.push_tokens (user_id);

create table if not exists public.agent_messages (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  -- The user's local date when it was written: at most one message a day.
  local_day    text not null,
  occasion     text not null,
  kind         text not null,
  text         text not null check (length(text) between 1 and 600),
  -- What «Да» does, applied by the app: [{type: 'reschedule'|'add_task'|'add_checklist', ...}].
  actions      jsonb not null default '[]'::jsonb,
  accept_label text,
  status       text not null default 'new' check (status in ('new', 'seen', 'accepted', 'dismissed'))
);
create index if not exists agent_messages_user on public.agent_messages (user_id, created_at desc);

-- Reasons already used (written about or turned down): never raised twice.
create table if not exists public.agent_occasions (
  user_id    uuid not null references auth.users (id) on delete cascade,
  key        text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.profiles add column if not exists agent_enabled boolean not null default false;
alter table public.profiles add column if not exists agent_consent_at timestamptz;

alter table public.push_tokens enable row level security;
alter table public.agent_messages enable row level security;
alter table public.agent_occasions enable row level security;
revoke all on public.push_tokens, public.agent_messages, public.agent_occasions from anon, authenticated;

-- The device registers (or refreshes) its push token, time zone and language.
create or replace function public.agent_register(p_token text, p_time_zone text, p_lang text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  insert into public.push_tokens (token, user_id, time_zone, lang, updated_at)
  values (p_token, uid, coalesce(nullif(p_time_zone, ''), 'UTC'), case when p_lang = 'en' then 'en' else 'ru' end, now())
  on conflict (token) do update
    set user_id = uid, time_zone = excluded.time_zone, lang = excluded.lang, updated_at = now();
end;
$$;

create or replace function public.agent_unregister(p_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_tokens where token = p_token and user_id = auth.uid();
$$;

-- Turn «Дейли пишет первым» on or off; turning it on records the consent time.
create or replace function public.agent_set(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  update public.profiles
     set agent_enabled = p_enabled,
         agent_consent_at = case when p_enabled then now() else agent_consent_at end
   where id = uid;
  return p_enabled;
end;
$$;

create or replace function public.agent_get()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select agent_enabled from public.profiles where id = auth.uid()), false);
$$;

-- Messages still waiting for an answer, last two weeks.
create or replace function public.agent_inbox()
returns setof public.agent_messages
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.agent_messages
   where user_id = auth.uid() and status in ('new', 'seen') and created_at > now() - interval '14 days'
   order by created_at;
$$;

create or replace function public.agent_answer(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('seen', 'accepted', 'dismissed') then raise exception 'bad status'; end if;
  update public.agent_messages set status = p_status
   where id = p_id and user_id = auth.uid()
     and (p_status <> 'seen' or status = 'new');
end;
$$;

revoke execute on function public.agent_register(text, text, text), public.agent_unregister(text), public.agent_set(boolean),
  public.agent_get(), public.agent_inbox(), public.agent_answer(uuid, text) from public, anon;
grant execute on function public.agent_register(text, text, text), public.agent_unregister(text), public.agent_set(boolean),
  public.agent_get(), public.agent_inbox(), public.agent_answer(uuid, text) to authenticated;

-- Hourly run. The function checks the `x-agent-token` header against its AGENT_TOKEN secret; the
-- same value lives in Vault as `agent_token` (set once: select vault.create_secret('<token>', 'agent_token');).
do $$
begin
  perform cron.unschedule('daily-agent') where exists (select 1 from cron.job where jobname = 'daily-agent');
end $$;
select cron.schedule(
  'daily-agent',
  '5 * * * *',
  $job$
  select net.http_post(
    url := 'https://pcrlfulofryrayvywbzl.supabase.co/functions/v1/daily-agent',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-agent-token', (select decrypted_secret from vault.decrypted_secrets where name = 'agent_token')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);
