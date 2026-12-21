-- GeoNEXA — DATA ISOLATION AUDIT (read-only: changes nothing).
-- Shows where one user could read or change another user's data. Run in SQL Editor and send me the result rows.
-- severity: HIGH = fix now, CHECK = may be intended (public lists), INFO = good to know.
with
t as (select c.oid, c.relname, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'),
owner_cols as (select table_name, string_agg(column_name, ',') cols from information_schema.columns
  where table_schema='public' and column_name in ('user_id','owner_id','seller_id','buyer_id','sender_id','created_by','profile_id','author_id','teacher_id','engineer_id') group by table_name),
pol as (select * from pg_policies where schemaname='public'),
grants as (select table_name, string_agg(distinct privilege_type, ',') g from information_schema.role_table_grants where table_schema='public' and grantee='anon' group by table_name)
select * from (
  -- 1 tables with row security OFF and open to the API roles
  select 'HIGH' as severity, 'RLS is OFF' as issue, t.relname as object,
         'Any signed-in or anonymous caller can read/write every row. Run: alter table public.'||t.relname||' enable row level security; then add owner policies.' as detail
  from t where not t.rls and has_table_privilege('anon', t.oid, 'select') or (not t.rls and has_table_privilege('authenticated', t.oid, 'select'))
  union all
  -- 2 policies that allow everything
  select case when p.cmd in ('INSERT','UPDATE','DELETE','ALL') then 'HIGH' else 'CHECK' end, 'Policy open to everyone ('||p.cmd||')', p.tablename||' / '||p.policyname,
         'roles='||p.roles::text||'  using='||coalesce(p.qual,'none')||'  check='||coalesce(p.with_check,'none')
  from pol p where (coalesce(p.qual,'true') in ('true','(true)') and p.cmd in ('SELECT','ALL','UPDATE','DELETE'))
                or (coalesce(p.with_check,'') in ('true','(true)') and p.cmd in ('INSERT','UPDATE','ALL'))
  union all
  -- 3 tables that hold per-user rows but no policy mentions auth.uid()
  select 'HIGH', 'Per-user table with no owner rule', o.table_name,
         'columns: '||o.cols||'. No policy uses auth.uid(), so users may see each other''s rows.'
  from owner_cols o join t on t.relname=o.table_name
  where t.rls and exists (select 1 from pol p where p.tablename=o.table_name)
        and not exists (select 1 from pol p where p.tablename=o.table_name and (coalesce(p.qual,'')||coalesce(p.with_check,'')) ilike '%auth.uid()%' )
        and not exists (select 1 from pol p where p.tablename=o.table_name and (coalesce(p.qual,'')||coalesce(p.with_check,'')) ilike '%gx_%')
  union all
  -- 4 anonymous (signed-out) write access
  select 'HIGH', 'Signed-out users can write', g.table_name, 'anon privileges: '||g.g
  from grants g where g.g ~ '(INSERT|UPDATE|DELETE)'
  union all
  -- 5 SECURITY DEFINER functions callable by anonymous that are not read-only helpers
  select 'CHECK', 'Function runs as owner and anon can call it', p.proname||'('||pg_get_function_identity_arguments(p.oid)||')', 'It never checks who is calling. Add a check, or: revoke execute on function ... from anon.'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute') and p.prorettype <> 'trigger'::regtype
        and p.prosrc !~* '(auth\.uid\(\)|gx_is_|gx_can|gx_owner)' and p.proname not in ('get_site_status')
  union all
  -- 6 SECURITY DEFINER without a fixed search_path
  select 'CHECK', 'SECURITY DEFINER without search_path', p.proname, 'Add: set search_path = public (prevents look-alike table tricks).'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%')
  union all
  -- 7 public storage buckets
  select 'CHECK', 'Public storage bucket', b.id, 'Anyone with the link can open files. OK for avatars/logos, not for IDs, reports or documents.'
  from storage.buckets b where b.public
) r
order by case severity when 'HIGH' then 1 when 'CHECK' then 2 else 3 end, issue, object;
