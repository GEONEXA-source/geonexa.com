-- GeoNEXA: the parcel list on Property Analysis. Run once in the Supabase SQL Editor. Safe to run again.
drop function if exists public.list_parcels_with_centroid(text, integer);
create or replace function public.list_parcels_with_centroid(search_district text default null, result_limit integer default 30)
returns table (gid bigint, upi text, district text, sector text, cell text, land_use text, area_sqm numeric,
               centroid_lat double precision, centroid_lng double precision)
language plpgsql stable security definer
set search_path = public, cadastral, extensions
set statement_timeout = '20s'
as $$
declare srid int; d text := nullif(btrim(search_district), '');
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select Find_SRID('cadastral', 'parcels', 'geom') into srid;
  return query
  select t.gid::bigint, t.upi, t.district, t.sector, t.cell, t.land_use, t.area_sqm,
         ST_Y(c.pt)::double precision, ST_X(c.pt)::double precision
  from (select p.gid, p.upi, p.district, p.sector, p.cell, p.land_use, p.area_sqm, p.geom
        from cadastral.parcels p
        where d is null or p.district ilike d || '%' or p.sector ilike d || '%' or p.upi ilike d || '%'
        order by p.gid
        limit least(greatest(coalesce(result_limit, 30), 1), 100)) t
  cross join lateral (select ST_Transform(ST_Centroid(ST_SetSRID(t.geom, case when coalesce(srid, 0) = 0 then 4326 else srid end)), 4326) as pt) c;
end $$;
revoke all on function public.list_parcels_with_centroid(text, integer) from public, anon;
grant execute on function public.list_parcels_with_centroid(text, integer) to authenticated;
