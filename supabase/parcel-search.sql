-- GeoNEXA: UPI / place search on the map. Returns each parcel WITH its boundary, so the outline can be drawn at once.
-- Run once in the Supabase SQL Editor. Safe to run again. (Also run parcel-geometry.sql if you have not.)
drop function if exists public.search_cadastral_parcels(text, integer);
create or replace function public.search_cadastral_parcels(search_text text, result_limit integer default 6)
returns table (gid bigint, upi text, district text, sector text, cell text, land_use text, area_sqm numeric,
               source text, data_date date, centroid_lat double precision, centroid_lng double precision, boundary jsonb)
language plpgsql stable security definer
set search_path = public, cadastral, extensions
set statement_timeout = '15s'
as $$
declare srid int; q text := btrim(coalesce(search_text, ''));
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if char_length(q) < 2 then return; end if;
  q := replace(replace(q, '%', ''), '_', '');
  select Find_SRID('cadastral', 'parcels', 'geom') into srid;
  return query
  select t.gid::bigint, t.upi, t.district, t.sector, t.cell, t.land_use, t.area_sqm, t.source, t.data_date,
         ST_Y(c.pt)::double precision, ST_X(c.pt)::double precision,
         ST_AsGeoJSON(c.g, 6)::jsonb
  from (select p.gid, p.upi, p.district, p.sector, p.cell, p.land_use, p.area_sqm, p.source, p.data_date, p.geom
        from cadastral.parcels p
        where p.upi ilike '%' || q || '%' or p.cell ilike q || '%' or p.sector ilike q || '%' or p.district ilike q || '%'
        order by (lower(p.upi) = lower(q)) desc, (p.upi ilike q || '%') desc, p.gid
        limit least(greatest(coalesce(result_limit, 6), 1), 20)) t
  cross join lateral (select ST_Transform(ST_SetSRID(t.geom, case when coalesce(srid, 0) = 0 then 4326 else srid end), 4326) as g) c0
  cross join lateral (select c0.g as g, ST_PointOnSurface(c0.g) as pt) c;
end $$;
revoke all on function public.search_cadastral_parcels(text, integer) from public, anon;
grant execute on function public.search_cadastral_parcels(text, integer) to authenticated;
