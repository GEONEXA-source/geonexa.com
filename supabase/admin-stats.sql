-- GeoNEXA AI — admin statistics. Run once in Supabase SQL Editor.
-- Every number is measured on its own: if one table is missing or broken, only that number shows
-- "unavailable" and everything else still loads.
-- counts emails sent per day (the weather-email function writes here); Gmail allows about 500 a day
create table if not exists public.email_daily_usage (
  day date primary key, sent integer not null default 0, failed integer not null default 0);
alter table public.email_daily_usage enable row level security;   -- no policies: only the server and admin_site_stats() touch it

create or replace function public.admin_site_stats()
returns jsonb language plpgsql stable security definer set search_path = public, cadastral, extensions as $$
declare out jsonb := '{}'::jsonb; v numeric;
  m record;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  for m in select * from (values
    ('users_total',      'select count(*) from public.profiles'),
    ('users_7d',         'select count(*) from public.profiles where created_at > now() - interval ''7 days'''),
    ('users_30d',        'select count(*) from public.profiles where created_at > now() - interval ''30 days'''),
    ('online_15m',       'select count(*) from public.profiles where last_seen_at > now() - interval ''15 minutes'''),
    ('active_24h',       'select count(*) from public.profiles where last_seen_at > now() - interval ''1 day'''),
    ('active_7d',        'select count(*) from public.profiles where last_seen_at > now() - interval ''7 days'''),
    ('subscribed',       'select count(*) from public.profiles where is_subscribed and (subscription_expires_at is null or subscription_expires_at > now())'),
    ('engineers',        'select count(*) from public.profiles where lower(coalesce(role,user_type,'''')) like ''%engineer%'' or lower(coalesce(role,user_type,'''')) like ''%surveyor%'''),
    ('notaires',         'select count(*) from public.notaires'),
    ('admins',           'select count(*) from public.profiles where lower(coalesce(role,user_type,'''')) in (''admin'',''owner'')'),
    ('direct_messages',  'select count(*) from public.direct_messages'),
    ('dm_24h',           'select count(*) from public.direct_messages where created_at > now() - interval ''1 day'''),
    ('community_msgs',   'select count(*) from public.community_messages'),
    ('community_24h',    'select count(*) from public.community_messages where created_at > now() - interval ''1 day'''),
    ('engineer_msgs',    'select count(*) from cadastral.engineer_messages'),
    ('saved_properties', 'select count(*) from public.saved_properties'),
    ('listings',         'select count(*) from public.land_listings'),
    ('parcels',          'select count(*) from cadastral.parcels'),
    ('boqs',             'select count(*) from public.qs_boqs'),
    ('qs_projects',      'select count(*) from public.qs_projects'),
    ('rasters_active',   'select count(*) from public.raster_layers where is_active'),
    ('ai_today',         'select coalesce(max(used),0) from public.ai_daily_usage where day = (now() at time zone ''America/Los_Angeles'')::date'),
    ('emails_today',    'select coalesce(sum(sent),0) from public.email_daily_usage where day = (now() at time zone ''utc'')::date'),
    ('emails_failed_today', 'select coalesce(sum(failed),0) from public.email_daily_usage where day = (now() at time zone ''utc'')::date'),
    ('limit_ai',        'select public.gx_limit(''ai_daily'',1400)'),
    ('limit_email',     'select public.gx_limit(''email_daily'',500)'),
    ('verifications_pending', 'select count(*) from public.professional_verifications where lower(coalesce(status,''pending'')) = ''pending''')
  ) t(k, q) loop
    begin
      execute m.q into v;
      out := out || jsonb_build_object(m.k, jsonb_build_object('v', v));
    exception when others then
      out := out || jsonb_build_object(m.k, jsonb_build_object('err', sqlerrm));
    end;
  end loop;
  -- sign-ups per day, last 14 days
  begin
    out := out || jsonb_build_object('signups', (
      select jsonb_agg(jsonb_build_object('d', to_char(d,'MM-DD'), 'n', coalesce(c.n,0)) order by d)
      from generate_series((now()::date - 13), now()::date, interval '1 day') d
      left join (select created_at::date dd, count(*) n from public.profiles group by 1) c on c.dd = d::date));
  exception when others then out := out || jsonb_build_object('signups', jsonb_build_object('err', sqlerrm)); end;
  -- users by role
  begin
    out := out || jsonb_build_object('roles', (select jsonb_agg(jsonb_build_object('r', r, 'n', n) order by n desc)
      from (select coalesce(nullif(lower(coalesce(role,user_type,'')),''),'user') r, count(*) n from public.profiles group by 1) x));
  exception when others then out := out || jsonb_build_object('roles', jsonb_build_object('err', sqlerrm)); end;
  -- database size
  begin out := out || jsonb_build_object('db_mb', jsonb_build_object('v', round(pg_database_size(current_database())/1048576.0,1)));
  exception when others then out := out || jsonb_build_object('db_mb', jsonb_build_object('err', sqlerrm)); end;
  return out;
end $$;
revoke all on function public.admin_site_stats() from public, anon;
grant execute on function public.admin_site_stats() to authenticated;

-- Safety: make sure everyone can only call admin functions if they pass the admin check.
-- (Lists any admin_* function that does not call gx_is_admin(); run it to review.)
-- select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
-- where n.nspname='public' and p.proname like 'admin\_%' and p.prosrc not ilike '%is_admin%';
