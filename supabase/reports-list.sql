-- GeoNEXA: fixes "Reports couldn't be loaded". The Reports page reads parcels through this function,
-- so the cadastral schema does NOT need to be exposed in Settings → API. Run once in SQL Editor. Safe to run again.
create or replace function public.list_report_parcels(result_limit integer default 20)
returns jsonb
language plpgsql stable security definer
set search_path = public, cadastral, extensions
set statement_timeout = '20s'
as $$
declare out jsonb; total bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select count(*) into total from cadastral.parcels;
  select coalesce(jsonb_agg(t.j order by t.sortkey desc nulls last, t.gid desc), '[]'::jsonb) into out
  from (select to_jsonb(p) - 'geom' as j, to_jsonb(p)->>'data_date' as sortkey, p.gid
        from cadastral.parcels p
        order by to_jsonb(p)->>'data_date' desc nulls last, p.gid desc
        limit least(greatest(coalesce(result_limit, 20), 1), 100)) t;
  return jsonb_build_object('count', total, 'rows', out);
end $$;
revoke all on function public.list_report_parcels(integer) from public, anon;
grant execute on function public.list_report_parcels(integer) to authenticated;
