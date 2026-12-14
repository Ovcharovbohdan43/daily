-- Sync of the planner between a user's devices (Daily Pro).
--
-- The phone keeps its SQLite database as the source of truth; this table holds the latest version
-- of every synced row, as JSON, one row per (user, table, row id). Conflicts are resolved per row:
-- the newer client timestamp wins (ties: the larger device id), so two devices that edit the same
-- task offline end up with the same version. Deletions are kept as tombstones (deleted = true).
--
-- Every accepted write takes the next value of sync_seq, so a device pulls «everything after the
-- last seq I saw» and never misses or double-counts a change. Clients never touch the table
-- directly: only sync_push / sync_pull below, which check the caller and their Pro.

create sequence if not exists public.sync_seq;

create table if not exists public.sync_rows (
  user_id  uuid    not null references auth.users (id) on delete cascade,
  tbl      text    not null check (tbl in ('lists', 'tasks', 'checklist_items', 'completions', 'day_notes', 'templates', 'memories')),
  row_id   text    not null check (length(row_id) between 1 and 200),
  data     jsonb,
  deleted  boolean not null default false,
  ts       bigint  not null,
  device   text    not null check (length(device) between 1 and 64),
  seq      bigint  not null,
  primary key (user_id, tbl, row_id)
);
create index if not exists sync_rows_user_seq on public.sync_rows (user_id, seq);

alter table public.sync_rows enable row level security;
revoke all on public.sync_rows from anon, authenticated;
revoke all on sequence public.sync_seq from anon, authenticated;

-- Sync is a Pro feature. Pro granted by hand (set_pro) counts too.
create or replace function public.sync_allowed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = p_user and pro_until > now());
$$;
revoke execute on function public.sync_allowed(uuid) from public, anon, authenticated;

-- Push: p_rows is a JSON array of {tbl, row_id, ts, deleted, data}, at most 500 per call.
-- Returns the server's version of every row that was NOT accepted (the server had a newer one),
-- so the device can apply it instead of keeping its stale copy.
create or replace function public.sync_push(p_device text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid       uuid := auth.uid();
  r         jsonb;
  max_ts    bigint := (extract(epoch from now()) * 1000)::bigint + 300000; -- clocks run ahead: at most 5 min
  v_ts      bigint;
  accepted  boolean;
  rejected  jsonb := '[]'::jsonb;
  total     integer;
begin
  if uid is null then
    raise exception 'unauthorized' using errcode = '28000';
  end if;
  if not public.sync_allowed(uid) then
    raise exception 'pro_required' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'bad_request' using errcode = '22023';
  end if;
  select count(*) into total from public.sync_rows where user_id = uid;
  if total + jsonb_array_length(p_rows) > 100000 then
    raise exception 'quota_exceeded' using errcode = 'P0001';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    if pg_column_size(r -> 'data') > 65536 then
      raise exception 'row_too_large' using errcode = '22023';
    end if;
    v_ts := least((r ->> 'ts')::bigint, max_ts);
    accepted := false;

    insert into public.sync_rows as s (user_id, tbl, row_id, data, deleted, ts, device, seq)
    values (
      uid,
      r ->> 'tbl',
      r ->> 'row_id',
      case when coalesce((r ->> 'deleted')::boolean, false) then null else r -> 'data' end,
      coalesce((r ->> 'deleted')::boolean, false),
      v_ts,
      p_device,
      nextval('public.sync_seq')
    )
    on conflict (user_id, tbl, row_id) do update
      set data = excluded.data, deleted = excluded.deleted, ts = excluded.ts, device = excluded.device, seq = excluded.seq
      where s.ts < excluded.ts or (s.ts = excluded.ts and s.device < excluded.device)
    returning true into accepted;

    if not coalesce(accepted, false) then
      rejected := rejected || coalesce((
        select jsonb_build_object('tbl', s.tbl, 'row_id', s.row_id, 'data', s.data, 'deleted', s.deleted, 'ts', s.ts, 'device', s.device, 'seq', s.seq)
        from public.sync_rows s
        where s.user_id = uid and s.tbl = r ->> 'tbl' and s.row_id = r ->> 'row_id'
      ), '[]'::jsonb);
    end if;
  end loop;

  return rejected;
end;
$$;

-- Pull: the caller's rows changed after p_after (a seq), oldest first.
create or replace function public.sync_pull(p_after bigint, p_limit integer default 500)
returns table (tbl text, row_id text, data jsonb, deleted boolean, ts bigint, device text, seq bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'unauthorized' using errcode = '28000';
  end if;
  if not public.sync_allowed(uid) then
    raise exception 'pro_required' using errcode = 'P0001';
  end if;
  return query
    select s.tbl, s.row_id, s.data, s.deleted, s.ts, s.device, s.seq
    from public.sync_rows s
    where s.user_id = uid and s.seq > coalesce(p_after, 0)
    order by s.seq
    limit least(greatest(coalesce(p_limit, 500), 1), 1000);
end;
$$;

revoke execute on function public.sync_push(text, jsonb) from public, anon;
revoke execute on function public.sync_pull(bigint, integer) from public, anon;
grant execute on function public.sync_push(text, jsonb) to authenticated;
grant execute on function public.sync_pull(bigint, integer) to authenticated;
