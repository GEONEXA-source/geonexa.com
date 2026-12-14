-- GeoNEXA — weekly backups you control. Run once in the Supabase SQL Editor (safe to run again). Needs audit-log.sql first (it works without, only the log entries are skipped).
-- Every Sunday 02:00 (UTC) a copy of your tables is saved inside the database in a private schema named bk_YYYYMMDD_HHMMSS. The newest 4 copies are kept.
-- It protects you from a bad SQL run, a wrong update or a deleted table. It does NOT protect you if the whole Supabase project is lost: keep Supabase's own backups on (Database → Backups) and download a dump now and then (see the Backups page).
-- Restoring never overwrites anything: it makes a copy named <table>_restored next to the original, and you decide what to do with it.

create table if not exists public.backup_runs (
  id bigserial primary key,
  schema_name text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  tables int default 0, rows bigint default 0, bytes bigint default 0,
  skipped text[] default '{}',
  status text not null default 'running',     -- running | ok | partial | failed
  error text, by_user uuid
);
alter table public.backup_runs enable row level security;   -- no policies: only the functions below read it
revoke all on public.backup_runs from anon, authenticated;

-- the copy. Tables bigger than 150 MB and the backup log itself are skipped (listed in "skipped").
create or replace function public.gx_backup_run(p_by uuid default null)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  rid bigint; sch text := 'bk_' || to_char(now() at time zone 'utc', 'YYYYMMDD_HH24MISS');
  t record; n bigint; nt int := 0; nr bigint := 0; skip_l text[] := '{}'; errs text[] := '{}'; old record;
begin
  if exists (select 1 from public.backup_runs where status = 'running' and started_at > now() - interval '30 minutes') then
    raise exception 'A backup is already running';
  end if;
  insert into public.backup_runs(schema_name, by_user) values (sch, p_by) returning id into rid;
  execute format('create schema %I', sch);
  for t in
    select c.oid, n.nspname as sch, c.relname as tbl, pg_total_relation_size(c.oid) as sz
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and not c.relispartition and n.nspname in ('public', 'cadastral') and c.relname <> 'backup_runs'
     order by 1, 2
  loop
    if t.sz > 150 * 1024 * 1024 then skip_l := skip_l || (t.sch || '.' || t.tbl); continue; end if;
    begin
      execute format('create table %I.%I as table %I.%I', sch, t.sch || '__' || t.tbl, t.sch, t.tbl);
      get diagnostics n = row_count; nt := nt + 1; nr := nr + n;
    exception when others then errs := errs || (t.sch || '.' || t.tbl || ': ' || sqlerrm);
    end;
  end loop;
  update public.backup_runs set finished_at = now(), tables = nt, rows = nr, skipped = skip_l,
         bytes = coalesce((select sum(pg_total_relation_size(c.oid)) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = sch and c.relkind = 'r'), 0),
         status = case when cardinality(errs) > 0 then 'partial' else 'ok' end, error = nullif(array_to_string(errs, E'\n'), '')
   where id = rid;
  -- keep the newest 4 finished copies
  for old in select id, schema_name from public.backup_runs where status in ('ok', 'partial') and schema_name ~ '^bk_[0-9]{8}_[0-9]{4,6}$' order by started_at desc offset 4 loop
    execute format('drop schema if exists %I cascade', old.schema_name);
    delete from public.backup_runs where id = old.id;
  end loop;
  return rid;
exception when others then
  if rid is not null then update public.backup_runs set finished_at = now(), status = 'failed', error = sqlerrm where id = rid; end if;
  raise;
end $$;
revoke all on function public.gx_backup_run(uuid) from public, anon, authenticated;

create or replace function public.admin_backup_run_now() returns bigint language plpgsql security definer set search_path = public as $$
declare rid bigint;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  rid := public.gx_backup_run(auth.uid());
  begin perform public.gx_audit('backup_run', 'backup', rid::text, 'Backup copy made', '{}'::jsonb); exception when undefined_function then null; end;
  return rid;
end $$;

create or replace function public.admin_backup_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'schedule', (select coalesce(jsonb_agg(jsonb_build_object('name', jobname, 'cron', schedule)), '[]'::jsonb) from (select jobname, schedule from cron.job where jobname = 'weekly-backup') j),
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'schema', r.schema_name, 'started_at', r.started_at, 'finished_at', r.finished_at, 'tables', r.tables, 'rows', r.rows,
              'bytes', r.bytes, 'status', r.status, 'error', r.error, 'skipped', r.skipped,
              'items', coalesce((select jsonb_agg(replace(c.relname, '__', '.') order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = r.schema_name and c.relkind = 'r'), '[]'::jsonb))
              order by r.started_at desc) from public.backup_runs r), '[]'::jsonb));
exception when undefined_table then
  return jsonb_build_object('schedule', '[]'::jsonb, 'runs', coalesce((select jsonb_agg(to_jsonb(r) order by r.started_at desc) from public.backup_runs r), '[]'::jsonb));
end $$;

-- restore = make a copy next to the original, never overwrite
create or replace function public.admin_backup_restore_copy(p_schema text, p_item text) returns text language plpgsql security definer set search_path = public as $$
declare src_s text; src_t text; tgt text; n bigint;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  if p_schema !~ '^bk_[0-9]{8}_[0-9]{4,6}$' or not exists (select 1 from public.backup_runs where schema_name = p_schema) then raise exception 'Unknown backup'; end if;
  src_s := split_part(p_item, '.', 1); src_t := split_part(p_item, '.', 2);
  if src_s not in ('public', 'cadastral') or src_t = '' or not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = p_schema and c.relname = src_s || '__' || src_t) then raise exception 'That table is not in this backup'; end if;
  tgt := left(src_t, 50) || '_restored';
  execute format('drop table if exists %I.%I', src_s, tgt);
  execute format('create table %I.%I as table %I.%I', src_s, tgt, p_schema, src_s || '__' || src_t);
  get diagnostics n = row_count;
  begin perform public.gx_audit('backup_restore_copy', 'backup', p_schema, p_item, jsonb_build_object('copy', src_s || '.' || tgt, 'rows', n)); exception when undefined_function then null; end;
  return src_s || '.' || tgt || ' (' || n || ' rows)';
end $$;

revoke all on function public.admin_backup_run_now(), public.admin_backup_list(), public.admin_backup_restore_copy(text, text) from public, anon;
grant execute on function public.admin_backup_run_now(), public.admin_backup_list(), public.admin_backup_restore_copy(text, text) to authenticated;

-- weekly schedule (needs the pg_cron extension, which the other schedules already use)
do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule('weekly-backup') where exists (select 1 from cron.job where jobname = 'weekly-backup');
  perform cron.schedule('weekly-backup', '0 2 * * 0', 'select public.gx_backup_run()');
exception when others then raise notice 'Could not schedule the weekly backup (%). You can still press "Back up now" on the Backups page.', sqlerrm;
end $$;
