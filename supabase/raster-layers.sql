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
-- (admin check, with the optional authenticator-code rule from admin-mfa.sql)
create or replace function public.gx_is_admin()
returns boolean language plpgsql stable security definer set search_path = public as $$
declare r boolean := false; v boolean; ok boolean := true;
begin
  select (lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type','')) in ('admin','owner','superadmin','super_admin')
          or lower(coalesce(to_jsonb(p)->>'is_owner','false')) in ('true','t','1')
          or lower(coalesce(to_jsonb(p)->>'is_admin','false')) in ('true','t','1'))
    into r from public.profiles p where p.id = auth.uid();
  if not coalesce(r,false) then
    begin execute 'select public.is_admin()' into v; if coalesce(v,false) then r := true; end if; exception when others then null; end;
    if not coalesce(r,false) then begin execute 'select public.admin()' into v; if coalesce(v,false) then r := true; end if; exception when others then null; end; end if;
  end if;
  if not coalesce(r,false) then return false; end if;
  begin ok := public.gx_mfa_ok(); exception when undefined_function then ok := true; end;   -- code check (only when switched on)
  return ok;
end $$;

-- shows what the database sees for the logged-in account (used to explain "Admins only")
create or replace function public.gx_whoami()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('role', to_jsonb(p)->>'role', 'user_type', to_jsonb(p)->>'user_type',
           'is_owner', to_jsonb(p)->>'is_owner', 'is_admin', to_jsonb(p)->>'is_admin') from public.profiles p where p.id = auth.uid()),
         jsonb_build_object('note','no profile row for this login'))
$$;
grant execute on function public.gx_is_admin() to authenticated;
grant execute on function public.gx_whoami() to authenticated;
drop policy if exists "admin manage layers" on public.raster_layers;
create policy "admin manage layers" on public.raster_layers for all to authenticated
  using (public.gx_is_admin()) with check (public.gx_is_admin());
