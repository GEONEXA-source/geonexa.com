-- GeoNEXA — Team access: give staff only the part of the admin area they need.
-- Run once in the Supabase SQL Editor (safe to run again). Needs gx_is_admin().
--
-- How it works
--  * Full admins (and the owner) are unchanged: they can do everything.
--  * A staff member is a normal account that an admin adds under "Team access" with ONE role:
--      Support  -> chat moderation, service requests, reported content, read-only user lookup
--      Finance  -> payments only
--    Staff are NOT admins in the database, so everything not listed above stays closed to them by default.
--  * Only a full admin can add, change or remove staff. Every change is written to the Audit Log.

create table if not exists public.admin_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  staff_role text not null check (staff_role in ('support', 'finance')),
  granted_by uuid,
  created_at timestamptz not null default now()
);
alter table public.admin_staff enable row level security;
revoke all on public.admin_staff from anon, authenticated;   -- only the functions below can touch it

-- what each role may do (one place to change it)
create or replace function public.gx_role_perms(r text) returns text[] language sql immutable as $$
  select case r when 'support' then array['users', 'chat', 'requests', 'inbox', 'reports']
                when 'finance' then array['payments']
                else array[]::text[] end
$$;

-- may the signed-in person do this? full admins: always. staff: only what their role allows (and, if switched on, only after the authenticator-code check).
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
revoke all on function public.gx_can(text) from public, anon;
grant execute on function public.gx_can(text) to authenticated;

-- what the signed-in person can see in the menus
create or replace function public.gx_my_access() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'full', coalesce(public.gx_is_admin(), false),
    'role', (select s.staff_role from public.admin_staff s where s.user_id = auth.uid()),
    'perms', coalesce((select to_jsonb(public.gx_role_perms(s.staff_role)) from public.admin_staff s where s.user_id = auth.uid()), '[]'::jsonb))
$$;
revoke all on function public.gx_my_access() from public, anon;
grant execute on function public.gx_my_access() to authenticated;

-- full admins only: the team list
create or replace function public.admin_staff_list() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'role', s.staff_role, 'email', u.email,
            'name', coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), split_part(u.email, '@', 1)), 'since', s.created_at) order by s.created_at desc)
          from public.admin_staff s join auth.users u on u.id = s.user_id), '[]'::jsonb);
end $$;
revoke all on function public.admin_staff_list() from public, anon; grant execute on function public.admin_staff_list() to authenticated;

-- full admins only: add someone by email, or change their role
create or replace function public.admin_staff_set(p_email text, p_role text) returns text
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid; isadm boolean;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  if p_role not in ('support', 'finance') then raise exception 'Choose Support or Finance.'; end if;
  select id into uid from auth.users where lower(email) = lower(btrim(p_email));
  if uid is null then raise exception 'No account with that email. The person must sign up first.'; end if;
  select coalesce(lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type', '')) in ('admin', 'owner', 'superadmin', 'super_admin')
                  or lower(coalesce(to_jsonb(p)->>'is_owner', 'false')) in ('true', 't', '1')
                  or lower(coalesce(to_jsonb(p)->>'is_admin', 'false')) in ('true', 't', '1'), false)
    into isadm from public.profiles p where p.id = uid;
  if coalesce(isadm, false) then raise exception 'That person is already a full admin.'; end if;
  insert into public.admin_staff(user_id, staff_role, granted_by) values (uid, p_role, auth.uid())
  on conflict (user_id) do update set staff_role = excluded.staff_role, granted_by = excluded.granted_by;
  return 'ok';
end $$;
revoke all on function public.admin_staff_set(text, text) from public, anon; grant execute on function public.admin_staff_set(text, text) to authenticated;

create or replace function public.admin_staff_remove(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  delete from public.admin_staff where user_id = p_user;
end $$;
revoke all on function public.admin_staff_remove(uuid) from public, anon; grant execute on function public.admin_staff_remove(uuid) to authenticated;

-- Support: read-only user lookup (no emails changed, no bans, no deletes)
create or replace function public.staff_users_list(p_q text default null, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not public.gx_can('users') then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select p.id, coalesce(nullif(to_jsonb(p)->>'full_name', ''), u.email) as name, u.email,
           coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type', 'user') as role,
           coalesce((to_jsonb(p)->>'is_subscribed')::boolean, false) as subscribed,
           case when coalesce((to_jsonb(p)->>'is_banned')::boolean, false) then 'banned'
                when coalesce((to_jsonb(p)->>'is_deactivated')::boolean, false) then 'deactivated' else 'active' end as status,
           u.created_at
    from public.profiles p join auth.users u on u.id = p.id
    where q is null or u.email ilike '%' || q || '%' or coalesce(to_jsonb(p)->>'full_name', '') ilike '%' || q || '%'
    order by u.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 100)) x), '[]'::jsonb);
end $$;
revoke all on function public.staff_users_list(text, int) from public, anon; grant execute on function public.staff_users_list(text, int) to authenticated;

-- every change to the team is written to the Audit Log (if audit-log.sql was run)
create or replace function public.gx_audit_staff() returns trigger language plpgsql security definer set search_path = public, auth as $$
declare em text; uid uuid := coalesce(new.user_id, old.user_id);
begin
  select email into em from auth.users where id = uid;
  begin
    if tg_op = 'INSERT' then perform public.gx_audit('staff_added', 'staff', uid::text, em, jsonb_build_object('role', new.staff_role));
    elsif tg_op = 'UPDATE' then
      if new.staff_role is distinct from old.staff_role then perform public.gx_audit('staff_changed', 'staff', uid::text, em, jsonb_build_object('role', jsonb_build_object('from', old.staff_role, 'to', new.staff_role))); end if;
    else perform public.gx_audit('staff_removed', 'staff', uid::text, em, jsonb_build_object('role', old.staff_role));
    end if;
  exception when undefined_function then null;
  end;
  return coalesce(new, old);
end $$;
drop trigger if exists gx_audit_staff_t on public.admin_staff;
create trigger gx_audit_staff_t after insert or update or delete on public.admin_staff for each row execute function public.gx_audit_staff();
