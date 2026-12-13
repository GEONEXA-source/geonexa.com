-- GeoNEXA — System health: the database-side checks for the admin "System health" page.
-- Run once in the Supabase SQL Editor (safe to run again). Needs gx_is_admin(). Tables that do not exist yet are skipped.
-- The live checks of Flutterwave, LiveKit, Gmail and Storage are done by the admin-health Edge Function (see supabase/functions/admin-health).

create or replace function public.admin_health_db() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  res jsonb := jsonb_build_object('ok', true, 'at', now(), 'db_mb', round(pg_database_size(current_database()) / 1048576.0, 1));
  stuck int := 0; failed24 int := 0; total24 int := 0; lastpaid timestamptz; n int; t timestamptz; f int; tt int;
  unsent int := 0; livenow int := 0; stale int := 0; objs jsonb := '[]'::jsonb; errs jsonb := '{}'::jsonb;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;

  -- payments (classes, project fee, subscriptions): waiting too long, failing, and when money last arrived
  if to_regclass('public.class_payments') is not null then
    select count(*) filter (where status = 'pending' and created_at < now() - interval '15 minutes'),
           count(*) filter (where status = 'failed' and created_at > now() - interval '24 hours'),
           count(*) filter (where created_at > now() - interval '24 hours'),
           max(confirmed_at) filter (where status = 'successful')
      into n, f, tt, t from public.class_payments;
    stuck := stuck + n; failed24 := failed24 + f; total24 := total24 + tt; if t is not null and (lastpaid is null or t > lastpaid) then lastpaid := t; end if;
  end if;
  if to_regclass('public.project_payments') is not null then
    select count(*) filter (where status = 'pending' and created_at < now() - interval '15 minutes'),
           count(*) filter (where status = 'failed' and created_at > now() - interval '24 hours'),
           count(*) filter (where created_at > now() - interval '24 hours'),
           max(confirmed_at) filter (where status = 'successful')
      into n, f, tt, t from public.project_payments;
    stuck := stuck + n; failed24 := failed24 + f; total24 := total24 + tt; if t is not null and (lastpaid is null or t > lastpaid) then lastpaid := t; end if;
  end if;
  if to_regclass('cadastral.payments') is not null then
    execute $q$select count(*) filter (where lower(coalesce(x.j->>'status','')) in ('pending','initiated','processing','') and (x.j->>'created_at')::timestamptz < now() - interval '15 minutes'),
                      count(*) filter (where lower(coalesce(x.j->>'status','')) in ('failed','cancelled','canceled','error','declined') and (x.j->>'created_at')::timestamptz > now() - interval '24 hours'),
                      count(*) filter (where (x.j->>'created_at')::timestamptz > now() - interval '24 hours'),
                      max((x.j->>'created_at')::timestamptz) filter (where lower(coalesce(x.j->>'status','')) in ('successful','success','paid','completed','succeeded','active'))
               from cadastral.payments p cross join lateral (select to_jsonb(p) j) x$q$ into n, f, tt, t;
    stuck := stuck + coalesce(n, 0); failed24 := failed24 + coalesce(f, 0); total24 := total24 + coalesce(tt, 0); if t is not null and (lastpaid is null or t > lastpaid) then lastpaid := t; end if;
  end if;
  res := res || jsonb_build_object('payments', jsonb_build_object('stuck', stuck, 'failed_24h', failed24, 'total_24h', total24, 'last_paid_at', lastpaid));

  -- email: project decisions whose email was never sent
  if to_regclass('public.project_submissions') is not null then
    select count(*) into unsent from public.project_submissions where status in ('approved', 'rejected') and email_sent_at is null and decided_at < now() - interval '10 minutes';
  end if;
  res := res || jsonb_build_object('email', jsonb_build_object('unsent', unsent));

  -- video classes: live now, and classes still marked live long after they should have ended
  if to_regclass('public.training_classes') is not null then
    select count(*) filter (where status = 'live'),
           count(*) filter (where status = 'live' and starts_at + (duration_min || ' minutes')::interval + interval '2 hours' < now())
      into livenow, stale from public.training_classes;
  end if;
  res := res || jsonb_build_object('classes', jsonb_build_object('live_now', livenow, 'stale_live', stale));

  -- storage: files per bucket
  if to_regclass('storage.objects') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('bucket', b.bucket_id, 'files', b.files, 'mb', b.mb)), '[]'::jsonb)
      into objs from (select bucket_id, count(*) files, round(coalesce(sum((metadata->>'size')::numeric), 0) / 1048576.0, 1) mb
                      from storage.objects group by bucket_id) b;
  end if;
  res := res || jsonb_build_object('storage', jsonb_build_object('buckets', objs));

  -- app problems reported by the site itself (Admin -> Site Statistics shows the same log)
  if to_regclass('public.system_events') is not null then
    select coalesce(jsonb_object_agg(k, c), '{}'::jsonb) into errs from (
      select kind k, count(*) c from public.system_events where level = 'error' and at > now() - interval '24 hours' group by kind) e;
    res := res || jsonb_build_object('events', jsonb_build_object('errors_1h', (select count(*) from public.system_events where level = 'error' and at > now() - interval '1 hour'),
                                                                'errors_24h_by_kind', errs));
  end if;
  return res;
end $$;
revoke all on function public.admin_health_db() from public, anon;
grant execute on function public.admin_health_db() to authenticated;
