-- Public bucket for pictures used in auth e-mails (the mascot in supabase/templates). Read-only to
-- everyone through the public URL; uploads only with the service role (CLI).
insert into storage.buckets (id, name, public)
values ('email', 'email', true)
on conflict (id) do update set public = true;
