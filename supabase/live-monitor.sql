-- GeoNEXA AI — live monitor + attack detection. Run once in Supabase SQL Editor. Safe to run again.
-- Needs gx_is_admin() (from chat-moderation.sql / fix-admin-check.sql).

create table if not exists public.activity_log (
  id bigserial primary key, at timestamptz not null default now(),
  kind text not null, user_id uuid, ref text);
create index if not exists activity_log_at on public.activity_log (at desc);
create index if not exists activity_log_kind_at on public.activity_log (kind, at desc);
alter table public.activity_log enable row level security;
drop policy if exists al_admin_read on public.activity_log;
create policy al_admin_read on public.activity_log for select to authenticated using (public.gx_is_admin());
-- no insert/update/delete policies: only gx_report() below can write

-- stream new rows to the admin's screen the moment they happen (only admins can read them, because of the policy above)
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='activity_log') then
    alter publication supabase_realtime add table public.activity_log;
  end if;
exception when others then raise notice 'Realtime publication not changed: %', sqlerrm; end $$;

-- The site reports what is happening. Strict list of kinds; signed-out visitors may only report sign-in related kinds.
create or replace function public.gx_report(p_kind text, p_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); anon_ok text[] := array['login_failed','otp_requested','password_reset','signup','xss_blocked'];
        any_ok text[] := array['login_ok','logout','page_view','ai_request','search','rate_limited','error','map_3d','navigation'];
begin
  if p_kind is null or not (p_kind = any(anon_ok) or (uid is not null and p_kind = any(any_ok))) then return; end if;
  -- flood guards, so nobody can drown the log
  if (select count(*) from public.activity_log where at > now() - interval '10 seconds') > 150 then return; end if;
  if uid is not null and (select count(*) from public.activity_log where user_id = uid and at > now() - interval '1 minute') > 90 then return; end if;
  insert into public.activity_log(kind, user_id, ref) values (p_kind, uid, left(regexp_replace(coalesce(p_ref,''), '[\r\n\t]', ' ', 'g'), 80));
  if random() < 0.01 then delete from public.activity_log where at < now() - interval '14 days'; end if;
end $$;
revoke all on function public.gx_report(text, text) from public;
grant execute on function public.gx_report(text, text) to anon, authenticated;

