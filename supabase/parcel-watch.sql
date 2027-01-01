-- GeoNEXA — Parcel Watch. A person follows a parcel (by UPI) and gets an in-app notice when it changes.
-- Run once in the Supabase SQL Editor. Safe to run again. Needs the notifications table (already in use).
-- Watches: land use / area recorded for the parcel (where we hold it in the database), and land listings for sale on that UPI.
-- Parcels that exist only in the national map files cannot change by themselves, so for those the useful alert is "listed for sale".

create table if not exists public.parcel_watch (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  upi text not null check (char_length(upi) between 5 and 40),
  label text,
  lat double precision, lng double precision,
  snap jsonb,
  last_change timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, upi));
create index if not exists parcel_watch_upi on public.parcel_watch (upi);
alter table public.parcel_watch enable row level security;
drop policy if exists parcel_watch_own on public.parcel_watch;
create policy parcel_watch_own on public.parcel_watch for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- what we can see about a parcel right now
create or replace function public.gx_watch_snapshot(p_upi text) returns jsonb language plpgsql security definer set search_path = public as $$
declare s jsonb := '{}'::jsonb; v record;
begin
  begin
    execute 'select land_use, area_sqm from cadastral.parcels where lower(btrim(upi)) = lower(btrim($1)) limit 1' into v using p_upi;
    if found then s := s || jsonb_build_object('land_use', v.land_use, 'area_sqm', v.area_sqm); end if;
  exception when others then null; end;
  begin
    execute 'select count(*)::int as n, max(price) as price from public.land_listings where lower(btrim(upi)) = lower(btrim($1))' into v using p_upi;
    s := s || jsonb_build_object('listings', coalesce(v.n, 0), 'price', v.price);
  exception when others then null; end;
  return s;
end $$;

-- compare every watched parcel with what we saw last time; tell the owner of the watch what changed
create or replace function public.gx_watch_check() returns integer language plpgsql security definer set search_path = public as $$
declare w record; now_s jsonb; msgs text[]; n integer := 0;
begin
  for w in select * from public.parcel_watch loop
    now_s := public.gx_watch_snapshot(w.upi); msgs := '{}';
    if w.snap is not null then
      if coalesce(w.snap->>'land_use','') <> coalesce(now_s->>'land_use','') then msgs := msgs || ('land use changed from "' || coalesce(w.snap->>'land_use','not recorded') || '" to "' || coalesce(now_s->>'land_use','not recorded') || '"'); end if;
      if coalesce(w.snap->>'area_sqm','') <> coalesce(now_s->>'area_sqm','') then msgs := msgs || 'the recorded area changed'; end if;
      if coalesce((w.snap->>'listings')::int,0) = 0 and coalesce((now_s->>'listings')::int,0) > 0 then msgs := msgs || ('it was listed for sale' || case when now_s->>'price' is not null then ' at ' || (now_s->>'price') else '' end); end if;
      if coalesce((w.snap->>'listings')::int,0) > 0 and coalesce((now_s->>'listings')::int,0) = 0 then msgs := msgs || 'its sale listing was removed'; end if;
      if coalesce(w.snap->>'price','') <> coalesce(now_s->>'price','') and coalesce((now_s->>'listings')::int,0) > 0 and coalesce((w.snap->>'listings')::int,0) > 0 then msgs := msgs || ('the asking price changed to ' || coalesce(now_s->>'price','?')); end if;
    end if;
    if array_length(msgs,1) > 0 then
      begin
        insert into public.notifications(title, body, audience, target_user_ids, expires_at)
        values ('Parcel update: ' || w.upi, 'On the parcel you are watching (' || coalesce(w.label, w.upi) || '): ' || array_to_string(msgs, '; ') || '.', 'specific', array[w.user_id], now() + interval '30 days');
        n := n + 1;
      exception when others then null; end;
      update public.parcel_watch set snap = now_s, last_change = now() where id = w.id;
    elsif w.snap is distinct from now_s then
      update public.parcel_watch set snap = now_s where id = w.id;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.gx_watch_snapshot(text), public.gx_watch_check() from public, anon, authenticated;

create or replace function public.watch_parcel(p_upi text, p_label text default null, p_lat double precision default null, p_lng double precision default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Sign in first'; end if;
  if (select count(*) from public.parcel_watch where user_id = u) >= 20 then return jsonb_build_object('ok', false, 'error', 'limit'); end if;
  insert into public.parcel_watch(user_id, upi, label, lat, lng, snap) values (u, trim(p_upi), nullif(left(trim(coalesce(p_label,'')),80),''), p_lat, p_lng, public.gx_watch_snapshot(trim(p_upi)))
  on conflict (user_id, upi) do nothing;
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.unwatch_parcel(p_upi text) returns void language sql security definer set search_path = public as $$
  delete from public.parcel_watch where user_id = auth.uid() and lower(btrim(upi)) = lower(btrim(p_upi));
$$;
create or replace function public.my_watches() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('upi', upi, 'label', label, 'lat', lat, 'lng', lng, 'created_at', created_at, 'last_change', last_change, 'snap', snap) order by created_at desc), '[]'::jsonb)
  from public.parcel_watch where user_id = auth.uid();
$$;
revoke all on function public.watch_parcel(text,text,double precision,double precision), public.unwatch_parcel(text), public.my_watches() from public, anon;
grant execute on function public.watch_parcel(text,text,double precision,double precision), public.unwatch_parcel(text), public.my_watches() to authenticated;

-- run the check every 3 hours (skips quietly if pg_cron is not enabled)
do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule('parcel-watch') where exists (select 1 from cron.job where jobname = 'parcel-watch');
  perform cron.schedule('parcel-watch', '0 */3 * * *', 'select public.gx_watch_check()');
exception when others then raise notice 'pg_cron not available: run  select public.gx_watch_check();  by hand or enable pg_cron in Database > Extensions'; end $$;
