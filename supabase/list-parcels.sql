-- GeoNEXA: the parcel list on Property Analysis. Run once in the Supabase SQL Editor. Safe to run again.
-- Returns one JSON list, so it cannot fail on column-type differences in the parcels table.
drop function if exists public.list_parcels_with_centroid(text, integer);
create or replace function public.list_parcels_with_centroid(search_district text default null, result_limit integer default 30)
returns jsonb
language plpgsql stable security definer
set search_path = public, cadastral, extensions
set statement_timeout = '20s'
as $$
declare d text := nullif(btrim(search_district), ''); out jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'gid', j->'gid', 'upi', j->>'upi', 'district', j->>'district', 'sector', j->>'sector', 'cell', j->>'cell',
           'land_use', j->>'land_use', 'area_sqm', nullif(j->>'area_sqm', '')::numeric,
           'centroid_lat', ST_Y(c.pt)::double precision, 'centroid_lng', ST_X(c.pt)::double precision) order by t.gid), '[]'::jsonb)
  into out
  from (select p.gid, to_jsonb(p) - 'geom' as j, p.geom
        from cadastral.parcels p
        where d is null or p.district::text ilike d || '%' or p.sector::text ilike d || '%' or p.upi::text ilike d || '%'
        order by p.gid
        limit least(greatest(coalesce(result_limit, 30), 1), 100)) t
  cross join lateral (select ST_Transform(ST_Centroid(ST_SetSRID(t.geom, case when coalesce(ST_SRID(t.geom), 0) = 0 then 4326 else ST_SRID(t.geom) end)), 4326) as pt) c;
  return out;
end $$;
revoke all on function public.list_parcels_with_centroid(text, integer) from public, anon;
grant execute on function public.list_parcels_with_centroid(text, integer) to authenticated;
