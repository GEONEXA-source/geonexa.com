-- GeoNEXA: big raster layers (COG files hosted on Cloudflare R2)
create extension if not exists postgis;

create table if not exists public.raster_layers(
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  url text not null,                 -- public R2 link to the COG .tif
  vmin numeric, vmax numeric,        -- colour range for single-band rasters (e.g. elevation)
  footprint geometry(Polygon,4326),  -- area the raster covers
  is_active boolean default true,
  created_at timestamptz default now()
);
alter table public.raster_layers add column if not exists vmin numeric;
alter table public.raster_layers add column if not exists vmax numeric;
alter table public.raster_layers add column if not exists footprint geometry(Polygon,4326);
create index if not exists raster_layers_fp on public.raster_layers using gist(footprint);

alter table public.raster_layers enable row level security;
drop policy if exists "read active layers" on public.raster_layers;
create policy "read active layers" on public.raster_layers for select using (is_active);

-- Publish a layer (edit the values, then run):
-- insert into public.raster_layers(name, description, url, vmin, vmax)
-- values ('Rwanda DEM', 'Elevation 30 m', 'https://pub-xxxx.r2.dev/dem_cog.tif', 900, 4500);

-- ---------- Admin can manage layers from the Admin Panel ----------
create or replace function public.gx_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type','')) = 'admin'
                   from public.profiles p where p.id = auth.uid()), false)
$$;
drop policy if exists "admin manage layers" on public.raster_layers;
create policy "admin manage layers" on public.raster_layers for all to authenticated
  using (public.gx_is_admin()) with check (public.gx_is_admin());
