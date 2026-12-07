-- GeoNEXA: make cadastral.parcels ready for a big import (e.g. all of Ruhango). Safe to run again.
create extension if not exists postgis;
create extension if not exists pg_trgm;
create schema if not exists cadastral;

create table if not exists cadastral.parcels (
  gid        bigserial primary key,
  upi        text,
  district   text,
  sector     text,
  cell       text,
  village    text,
  area_sqm   numeric,
  land_use   text,
  source     text,
  data_date  date,
  geom       geometry(MultiPolygon, 4326)
);
alter table cadastral.parcels add column if not exists village text;

-- speed: boundary lookups, "nearby parcels", and UPI search
create index if not exists parcels_geom_gix   on cadastral.parcels using gist (geom);
create index if not exists parcels_upi_idx    on cadastral.parcels (upi);
create index if not exists parcels_upi_trgm   on cadastral.parcels using gin (upi gin_trgm_ops);
create index if not exists parcels_district_idx on cadastral.parcels (district, sector, cell);

-- After loading, run this to tidy the data: fill missing areas, fix invalid shapes, lock the SRID.
-- (Replace the staging table name if you loaded into a different one.)
--
-- insert into cadastral.parcels (upi, district, sector, cell, village, area_sqm, land_use, source, data_date, geom)
-- select upi, 'Ruhango', sector, cell, village, null, land_use, 'Ruhango cadastre', current_date,
--        ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Transform(geom, 4326)), 3))
-- from cadastral.parcels_import;               -- <- the table your import tool created
--
-- update cadastral.parcels set area_sqm = ST_Area(geom::geography) where area_sqm is null;
-- analyze cadastral.parcels;

-- quick health check
-- select district, count(*) from cadastral.parcels group by 1 order by 2 desc;
