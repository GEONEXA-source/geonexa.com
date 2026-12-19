-- GeoNEXA — OWNER LOCK. One person (you) holds the keys; full admins can no longer touch them.
-- What only the OWNER can do after this:
--   * make / remove admins (profiles role, user_type, is_admin, is_owner)
--   * add / change / remove Support and Finance staff
--   * switch the admin sign-in code on or off
-- And nobody else can change, ban, deactivate or delete the owner's own account.
-- Changes made from the SQL Editor (no signed-in user) always work, so you can never lock yourself out.
-- Run once in the SQL Editor. Replace the email first.

create table if not exists public.platform_owner (id boolean primary key default true check (id), user_id uuid not null, set_at timestamptz default now());
alter table public.platform_owner enable row level security;
revoke all on public.platform_owner from anon, authenticated;

insert into public.platform_owner(id, user_id)
select true, u.id from auth.users u where lower(u.email) = lower('REPLACE_WITH_YOUR_EMAIL')
on conflict (id) do update set user_id = excluded.user_id, set_at = now();

create or replace function public.gx_is_owner() returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.platform_owner where user_id = auth.uid())
$$;
grant execute on function public.gx_is_owner() to authenticated;

-- profiles: only the owner may change who is admin; nobody else may touch the owner's account
create or replace function public.gx_owner_guard_profiles() returns trigger language plpgsql security definer set search_path = public as $$
declare o uuid; rx text := '^(role|user_type|is_admin|is_owner)$'; k text; changed boolean := false;
begin
  if auth.uid() is null or public.gx_is_owner() then return coalesce(new, old); end if;   -- SQL Editor / service role / owner
  select user_id into o from public.platform_owner where id;
  if o is null then return coalesce(new, old); end if;   -- no owner set yet: guard stays open
  if tg_op = 'DELETE' then
    if old.id = o then raise exception 'The owner account cannot be deleted.'; end if;
    return old;
  end if;
  if old.id = o then raise exception 'Only the owner can change the owner account.'; end if;
  for k in select jsonb_object_keys(to_jsonb(new)) loop
    if k ~ rx and (to_jsonb(new)->k) is distinct from (to_jsonb(old)->k) then changed := true; end if;
  end loop;
  if changed then raise exception 'Only the owner can make or remove admins.'; end if;
  return new;
end $$;
drop trigger if exists gx_owner_guard_profiles on public.profiles;
create trigger gx_owner_guard_profiles before update or delete on public.profiles for each row execute function public.gx_owner_guard_profiles();

-- staff roles (Support / Finance)
create or replace function public.gx_owner_guard_simple() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.gx_is_owner() or not exists (select 1 from public.platform_owner) then return coalesce(new, old); end if;
  raise exception 'Only the owner can do this.';
end $$;
do $$ begin
  if to_regclass('public.admin_staff') is not null then
    execute 'drop trigger if exists gx_owner_guard on public.admin_staff';
    execute 'create trigger gx_owner_guard before insert or update or delete on public.admin_staff for each row execute function public.gx_owner_guard_simple()';
  end if;
  if to_regclass('public.admin_security') is not null then
    execute 'drop trigger if exists gx_owner_guard on public.admin_security';
    execute 'create trigger gx_owner_guard before update on public.admin_security for each row execute function public.gx_owner_guard_simple()';
  end if;
end $$;

-- is the person signed in the owner? (for pages)
create or replace function public.gx_owner_status() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('owner_set', exists (select 1 from public.platform_owner), 'me_owner', public.gx_is_owner())
$$;
grant execute on function public.gx_owner_status() to authenticated;

-- Warning: if you run this with the placeholder email, no owner is set and the guards stay open for everyone signed in as admin.
select case when exists (select 1 from public.platform_owner) then 'Owner lock is ON' else 'NO OWNER SET - check the email' end as result;
