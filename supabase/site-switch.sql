-- GeoNEXA — SITE ON/OFF switch. Owner turns the whole site off for the public; admins and the owner still get in and see the normal site.
-- Run in the SQL Editor (safe to run again). Needs run-owner-lock.sql first.
create table if not exists public.site_settings (id boolean primary key default true check (id), maintenance_mode boolean not null default false, maintenance_message text, updated_at timestamptz default now(), updated_by uuid);
alter table public.site_settings add column if not exists maintenance_mode boolean not null default false;
alter table public.site_settings add column if not exists maintenance_message text;
alter table public.site_settings add column if not exists updated_at timestamptz default now();
alter table public.site_settings add column if not exists updated_by uuid;
insert into public.site_settings(id) values (true) on conflict do nothing;
alter table public.site_settings enable row level security;
revoke all on public.site_settings from anon, authenticated;

-- anyone (even signed out) may ask "is the site open, and may I still use it?"
drop function if exists public.get_site_status();
create function public.get_site_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s record; byp boolean := false; adm boolean := false;
begin
  select * into s from public.site_settings where id;
  if auth.uid() is not null then
    begin adm := coalesce(public.gx_is_admin(), false); exception when others then adm := false; end;
    byp := adm or coalesce(public.gx_is_owner(), false);
  end if;
  return jsonb_build_object('maintenance_mode', coalesce(s.maintenance_mode, false), 'maintenance_message', s.maintenance_message, 'bypass', byp);
end $$;
grant execute on function public.get_site_status() to anon, authenticated;

-- only the OWNER flips the switch
create or replace function public.owner_set_maintenance_mode(p_active boolean, p_message text default null) returns void language plpgsql security definer set search_path = public as $$
declare ok boolean := false;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  ok := coalesce(public.gx_is_owner(), false);
  if not ok then
    begin execute 'select coalesce(bool_or(lower(coalesce(to_jsonb(p)->>''is_owner'',''false'')) in (''true'',''t'',''1'')), false) from public.profiles p where p.id = $1' into ok using auth.uid(); exception when others then ok := false; end;
  end if;
  if not ok then raise exception 'Only the owner can switch the site on or off.'; end if;
  update public.site_settings set maintenance_mode = p_active, maintenance_message = nullif(btrim(coalesce(p_message,'')), ''), updated_at = now(), updated_by = auth.uid() where id;
end $$;
revoke all on function public.owner_set_maintenance_mode(boolean, text) from public, anon; grant execute on function public.owner_set_maintenance_mode(boolean, text) to authenticated;
select 'Site switch ready' as result;
