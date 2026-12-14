-- GeoNEXA — schedule for payment receipts and expiry reminder emails (every 10 minutes). Run receipts.sql first.
-- 1) Deploy:  supabase functions deploy billing-notify --no-verify-jwt     (or paste the function code in the dashboard and turn "Verify JWT" off)
-- 2) Secrets: CRON_SECRET (same value as for health-alert), GMAIL_USER, GMAIL_APP_PASSWORD.
-- 3) Replace REPLACE_WITH_YOUR_CRON_SECRET below with that same CRON_SECRET, then run this file. Never paste the secret anywhere else.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('billing-notify') where exists (select 1 from cron.job where jobname = 'billing-notify');
select cron.schedule('billing-notify', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://ogwckglzluhjwmucrodb.supabase.co/functions/v1/billing-notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'REPLACE_WITH_YOUR_CRON_SECRET'),
    body := '{}'::jsonb);
$$);
-- Even without this schedule, receipts and in-app notices appear when the person opens Receipts. Turn emails off:  select cron.unschedule('billing-notify');
