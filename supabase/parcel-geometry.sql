-- Parcel outline for the map: given a parcel id (gid) or UPI, returns its boundary as GeoJSON in WGS84.
-- Reads cadastral.parcels (gid, upi, district, sector, cell, area_sqm, land_use, geom). Safe to run again.
create or replace function public.get_parcel_geojson(p_gid bigint default null, p_upi text default null)
returns jsonb language plpgsql stable security definer set search_path = public, cadastral, extensions as $$
declare r record; g geometry; s integer;
begin
  select * into r from cadastral.parcels
   where (p_gid is not null and gid = p_gid) or (p_upi is not null and upi = p_upi)
   limit 1;
  if not found then return null; end if;
  g := r.geom; s := ST_SRID(g);
  if s is null or s = 0 then g := ST_SetSRID(g, 4326);
  elsif s <> 4326 then g := ST_Transform(g, 4326); end if;
  return jsonb_build_object(
    'gid', r.gid, 'upi', r.upi, 'district', r.district, 'sector', r.sector, 'cell', r.cell,
    'land_use', r.land_use,
    'area_sqm', coalesce(r.area_sqm, ST_Area(g::geography)),
    'geojson', ST_AsGeoJSON(g)::jsonb,
    'center', ST_AsGeoJSON(ST_PointOnSurface(g))::jsonb);
end $$;
grant execute on function public.get_parcel_geojson(bigint, text) to authenticated;
