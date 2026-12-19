-- GeoNEXA — EMERGENCY OFF account(s). A normal account that can ONLY switch the site OFF (never back on, never make admins).
-- Only the OWNER adds or removes these accounts. Run after run-owner-lock.sql and run-site-switch.sql.
create table if not exists public.site_emergency_users (user_id uuid primary key, added_at timestamptz default now(), added_by uuid);
alter table public.site_emergency_users enable row level security;
revoke all on public.site_emergency_users from anon, authenticated;

create or replace function public.owner_emergency_list() returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.gx_is_owner() then raise exception 'Only the owner can do this.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', e.user_id, 'email', u.email, 'since', e.added_at) order by e.added_at) from public.site_emergency_users e join auth.users u on u.id = e.user_id), '[]'::jsonb);
end $$;
create or replace function public.owner_emergency_set(p_email text, p_on boolean) returns text language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if not public.gx_is_owner() then raise exception 'Only the owner can do this.'; end if;
  select id into uid from auth.users where lower(email) = lower(btrim(p_email));
  if uid is null then raise exception 'No account with that email. The person must sign up first.'; end if;
  if p_on then insert into public.site_emergency_users(user_id, added_by) values (uid, auth.uid()) on conflict do nothing;
  else delete from public.site_emergency_users where user_id = uid; end if;
  perform public.gx_audit('emergency_account_' || case when p_on then 'added' else 'removed' end, 'security', 'site_emergency_users', lower(btrim(p_email)), '{}'::jsonb);
  return 'ok';
end $$;
-- can this person press the emergency button?
create or replace function public.gx_emergency_status() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('can_off', auth.uid() is not null and exists (select 1 from public.site_emergency_users where user_id = auth.uid()),
                            'site_off', coalesce((select maintenance_mode from public.site_settings where id), false))
$$;
-- the button: turns the site OFF only
create or replace function public.site_emergency_off(p_message text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from public.site_emergency_users where user_id = auth.uid()) then raise exception 'This account cannot use the emergency switch.'; end if;
  update public.site_settings set maintenance_mode = true, maintenance_message = coalesce(nullif(btrim(coalesce(p_message,'')), ''), maintenance_message), updated_at = now(), updated_by = auth.uid() where id;
  perform public.gx_audit('emergency_site_off', 'security', 'site_settings', 'Emergency OFF', '{}'::jsonb);
end $$;
revoke all on function public.owner_emergency_list(), public.owner_emergency_set(text, boolean), public.gx_emergency_status(), public.site_emergency_off(text) from public, anon;
grant execute on function public.owner_emergency_list(), public.owner_emergency_set(text, boolean), public.gx_emergency_status(), public.site_emergency_off(text) to authenticated;
select 'Emergency OFF ready' as result;
