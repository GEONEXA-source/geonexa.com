-- GeoNEXA: parcels near a point (used by the location panel "Nearby parcels" and the AI engine).
-- Run once in the Supabase SQL Editor. Safe to run again.
drop function if exists public.get_nearby_parcels(double precision, double precision, double precision);
create or replace function public.get_nearby_parcels(search_lat double precision, search_lng double precision, radius_m double precision default 500)
returns jsonb
language plpgsql stable security definer
set search_path = public, cadastral, extensions
set statement_timeout = '10s'
as $$
declare srid int; env geometry; pt geometry; r double precision; res jsonb; d double precision;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  r := least(greatest(coalesce(radius_m, 500), 10), 3000);
  d := r / 111320.0;
  select Find_SRID('cadastral','parcels','geom') into srid;
  env := ST_MakeEnvelope(search_lng - d, search_lat - d, search_lng + d, search_lat + d, 4326);
  pt  := ST_SetSRID(ST_MakePoint(search_lng, search_lat), 4326);
  if coalesce(srid,0) not in (0,4326) then env := ST_Transform(env, srid); pt := ST_Transform(pt, srid); end if;
  select coalesce(jsonb_agg(jsonb_build_object('gid', gid, 'upi', upi, 'land_use', land_use, 'area_sqm', area_sqm, 'distance_m', round(dist::numeric, 1)) order by dist), '[]'::jsonb)
  into res
  from (select gid, upi, land_use, area_sqm,
               case when coalesce(srid,0) in (0,4326) then ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(search_lng, search_lat),4326)::geography)
                    else ST_Distance(geom, pt) end as dist
        from cadastral.parcels where geom && env
        order by ST_Distance(geom, pt) limit 20) t;
  return res;
end $$;
revoke all on function public.get_nearby_parcels(double precision, double precision, double precision) from public, anon;
grant execute on function public.get_nearby_parcels(double precision, double precision, double precision) to authenticated;
