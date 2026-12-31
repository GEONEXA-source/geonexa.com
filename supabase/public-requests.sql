-- GeoNEXA — "Saba ubufasha" form on the home page. Visitors do NOT need an account.
-- Run once in the Supabase SQL Editor. Safe to run twice.
create table if not exists public.public_requests (
  id bigserial primary key,
  full_name text not null check (char_length(full_name) between 2 and 80),
  phone text not null check (char_length(phone) between 7 and 20),
  service text not null check (char_length(service) between 2 and 60),
  district text check (district is null or char_length(district) <= 60),
  message text not null check (char_length(message) between 5 and 1500),
  status text not null default 'new' check (status in ('new','in_progress','done','declined')),
  created_at timestamptz not null default now());
alter table public.public_requests add column if not exists lat double precision check (lat is null or lat between -90 and 90);
alter table public.public_requests add column if not exists lng double precision check (lng is null or lng between -180 and 180);
create index if not exists public_requests_created on public.public_requests (created_at desc);
-- New table: lock it. Nobody reads or writes it directly; only the functions below.
alter table public.public_requests enable row level security;

drop function if exists public.submit_public_request(text,text,text,text,text,text);
create or replace function public.submit_public_request(p_name text, p_phone text, p_service text, p_district text, p_message text, p_hp text default '', p_lat double precision default null, p_lng double precision default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone,''), '[^0-9+]', '', 'g');
begin
  if coalesce(p_hp,'') <> '' then return jsonb_build_object('ok', true); end if;   -- bots fill the hidden box: pretend success
  if char_length(trim(coalesce(p_name,''))) < 2 or char_length(v_phone) < 9 or char_length(trim(coalesce(p_message,''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  if (select count(*) from public.public_requests where phone = v_phone and created_at > now() - interval '1 hour') >= 3
     or (select count(*) from public.public_requests where created_at > now() - interval '1 minute') >= 20 then
    return jsonb_build_object('ok', false, 'error', 'limit'); end if;
  insert into public.public_requests(full_name, phone, service, district, message, lat, lng)
  values (left(trim(p_name),80), left(v_phone,20), left(trim(coalesce(p_service,'Ibindi')),60), nullif(left(trim(coalesce(p_district,'')),60),''), left(trim(p_message),1500),
    case when p_lat between -90 and 90 then p_lat end, case when p_lng between -180 and 180 then p_lng end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.submit_public_request(text,text,text,text,text,text,double precision,double precision) from public;
grant execute on function public.submit_public_request(text,text,text,text,text,text,double precision,double precision) to anon, authenticated;

create or replace function public.admin_public_requests(p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_can('requests') then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select * from public.public_requests order by created_at desc limit least(greatest(p_limit,1),300)) x), '[]'::jsonb);
end $$;
create or replace function public.admin_set_public_request_status(p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_can('requests') then raise exception 'Admins only'; end if;
  update public.public_requests set status = p_status where id = p_id;
end $$;
revoke all on function public.admin_public_requests(integer), public.admin_set_public_request_status(bigint,text) from public, anon;
grant execute on function public.admin_public_requests(integer), public.admin_set_public_request_status(bigint,text) to authenticated;
