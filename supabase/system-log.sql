-- GeoNEXA AI — problem log for Admin → Site Statistics. Run once in Supabase SQL Editor.
-- Failures (emails not sent, AI errors, quota reached) are written here so the admin sees them.
create table if not exists public.system_events (
  id bigserial primary key, at timestamptz not null default now(),
  kind text not null, level text not null default 'info' check (level in ('info','warn','error')), message text not null);
create index if not exists system_events_at on public.system_events (at desc);
alter table public.system_events enable row level security;   -- no policies: only the functions below touch it

-- the app reports a problem (trimmed, whitelisted kinds, and max 30 a minute so nobody can flood it)
create or replace function public.gx_log_event(p_kind text, p_level text, p_message text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if p_kind not in ('ai','email','map','chat','boq','app') then return; end if;
  if (select count(*) from public.system_events where at > now() - interval '1 minute') > 30 then return; end if;
  insert into public.system_events(kind, level, message)
  values (p_kind, case when p_level in ('info','warn','error') then p_level else 'error' end, left(coalesce(p_message,''), 300));
end $$;
revoke all on function public.gx_log_event(text,text,text) from public, anon;
grant execute on function public.gx_log_event(text,text,text) to authenticated;

create or replace function public.admin_recent_events(p_limit integer default 60)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(to_jsonb(e) order by e.at desc) from
    (select id, at, kind, level, message from public.system_events order by at desc limit least(greatest(p_limit,1),200)) e), '[]'::jsonb);
end $$;
create or replace function public.admin_clear_events()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  delete from public.system_events;
end $$;
revoke all on function public.admin_recent_events(integer), public.admin_clear_events() from public, anon;
grant execute on function public.admin_recent_events(integer), public.admin_clear_events() to authenticated;
