-- GeoNEXA: parcels inside the map view (for the "Parcels" map layer).
-- Run once in Supabase SQL Editor.
create or replace function public.get_parcels_in_bounds(
  p_west double precision, p_south double precision,
  p_east double precision, p_north double precision,
  p_limit int default 500)
returns jsonb
language plpgsql stable security definer
set search_path = public, cadastral, extensions
as $$
declare srid int; env geometry; res jsonb;
begin
  select Find_SRID('cadastral','parcels','geom') into srid;
  env := ST_MakeEnvelope(p_west, p_south, p_east, p_north, 4326);
  if coalesce(srid,0) not in (0,4326) then env := ST_Transform(env, srid); end if;
  select jsonb_build_object('type','FeatureCollection','features',
    coalesce(jsonb_agg(jsonb_build_object('type','Feature',
      'properties', jsonb_build_object('gid',gid,'upi',upi,'land_use',land_use,'area_sqm',area_sqm),
      'geometry', ST_AsGeoJSON(ST_Transform(ST_SetSRID(geom, case when srid=0 then 4326 else srid end),4326),6)::jsonb)),'[]'::jsonb))
  into res
  from (select gid,upi,land_use,area_sqm,geom from cadastral.parcels
        where geom && env order by gid limit least(greatest(p_limit,1),800)) t;
  return res;
end $$;
grant execute on function public.get_parcels_in_bounds(double precision,double precision,double precision,double precision,int) to authenticated;
