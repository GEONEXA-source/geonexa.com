-- GeoNEXA — Admin sign-in protection: an authenticator-app code (TOTP) for admins and staff.
-- Run once in the Supabase SQL Editor (safe to run again). Also needs: Supabase Dashboard -> Authentication -> Multi-Factor -> TOTP enabled (it is on by default).
--
-- How it works
--  * Nothing changes until an admin switches "Require a code" ON (Admin -> Sign-in security). The switch refuses to turn on unless the person
--    turning it on has already signed in with their own code, so you cannot lock yourself out by accident.
--  * When ON, an admin or staff account can use admin features only in a session that passed the code check (aal2). The check is in the DATABASE
--    (gx_is_admin / gx_can), not just in the page, so a stolen password alone no longer opens the admin area.
--  * Emergency way back in (SQL Editor):   update public.admin_security set mfa_required = false;

create table if not exists public.admin_security (
  id boolean primary key default true check (id),            -- one row only
  mfa_required boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.admin_security(id) values (true) on conflict do nothing;
alter table public.admin_security enable row level security;
revoke all on public.admin_security from anon, authenticated;

create or replace function public.gx_mfa_required() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select mfa_required from public.admin_security where id), false)
$$;
-- did this session pass the authenticator-code check?
create or replace function public.gx_aal2() returns boolean language sql stable as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;
create or replace function public.gx_mfa_ok() returns boolean language sql stable security definer set search_path = public as $$
  select not public.gx_mfa_required() or public.gx_aal2()
$$;
revoke all on function public.gx_mfa_required(), public.gx_aal2(), public.gx_mfa_ok() from public, anon;
grant execute on function public.gx_mfa_required(), public.gx_aal2(), public.gx_mfa_ok() to authenticated;

-- is this account a full admin / owner (profile only)?
create or replace function public.gx_user_is_admin(p_uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type', '')) in ('admin', 'owner', 'superadmin', 'super_admin')
                      or lower(coalesce(to_jsonb(p)->>'is_owner', 'false')) in ('true', 't', '1')
                      or lower(coalesce(to_jsonb(p)->>'is_admin', 'false')) in ('true', 't', '1')
                   from public.profiles p where p.id = p_uid), false)
$$;
revoke all on function public.gx_user_is_admin(uuid) from public, anon, authenticated;

-- THE admin check, now with the code requirement. (The same text is in fix-admin-check.sql, community-and-features.sql, chat-moderation.sql and
-- raster-layers.sql, so running any of those again keeps the protection.)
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
grant execute on function public.gx_is_admin() to authenticated;

-- staff (Support / Finance) need the code too
create or replace function public.gx_can(p text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare ok boolean := false;
begin
  if coalesce(public.gx_is_admin(), false) then return true; end if;
  if to_regclass('public.admin_staff') is not null then
    execute 'select exists (select 1 from public.admin_staff s where s.user_id = auth.uid() and $1 = any (public.gx_role_perms(s.staff_role)))' into ok using p;
  end if;
  if not coalesce(ok, false) then return false; end if;
  begin return public.gx_mfa_ok(); exception when undefined_function then return true; end;   -- until admin-mfa.sql is run there is no code rule
end $$;
revoke all on function public.gx_can(text) from public, anon; grant execute on function public.gx_can(text) to authenticated;

-- used by the page gate: "this person is an admin/staff who only needs to enter their code"
create or replace function public.gx_admin_pending_mfa() returns boolean language plpgsql stable security definer set search_path = public as $$
declare st boolean := false;
begin
  if auth.uid() is null or not public.gx_mfa_required() or public.gx_aal2() then return false; end if;
  if public.gx_user_is_admin(auth.uid()) then return true; end if;
  if to_regclass('public.admin_staff') is not null then execute 'select exists (select 1 from public.admin_staff where user_id = auth.uid())' into st; end if;
  return coalesce(st, false);
end $$;
revoke all on function public.gx_admin_pending_mfa() from public, anon; grant execute on function public.gx_admin_pending_mfa() to authenticated;

-- full admins: the security page (switch, who has set up a code, and a warning if the database rule is missing)
create or replace function public.admin_security_status() returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare people jsonb := '[]'::jsonb; enforced boolean := false;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  select position('gx_mfa_ok' in pg_get_functiondef('public.gx_is_admin()'::regprocedure)) > 0 into enforced;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'email', u.email, 'name', coalesce(nullif(to_jsonb(p)->>'full_name', ''), split_part(u.email, '@', 1)),
           'kind', case when public.gx_user_is_admin(u.id) then 'admin' else 'staff' end,
           'enrolled', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified' and f.factor_type = 'totp'))
         order by public.gx_user_is_admin(u.id) desc, u.email), '[]'::jsonb) into people
    from auth.users u left join public.profiles p on p.id = u.id
   where public.gx_user_is_admin(u.id)
      or (to_regclass('public.admin_staff') is not null and exists (select 1 from public.admin_staff s where s.user_id = u.id));
  return jsonb_build_object('required', public.gx_mfa_required(), 'my_aal', coalesce(auth.jwt() ->> 'aal', 'aal1'), 'enforced_in_database', enforced, 'people', people);
end $$;
revoke all on function public.admin_security_status() from public, anon; grant execute on function public.admin_security_status() to authenticated;

-- full admins: switch the requirement on or off. Turning it ON needs a session that already passed a code check.
create or replace function public.admin_mfa_set_required(p_on boolean) returns text language plpgsql security definer set search_path = public, auth as $$
declare n int;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  if p_on then
    if not public.gx_aal2() then raise exception 'First set up your own authenticator code and enter it (Sign-in security -> Set up my code), then turn this on.'; end if;
    select count(*) into n from auth.mfa_factors where user_id = auth.uid() and status = 'verified' and factor_type = 'totp';
    if n = 0 then raise exception 'Set up your own authenticator code first.'; end if;
  end if;
  update public.admin_security set mfa_required = p_on, updated_at = now(), updated_by = auth.uid() where id;
  begin perform public.gx_audit('mfa_required_changed', 'security', 'mfa', 'Sign-in code requirement', jsonb_build_object('required', p_on));
  exception when undefined_function then null; end;
  return case when p_on then 'on' else 'off' end;
end $$;
revoke all on function public.admin_mfa_set_required(boolean) from public, anon; grant execute on function public.admin_mfa_set_required(boolean) to authenticated;
