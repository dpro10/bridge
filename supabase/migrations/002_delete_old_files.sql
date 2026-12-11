-- Files and screenshots people send through Bridge are deleted after 24 hours.
-- Supabase Cron calls the `cleanup` Edge Function every 30 minutes through pg_net.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function public.old_transfers(max_rows int default 500) returns table(name text)
language sql security definer set search_path = '' as $$
  select o.name from storage.objects o
  where o.bucket_id = 'transfers' and o.created_at < now() - interval '24 hours'
  order by o.created_at
  limit max_rows;
$$;

create or replace function public.mark_files_deleted(ids text[]) returns void
language sql security definer set search_path = '' as $$
  update public.requests
  set result = coalesce(result, '{}'::jsonb) || '{"file_deleted": true}'::jsonb
  where id::text = any(ids);
$$;

revoke execute on function public.old_transfers(int) from public, anon, authenticated;
revoke execute on function public.mark_files_deleted(text[]) from public, anon, authenticated;
grant execute on function public.old_transfers(int) to service_role;
grant execute on function public.mark_files_deleted(text[]) to service_role;

select cron.schedule(
  'bridge-delete-old-files',
  '*/30 * * * *',
  $$ select net.http_post(
       url := 'https://tmlntucjubmafblcdats.supabase.co/functions/v1/cleanup',
       body := '{}'::jsonb,
       timeout_milliseconds := 30000
     ); $$
);
