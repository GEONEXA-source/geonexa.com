-- GeoNEXA — Admin overview: today's numbers on the Admin Panel (new users, money received, things waiting, health, last backup).
-- Run once in the Supabase SQL Editor (safe to run again). Parts whose tables or functions do not exist yet are simply left out.
create or replace function public.admin_overview() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb := '{}'::jsonb; v jsonb; n bigint; m numeric; d0 timestamptz := date_trunc('day', now() at time zone 'Africa/Kigali') at time zone 'Africa/Kigali';
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  begin
    select jsonb_build_object('total', count(*), 'today', count(*) filter (where (to_jsonb(p)->>'created_at')::timestamptz >= d0), 'week', count(*) filter (where (to_jsonb(p)->>'created_at')::timestamptz >= now() - interval '7 days')) into v from public.profiles p;
    res := res || jsonb_build_object('users', v);
  exception when others then null; end;
  begin
    if to_regprocedure('public.gx_payments_cte()') is not null then
      execute public.gx_payments_cte() || $q$ select jsonb_build_object(
          'today', coalesce(sum(amount) filter (where coalesce(confirmed_at, created_at) >= $1), 0),
          'week',  coalesce(sum(amount) filter (where coalesce(confirmed_at, created_at) >= now() - interval '7 days'), 0),
          'month', coalesce(sum(amount) filter (where coalesce(confirmed_at, created_at) >= now() - interval '30 days'), 0),
          'count_today', count(*) filter (where coalesce(confirmed_at, created_at) >= $1)) from t where status = 'successful' $q$ into v using d0;
      res := res || jsonb_build_object('money', v);
    end if;
  exception when others then null; end;
  begin
    v := public.admin_approvals_counts();
    res := res || jsonb_build_object('approvals', v);
  exception when others then null; end;
  begin res := res || jsonb_build_object('reports_open', public.admin_reports_open_count()); exception when others then null; end;
  begin
    v := public.admin_health_db();
    res := res || jsonb_build_object('health', jsonb_build_object('problems',
        coalesce((v->'payments'->>'stuck')::int, 0) + case when coalesce((v->'payments'->>'failed_24h')::int, 0) >= 3 then 1 else 0 end
        + coalesce((v->'email'->>'unsent')::int, 0) + coalesce((v->'classes'->>'stale_live')::int, 0),
        'stuck', coalesce((v->'payments'->>'stuck')::int, 0), 'failed_24h', coalesce((v->'payments'->>'failed_24h')::int, 0), 'live_now', coalesce((v->'classes'->>'live_now')::int, 0)));
  exception when others then null; end;
  begin
    select jsonb_build_object('at', max(started_at), 'status', (array_agg(status order by started_at desc))[1]) into v from public.backup_runs where status in ('ok', 'partial');
    res := res || jsonb_build_object('backup', v);
  exception when others then null; end;
  return res;
end $$;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;
