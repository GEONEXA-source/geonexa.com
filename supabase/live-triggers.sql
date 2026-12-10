-- GeoNEXA AI — makes the Live Monitor follow the REAL life of the site.
-- Every real action (sign-in, sign-up, message, post, AI answer, email, payment, class seat, request, error…)
-- now writes one line to the monitor by itself, straight from the database, whichever page or phone it came from.
-- Needs live-monitor.sql first. Safe to run again. A broken trigger can never block the real action (it swallows its own errors).

create or replace function public.gx_live_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text := TG_ARGV[0]; col text := TG_ARGV[1]; mode text := coalesce(TG_ARGV[2], 'ins'); arg text := TG_ARGV[3];
        j jsonb; o jsonb; uid uuid; ref text := left(TG_TABLE_NAME, 40);
begin
  begin
    j := to_jsonb(NEW); o := case when TG_OP = 'UPDATE' then to_jsonb(OLD) else '{}'::jsonb end;
    begin uid := nullif(j ->> col, '')::uuid; exception when others then uid := null; end;
    if mode = 'status' then
      if TG_OP = 'UPDATE' and (o ->> 'status') is distinct from (j ->> 'status') then
        k := case j ->> 'status' when 'successful' then 'payment_ok' when 'paid' then 'payment_ok' when 'failed' then 'payment_failed' else null end;
      else k := null; end if;
    elsif mode = 'changed' then
      if TG_OP <> 'UPDATE' or (o ->> arg) is not distinct from (j ->> arg) or (j ->> arg) is null then k := null; end if;
    elsif mode = 'increase' then
      if TG_OP = 'UPDATE' and coalesce((j ->> arg)::numeric, 0) <= coalesce((o ->> arg)::numeric, 0) then k := null; end if;
    elsif mode = 'syslog' then
      if j ->> 'level' <> 'error' then k := null; else ref := left(coalesce(j ->> 'kind', 'system'), 40); end if;
    end if;
    if k is not null then insert into public.activity_log(kind, user_id, ref) values (k, uid, ref); end if;
  exception when others then null;   -- never block the real action
  end;
  return NEW;
end $$;
revoke all on function public.gx_live_trigger() from public, anon, authenticated;

-- (table, trigger, event, kind, actor column, mode, argument)
do $$
declare s record;
begin
  for s in select * from (values
    ('auth.users',                      'gx_live_login',    'update', 'login_ok',        'id',         'changed',  'last_sign_in_at'),
    ('public.profiles',                 'gx_live_signup',   'insert', 'signup',          'id',         'ins',      null),
    ('public.direct_messages',          'gx_live_dm',       'insert', 'message',         'sender_id',  'ins',      null),
    ('public.community_messages',       'gx_live_comm',     'insert', 'community_post',  'sender_id',  'ins',      null),
    ('cadastral.engineer_messages',     'gx_live_eng',      'insert', 'engineer_chat',   'sender_id',  'ins',      null),
    ('public.saved_properties',         'gx_live_saved',    'insert', 'saved_property',  'user_id',    'ins',      null),
    ('public.land_listings',            'gx_live_listing',  'insert', 'listing',         'user_id',    'ins',      null),
    ('public.professional_verifications','gx_live_verify',  'insert', 'verification',    'user_id',    'ins',      null),
    ('public.service_requests',         'gx_live_service',  'insert', 'service_request', 'user_id',    'ins',      null),
    ('public.qs_boqs',                  'gx_live_boq',      'insert', 'boq_saved',       'user_id',    'ins',      null),
    ('public.class_enrollments',        'gx_live_seat',     'insert', 'class_seat',      'user_id',    'ins',      null),
    ('public.class_payments',           'gx_live_cpay_a',   'insert', 'payment_started', 'user_id',    'ins',      null),
    ('public.class_payments',           'gx_live_cpay_b',   'update', 'payment_ok',      'user_id',    'status',   null),
    ('cadastral.payments',              'gx_live_pay_a',    'insert', 'payment_started', 'user_id',    'ins',      null),
    ('cadastral.payments',              'gx_live_pay_b',    'update', 'payment_ok',      'user_id',    'status',   null),
    ('public.ai_daily_usage',           'gx_live_ai_a',     'insert', 'ai_answer',       'none',       'ins',      null),
    ('public.ai_daily_usage',           'gx_live_ai_b',     'update', 'ai_answer',       'none',       'increase', 'used'),
    ('public.email_daily_usage',        'gx_live_mail_a',   'update', 'email_sent',      'none',       'increase', 'sent'),
    ('public.email_daily_usage',        'gx_live_mail_b',   'update', 'email_failed',    'none',       'increase', 'failed'),
    ('public.system_events',            'gx_live_syslog',   'insert', 'error',           'none',       'syslog',   null)
  ) as t(tbl, trg, ev, kind, actor, mode, arg)
  loop
    if to_regclass(s.tbl) is null then raise notice 'skipped % (table not found)', s.tbl; continue; end if;
    execute format('drop trigger if exists %I on %s', s.trg, s.tbl);
    begin
      execute format('create trigger %I after %s on %s for each row execute function public.gx_live_trigger(%L, %L, %L, %L)',
                     s.trg, s.ev, s.tbl, s.kind, s.actor, s.mode, coalesce(s.arg, ''));
    exception when others then raise notice 'could not add % on %: %', s.trg, s.tbl, sqlerrm; end;
  end loop;
end $$;
