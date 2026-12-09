-- GeoNEXA AI — security hardening. Run once in Supabase SQL Editor. Safe to run again.

-- 1) Anti-flood: limit how fast one person can post. Applied only where the table and column exist.
create or replace function public.gx_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare col text := tg_argv[0]; maxn int := tg_argv[1]::int; secs int := tg_argv[2]::int; uid uuid; n int;
begin
  execute format('select ($1).%I', col) into uid using new;
  if uid is null then return new; end if;
  execute format('select count(*) from %I.%I where %I = $1 and created_at > now() - make_interval(secs => $2)', tg_table_schema, tg_table_name, col)
    into n using uid, secs;
  if n >= maxn then raise exception 'Slow down: too many messages in a short time. Please wait a moment.' using errcode = 'P0001'; end if;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values
    ('public','community_messages','sender_id',20,60),
    ('public','direct_messages','sender_id',30,60),
    ('cadastral','engineer_messages','sender_id',20,60),
    ('cadastral','engineer_messages','user_id',20,60),
    ('public','saved_properties','user_id',60,3600),
    ('public','professional_verifications','user_id',5,86400)
  ) v(sch,tbl,col,maxn,secs) loop
    if exists (select 1 from information_schema.columns where table_schema=r.sch and table_name=r.tbl and column_name=r.col)
       and exists (select 1 from information_schema.columns where table_schema=r.sch and table_name=r.tbl and column_name='created_at') then
      execute format('drop trigger if exists gx_rl_%s on %I.%I', r.col, r.sch, r.tbl);
      execute format('create trigger gx_rl_%s before insert on %I.%I for each row execute function public.gx_rate_limit(%L,%L,%L)', r.col, r.sch, r.tbl, r.col, r.maxn, r.secs);
    end if;
  end loop;
end $$;

-- 2) Per-person daily limit for paid/expensive Edge Functions (boq-ai etc.). Only the server can call it.
create table if not exists public.gx_fn_usage (user_id uuid not null, fn text not null, day date not null default (now() at time zone 'utc')::date, n int not null default 0, primary key (user_id, fn, day));
alter table public.gx_fn_usage enable row level security;   -- no policies: server only
create or replace function public.gx_fn_hit(p_user uuid, p_fn text, p_limit int)
returns boolean language plpgsql security definer set search_path = public as $$
declare c int;
begin
  insert into public.gx_fn_usage(user_id, fn, day, n) values (p_user, p_fn, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, fn, day) do update set n = public.gx_fn_usage.n + 1 returning n into c;
  return c <= p_limit;
end $$;
revoke all on function public.gx_fn_hit(uuid,text,int) from public, anon, authenticated;
grant execute on function public.gx_fn_hit(uuid,text,int) to service_role;

-- 3) AUDIT HELPERS — run these SELECTs and read the results (they change nothing).
-- a) Tables without row-level security (should return no rows):
--   select schemaname, tablename from pg_tables where schemaname in ('public','cadastral') and not rowsecurity;
-- b) Functions that anonymous (not signed-in) visitors can run:
--   select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
--   where n.nspname in ('public','cadastral') and has_function_privilege('anon', p.oid, 'execute') and p.prokind='f';
-- c) Policies that allow everything:
--   select schemaname, tablename, policyname, cmd from pg_policies where qual = 'true' or with_check = 'true';
-- d) Admin functions that forget the admin check:
--   select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
--   where n.nspname='public' and p.proname like 'admin\_%' and p.prosrc not ilike '%gx_is_admin%' and p.prosrc not ilike '%is_admin%';
