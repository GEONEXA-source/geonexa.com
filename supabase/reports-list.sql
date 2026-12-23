-- GeoNEXA: fixes "Reports couldn't be loaded". The Reports page reads parcels through this function,
-- so the cadastral schema does NOT need to be exposed in Settings → API. Run in SQL Editor. Safe to run again.
-- Fast version: newest rows by primary key, and an estimated total (no full-table count or sort).
create or replace function public.list_report_parcels(result_limit integer default 20)
returns jsonb
language plpgsql stable security definer
set search_path = public, cadastral, extensions
set statement_timeout = '25s'
as $$
declare out jsonb; total bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select greatest(c.reltuples, 0)::bigint into total
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'cadastral' and c.relname = 'parcels';
  select coalesce(jsonb_agg(t.j order by t.gid desc), '[]'::jsonb) into out
  from (select to_jsonb(p) - 'geom' as j, p.gid
        from cadastral.parcels p
        order by p.gid desc
        limit least(greatest(coalesce(result_limit, 20), 1), 100)) t;
  if total is null or total < jsonb_array_length(out) then total := jsonb_array_length(out); end if;
  return jsonb_build_object('count', total, 'rows', out);
end $$;
revoke all on function public.list_report_parcels(integer) from public, anon;
grant execute on function public.list_report_parcels(integer) to authenticated;
