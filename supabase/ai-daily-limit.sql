-- Shared daily Gemini allowance. When it is used up, GeoNEXA AI switches to the GeoNEXA Engine until the day resets.
-- Google's free-tier quota resets at midnight Pacific time, so the "day" here is the Pacific day.
-- Change the number in gx_ai_reserve (default 1400) to keep a safety margin under your real limit (e.g. 1500).

create table if not exists public.ai_daily_usage (
  day  date primary key,
  used integer not null default 0
);
alter table public.ai_daily_usage enable row level security;   -- no policies: only the functions below touch it

create or replace function public.gx_ai_reserve(p_limit integer default 1400)
returns json language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/Los_Angeles')::date; u integer;
begin
  insert into ai_daily_usage(day, used) values (d, 0) on conflict (day) do nothing;
  update ai_daily_usage set used = used + 1 where day = d and used < p_limit returning used into u;
  if u is null then
    select used into u from ai_daily_usage where day = d;
    return json_build_object('allowed', false, 'used', u, 'limit', p_limit);
  end if;
  return json_build_object('allowed', true, 'used', u, 'limit', p_limit);
end $$;

-- Called when Gemini itself answers "quota exhausted": switch everyone to the engine for the rest of the day.
create or replace function public.gx_ai_mark_exhausted(p_limit integer default 1400)
returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/Los_Angeles')::date;
begin
  insert into ai_daily_usage(day, used) values (d, p_limit)
  on conflict (day) do update set used = greatest(ai_daily_usage.used, p_limit);
end $$;

revoke all on function public.gx_ai_reserve(integer), public.gx_ai_mark_exhausted(integer) from public;
grant execute on function public.gx_ai_reserve(integer), public.gx_ai_mark_exhausted(integer) to authenticated;
