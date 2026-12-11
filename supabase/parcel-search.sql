-- GeoNEXA: UPI / place search on the map. Returns each parcel WITH its boundary, so the outline can be drawn at once.
-- Run once in the Supabase SQL Editor. Safe to run again. (Also run parcel-geometry.sql if you have not.)
-- Returns one JSON list, so it cannot fail on column-type differences in the parcels table.
drop function if exists public.search_cadastral_parcels(text, integer);
create or replace function public.search_cadastral_parcels(search_text text, result_limit integer default 6)
returns jsonb
language plpgsql stable security definer
set search_path = public, cadastral, extensions
set statement_timeout = '15s'
as $$
declare q text := btrim(coalesce(search_text, '')); out jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if char_length(q) < 2 then return '[]'::jsonb; end if;
  q := replace(replace(q, '%', ''), '_', '');
  select coalesce(jsonb_agg(jsonb_build_object(
           'gid', j->'gid', 'upi', j->>'upi', 'district', j->>'district', 'sector', j->>'sector', 'cell', j->>'cell',
           'land_use', j->>'land_use', 'area_sqm', nullif(j->>'area_sqm', '')::numeric, 'source', j->>'source', 'data_date', j->>'data_date',
           'centroid_lat', ST_Y(c.pt)::double precision, 'centroid_lng', ST_X(c.pt)::double precision,
           'boundary', ST_AsGeoJSON(c.g, 6)::jsonb) order by t.rk), '[]'::jsonb)
  into out
  from (select to_jsonb(p) - 'geom' as j, p.geom,
               row_number() over (order by (lower(p.upi::text) = lower(q)) desc, (p.upi::text ilike q || '%') desc, p.gid) as rk
        from cadastral.parcels p
        where p.upi::text ilike '%' || q || '%' or p.cell::text ilike q || '%' or p.sector::text ilike q || '%' or p.district::text ilike q || '%'
        order by rk
        limit least(greatest(coalesce(result_limit, 6), 1), 20)) t
  cross join lateral (select ST_Transform(ST_SetSRID(t.geom, case when coalesce(ST_SRID(t.geom), 0) = 0 then 4326 else ST_SRID(t.geom) end), 4326) as g) c0
  cross join lateral (select c0.g as g, ST_PointOnSurface(c0.g) as pt) c;
  return out;
end $$;
revoke all on function public.search_cadastral_parcels(text, integer) from public, anon;
grant execute on function public.search_cadastral_parcels(text, integer) to authenticated;
