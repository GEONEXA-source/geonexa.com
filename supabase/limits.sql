-- GeoNEXA AI — daily limits you can change from Admin → Site Statistics. Run once in Supabase SQL Editor.
create table if not exists public.gx_limits (key text primary key, value integer not null check (value > 0));
alter table public.gx_limits enable row level security;   -- no policies: only the functions below touch it
insert into public.gx_limits(key, value) values ('ai_daily', 1400), ('email_daily', 500) on conflict do nothing;

create or replace function public.gx_limit(k text, d integer)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.gx_limits where key = k), d)
$$;
grant execute on function public.gx_limit(text, integer) to authenticated, service_role;

-- admin changes a limit (raise it after you upgrade Gemini or your email provider)
create or replace function public.admin_set_limit(p_key text, p_value integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  if p_key not in ('ai_daily','email_daily') then raise exception 'Unknown limit'; end if;
  if p_value is null or p_value < 1 or p_value > 1000000 then raise exception 'Enter a number from 1 to 1,000,000'; end if;
  insert into public.gx_limits(key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
end $$;
revoke all on function public.admin_set_limit(text, integer) from public, anon;
grant execute on function public.admin_set_limit(text, integer) to authenticated;

-- the AI counter now reads its limit from the table
drop function if exists public.gx_ai_reserve(integer);
create or replace function public.gx_ai_reserve(p_limit integer default null)
returns json language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/Los_Angeles')::date; u integer; lim integer := coalesce(p_limit, public.gx_limit('ai_daily', 1400));
begin
  insert into ai_daily_usage(day, used) values (d, 0) on conflict (day) do nothing;
  update ai_daily_usage set used = used + 1 where day = d and used < lim returning used into u;
  if u is null then
    select used into u from ai_daily_usage where day = d;
    return json_build_object('allowed', false, 'used', u, 'limit', lim);
  end if;
  return json_build_object('allowed', true, 'used', u, 'limit', lim);
end $$;
drop function if exists public.gx_ai_mark_exhausted(integer);
create or replace function public.gx_ai_mark_exhausted(p_limit integer default null)
returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/Los_Angeles')::date; lim integer := coalesce(p_limit, public.gx_limit('ai_daily', 1400));
begin
  insert into ai_daily_usage(day, used) values (d, lim)
  on conflict (day) do update set used = greatest(ai_daily_usage.used, lim);
end $$;
revoke all on function public.gx_ai_reserve(integer), public.gx_ai_mark_exhausted(integer) from public;
grant execute on function public.gx_ai_reserve(integer), public.gx_ai_mark_exhausted(integer) to authenticated;