-- One call gives the admin screen everything it shows. Each part is measured separately: a broken part never breaks the rest.
create or replace function public.admin_live_snapshot()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o jsonb := jsonb_build_object('now', now()); lvl text := 'normal'; th jsonb := '[]'::jsonb; r record; n int;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;

  begin o := o || jsonb_build_object('per_kind_60s', coalesce((select jsonb_object_agg(kind, c) from (select kind, count(*) c from public.activity_log where at > now() - interval '60 seconds' group by 1) x), '{}'::jsonb));
  exception when others then o := o || jsonb_build_object('per_kind_60s', '{}'::jsonb); end;
  begin o := o || jsonb_build_object('per_kind_1h', coalesce((select jsonb_object_agg(kind, c) from (select kind, count(*) c from public.activity_log where at > now() - interval '1 hour' group by 1) x), '{}'::jsonb));
  exception when others then o := o || jsonb_build_object('per_kind_1h', '{}'::jsonb); end;
  begin o := o || jsonb_build_object('epm', (select count(*) from public.activity_log where at > now() - interval '60 seconds'));
  exception when others then null; end;
  begin o := o || jsonb_build_object('minutes', coalesce((select jsonb_agg(c order by m) from (
      select g.m, coalesce(x.c,0) c from generate_series(0,29) g(m)
      left join (select 29 - floor(extract(epoch from (now() - at))/60)::int m, count(*) c from public.activity_log where at > now() - interval '30 minutes' group by 1) x on x.m = g.m) y), '[]'::jsonb));
  exception when others then o := o || jsonb_build_object('minutes', '[]'::jsonb); end;
  begin o := o || jsonb_build_object('online', (select count(*) from public.profiles where last_seen_at > now() - interval '2 minutes'));
  exception when others then null; end;
  begin o := o || jsonb_build_object('signups_1h', (select count(*) from public.profiles where created_at > now() - interval '1 hour'));
  exception when others then null; end;
  begin o := o || jsonb_build_object('recent', coalesce((select jsonb_agg(to_jsonb(e)) from (
      select a.id, a.at, a.kind, a.ref, left(coalesce(p.full_name, 'visitor'), 40) as who from public.activity_log a left join public.profiles p on p.id = a.user_id order by a.id desc limit 40) e), '[]'::jsonb));
  exception when others then o := o || jsonb_build_object('recent', '[]'::jsonb); end;
  begin o := o || jsonb_build_object('errors_24h', (select count(*) from public.system_events where level = 'error' and at > now() - interval '1 day'));
  exception when others then null; end;
  begin o := o || jsonb_build_object('ai_used', (select coalesce(max(used),0) from public.ai_daily_usage where day = (now() at time zone 'America/Los_Angeles')::date), 'ai_cap', public.gx_limit('ai_daily', 1400));
  exception when others then null; end;

  -- ===== attack detection =====
  begin
    for r in select ref, count(*) c from public.activity_log where kind = 'login_failed' and at > now() - interval '10 minutes' and coalesce(ref,'') <> '' group by ref having count(*) >= 5 loop
      th := th || jsonb_build_object('sev','high','title','Password guessing on one account','detail', r.c || ' failed sign-ins in 10 minutes for the same account (' || r.ref || ').','advice','Ask the owner to reset the password. Keep two-step verification on.'); lvl := 'critical';
    end loop;
    select count(*) into n from public.activity_log where kind = 'login_failed' and at > now() - interval '5 minutes';
    if n >= 15 then th := th || jsonb_build_object('sev','high','title','Many failed sign-ins','detail', n || ' failed sign-ins in 5 minutes, possibly a bot trying many accounts.','advice','Turn on CAPTCHA in Supabase Auth settings and check the auth rate limits.'); lvl := 'critical';
    elsif n >= 6 then th := th || jsonb_build_object('sev','medium','title','Failed sign-ins rising','detail', n || ' failed sign-ins in 5 minutes.','advice','Watch this. Real people mistype passwords too.'); if lvl = 'normal' then lvl := 'elevated'; end if; end if;
    select count(*) into n from public.activity_log where kind = 'signup' and at > now() - interval '10 minutes';
    if n >= 10 then th := th || jsonb_build_object('sev','high','title','Sign-up spike','detail', n || ' new sign-ups in 10 minutes. Fake accounts are likely.','advice','Turn on email confirmation and CAPTCHA for sign-up.'); lvl := 'critical';
    elsif n >= 5 then th := th || jsonb_build_object('sev','medium','title','Sign-ups faster than usual','detail', n || ' sign-ups in 10 minutes.','advice','Check whether this matches a campaign or post.'); if lvl = 'normal' then lvl := 'elevated'; end if; end if;
    select count(*) into n from public.activity_log where kind in ('otp_requested','password_reset') and at > now() - interval '10 minutes';
    if n >= 15 then th := th || jsonb_build_object('sev','high','title','Email code spam','detail', n || ' code or reset emails requested in 10 minutes. Someone may be email-bombing people or burning your email limit.','advice','Lower the email rate limit in Supabase Auth and watch the daily email meter.'); lvl := 'critical';
    elsif n >= 6 then th := th || jsonb_build_object('sev','medium','title','Many code requests','detail', n || ' code or reset emails in 10 minutes.','advice','Watch the daily email meter.'); if lvl = 'normal' then lvl := 'elevated'; end if; end if;
    select count(*) into n from public.activity_log where kind = 'xss_blocked' and at > now() - interval '30 minutes';
    if n >= 1 then th := th || jsonb_build_object('sev', case when n >= 5 then 'high' else 'medium' end,'title','Script injection attempt','detail', n || ' form entries looked like attack code in 30 minutes. They were not run.','advice','No action needed now. If it repeats, find the account in the feed.'); if n >= 5 then lvl := 'critical'; elsif lvl = 'normal' then lvl := 'elevated'; end if; end if;
    for r in select user_id, count(*) c from public.activity_log where at > now() - interval '1 minute' and user_id is not null group by user_id having count(*) >= 60 loop
      th := th || jsonb_build_object('sev','medium','title','One account is very busy','detail','A single account made ' || r.c || ' actions in a minute. That is faster than a person.','advice','Check the feed. It may be a script or a stuck page.'); if lvl = 'normal' then lvl := 'elevated'; end if;
    end loop;
    select count(*) into n from public.activity_log where kind = 'rate_limited' and at > now() - interval '5 minutes';
    if n >= 10 then th := th || jsonb_build_object('sev','medium','title','People hitting the rate limits','detail', n || ' blocked requests in 5 minutes.','advice','Fine if it is one heavy user. If many, review the limits.'); if lvl = 'normal' then lvl := 'elevated'; end if; end if;
    select count(*) into n from public.system_events where level = 'error' and at > now() - interval '10 minutes';
    if n >= 5 then th := th || jsonb_build_object('sev','medium','title','Errors piling up','detail', n || ' errors logged in 10 minutes (emails or AI).','advice','Open Site statistics, Problems list.'); if lvl = 'normal' then lvl := 'elevated'; end if; end if;
  exception when others then th := th || jsonb_build_object('sev','low','title','Threat checks could not run','detail', sqlerrm, 'advice','Run supabase/live-monitor.sql again.'); end;
  return o || jsonb_build_object('level', lvl, 'threats', th);
end $$;
revoke all on function public.admin_live_snapshot() from public, anon;
grant execute on function public.admin_live_snapshot() to authenticated;
