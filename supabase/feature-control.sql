-- GeoNEXA AI — one control for EVERY function: ON for everyone, or OFF (invisible to users) with chosen test accounts.
-- Run once in the Supabase SQL Editor (after community-and-features.sql). Safe to run again.
-- Meaning:  enabled = true   → everyone sees the function.
--           enabled = false  → hidden from all users. Admins always see it. Accounts in "testers" see it too (to check it works).

alter table public.feature_flags add column if not exists description text;
alter table public.feature_flags add column if not exists group_name text;
alter table public.feature_flags add column if not exists added_at timestamptz not null default now();
alter table public.feature_flags add column if not exists updated_by uuid;

create table if not exists public.feature_testers (
  feature_key text not null references public.feature_flags(key) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (feature_key, user_id));
alter table public.feature_testers enable row level security;
drop policy if exists ft_read on public.feature_testers;
create policy ft_read on public.feature_testers for select to authenticated using (user_id = auth.uid() or public.gx_is_admin());
-- no write policies: only the admin_* functions below change it

-- Can THIS person use the function right now? (also used by the database itself to refuse calls to a hidden function)
create or replace function public.gx_feature_ok(k text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select f.enabled or public.gx_is_admin() or exists (select 1 from public.feature_testers t where t.feature_key = f.key and t.user_id = auth.uid())
       from public.feature_flags f where f.key = k), true)
$$;
revoke all on function public.gx_feature_ok(text) from public;
grant execute on function public.gx_feature_ok(text) to anon, authenticated;

-- The admin panel lists every function the site has. New ones are added here, OFF until you open them.
create or replace function public.admin_register_features(p jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare it jsonb; n integer := 0;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  for it in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    insert into public.feature_flags(key, label, enabled, description, group_name)
    values (left(it ->> 'key', 60), left(coalesce(it ->> 'label', it ->> 'key'), 80), coalesce((it ->> 'on')::boolean, false), left(it ->> 'desc', 200), left(it ->> 'group', 40))
    on conflict (key) do update set description = coalesce(public.feature_flags.description, excluded.description), group_name = coalesce(public.feature_flags.group_name, excluded.group_name);
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function public.admin_set_feature(p_key text, p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  update public.feature_flags set enabled = p_enabled, updated_at = now(), updated_by = auth.uid() where key = p_key;
end $$;

create or replace function public.admin_find_users(p_q text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || replace(replace(btrim(coalesce(p_q, '')), '%', ''), '_', '') || '%';
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  if char_length(btrim(coalesce(p_q, ''))) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', coalesce(full_name, '(no name)'), 'email', email)) from (
    select id, full_name, email from public.profiles where full_name ilike q or email ilike q order by full_name limit 8) x), '[]'::jsonb);
end $$;

create or replace function public.admin_feature_testers(p_key text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.user_id, 'name', coalesce(p.full_name, '(no name)'), 'email', p.email) order by t.added_at)
    from public.feature_testers t left join public.profiles p on p.id = t.user_id where t.feature_key = p_key), '[]'::jsonb);
end $$;

create or replace function public.admin_set_tester(p_key text, p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  if p_on then insert into public.feature_testers(feature_key, user_id) values (p_key, p_user) on conflict do nothing;
  else delete from public.feature_testers where feature_key = p_key and user_id = p_user; end if;
end $$;

revoke all on function public.admin_register_features(jsonb), public.admin_set_feature(text, boolean), public.admin_find_users(text),
  public.admin_feature_testers(text), public.admin_set_tester(text, uuid, boolean) from public, anon;
grant execute on function public.admin_register_features(jsonb), public.admin_set_feature(text, boolean), public.admin_find_users(text),
  public.admin_feature_testers(text), public.admin_set_tester(text, uuid, boolean) to authenticated;

-- Functions the site already has. Online Classes starts OFF until you have checked it.
insert into public.feature_flags(key, label, enabled, group_name) values
  ('online_classes', 'Online Classes', false, 'Learning'),
  ('services', 'Our Services page', true, 'Company'),
  ('map_3d', 'Map: 3D view', true, 'Map'),
  ('map_nav', 'Map: Directions & navigation', true, 'Map')
on conflict (key) do nothing;
