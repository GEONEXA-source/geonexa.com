-- GeoNEXA — hourly health alert by email. Run once in the Supabase SQL Editor (safe to run again). Needs health.sql first.
-- 1) Deploy the function:   supabase functions deploy health-alert --no-verify-jwt
-- 2) Secrets (Supabase → Edge Functions → Secrets): CRON_SECRET (any long random text), GMAIL_USER, GMAIL_APP_PASSWORD, optional ALERT_EMAIL.
-- 3) Replace REPLACE_WITH_YOUR_CRON_SECRET below with the same CRON_SECRET, then run this file. Never paste the secret anywhere else.

create table if not exists public.health_alert_state (
  id boolean primary key default true check (id),
  status text not null default 'ok', problems text, last_alert_at timestamptz, updated_at timestamptz default now()
);
alter table public.health_alert_state enable row level security;   -- no policies: only the server can read or write it
revoke all on public.health_alert_state from anon, authenticated;

-- let the server (service role, no signed-in user) read the database checks; signed-in people still need to be admins
create or replace function public.admin_health_db_gate() returns void language plpgsql stable as $$
begin
  if auth.uid() is not null and not public.gx_is_admin() then raise exception 'Admins only'; end if;
end $$;
do $$
declare d text;
begin
  select pg_get_functiondef('public.admin_health_db'::regproc) into d;
  if d is not null and position('if not public.gx_is_admin() then raise exception ''Admins only''; end if;' in d) > 0 then
    execute replace(d, 'if not public.gx_is_admin() then raise exception ''Admins only''; end if;', 'perform public.admin_health_db_gate();');
  end if;
end $$;
revoke all on function public.admin_health_db() from public, anon;
grant execute on function public.admin_health_db() to authenticated, service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('health-alert') where exists (select 1 from cron.job where jobname = 'health-alert');
select cron.schedule('health-alert', '0 * * * *', $$
  select net.http_post(
    url := 'https://ogwckglzluhjwmucrodb.supabase.co/functions/v1/health-alert',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'REPLACE_WITH_YOUR_CRON_SECRET'),
    body := '{}'::jsonb);
$$);
-- Check it is scheduled:  select jobname, schedule from cron.job;     Turn it off:  select cron.unschedule('health-alert');
