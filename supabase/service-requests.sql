-- GeoNEXA AI — service requests from the Services page. Run once in Supabase SQL Editor.
create table if not exists public.service_requests (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  service text not null,
  message text not null check (char_length(message) between 5 and 1500),
  contact text not null check (char_length(contact) between 5 and 200),
  status text not null default 'new' check (status in ('new','in_progress','done','declined')),
  created_at timestamptz not null default now());
create index if not exists service_requests_created on public.service_requests (created_at desc);
alter table public.service_requests enable row level security;
drop policy if exists sr_insert on public.service_requests;
create policy sr_insert on public.service_requests for insert to authenticated with check (user_id = auth.uid());
drop policy if exists sr_own on public.service_requests;
create policy sr_own on public.service_requests for select to authenticated using (user_id = auth.uid());

-- max 5 requests per person per day, so the form can't be used to flood the inbox
create or replace function public.sr_limit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.service_requests where user_id = new.user_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You can send up to 5 requests a day. Please try again tomorrow.';
  end if;
  return new;
end $$;
drop trigger if exists sr_limit_t on public.service_requests;
create trigger sr_limit_t before insert on public.service_requests for each row execute function public.sr_limit();

-- (safety net) if staff-access.sql has not been run yet, behave exactly like before: admins only
do $$ begin if to_regprocedure('public.gx_can(text)') is null then
  execute 'create function public.gx_can(p text) returns boolean language sql stable security definer set search_path = public as $f$ select public.gx_is_admin() $f$';
  execute 'grant execute on function public.gx_can(text) to authenticated';
end if; end $$;

create or replace function public.admin_service_requests(p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_can('requests') then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select r.id, r.service, r.message, r.contact, r.status, r.created_at, coalesce(p.full_name, p.email, 'user') as who
    from public.service_requests r left join public.profiles p on p.id = r.user_id
    order by r.created_at desc limit least(greatest(p_limit,1),100)) x), '[]'::jsonb);
end $$;
create or replace function public.admin_set_request_status(p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_can('requests') then raise exception 'Admins only'; end if;
  update public.service_requests set status = p_status where id = p_id;
end $$;
revoke all on function public.admin_service_requests(integer), public.admin_set_request_status(bigint,text) from public, anon;
grant execute on function public.admin_service_requests(integer), public.admin_set_request_status(bigint,text) to authenticated;
