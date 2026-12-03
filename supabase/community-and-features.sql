-- GeoNEXA: public Community chat + admin feature switches
-- Run once in Supabase → SQL Editor. Safe to run again.

create or replace function public.gx_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type','')) = 'admin'
                   from public.profiles p where p.id = auth.uid()), false)
$$;

-- ---------- Feature switches (turn ONE function off without closing the whole site) ----------
create table if not exists public.feature_flags(
  key text primary key,
  label text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.feature_flags enable row level security;
drop policy if exists "ff_read" on public.feature_flags;
create policy "ff_read" on public.feature_flags for select to anon, authenticated using (true);

insert into public.feature_flags(key, label, enabled) values
  ('community','Community chat',true), ('messages','Private messages',true), ('map','Map Explorer',true),
  ('ai','AI Assistant',true), ('marketplace','Marketplace',true), ('notaires','Notaires directory',true),
  ('engineers','Find an Engineer',true), ('engineer_panel','Engineer Panel',true),
  ('reports','Reports',true), ('alerts','Alerts',true),
  ('property_analysis','Property Analysis',true), ('saved','Saved Properties',true),
  ('qs','QS Tracker (OFF = coming soon)',false), ('boq','BOQ & Drawing AI (OFF = coming soon)',false)
on conflict (key) do nothing;

create or replace function public.gx_feature_on(k text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.feature_flags where key = k), true)
$$;

create or replace function public.admin_set_feature(p_key text, p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  update public.feature_flags set enabled = p_enabled, updated_at = now() where key = p_key;
end $$;
grant execute on function public.admin_set_feature(text, boolean) to authenticated;
grant execute on function public.gx_feature_on(text) to anon, authenticated;

-- ---------- Community chat (every signed-in user can read and post) ----------
create table if not exists public.community_messages(
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_name text,
  sender_role text,
  message text not null check (char_length(message) between 1 and 1000),
  is_announcement boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists cm_time on public.community_messages(created_at desc);
alter table public.community_messages enable row level security;

-- name, role and gold-announcement flag are set by the server, not the browser
create or replace function public.cm_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare nm text; rl text;
begin
  select coalesce(to_jsonb(p)->>'full_name', 'Member'),
         lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type', 'user'))
    into nm, rl from public.profiles p where p.id = new.sender_id;
  new.sender_name := coalesce(nm, 'Member');
  new.sender_role := coalesce(rl, 'user');
  new.is_announcement := new.is_announcement and public.gx_is_admin();
  return new;
end $$;
drop trigger if exists cm_before_insert on public.community_messages;
create trigger cm_before_insert before insert on public.community_messages
  for each row execute function public.cm_before_insert();

drop policy if exists "cm_read" on public.community_messages;
drop policy if exists "cm_post" on public.community_messages;
drop policy if exists "cm_admin" on public.community_messages;
create policy "cm_read" on public.community_messages for select to authenticated using (true);
create policy "cm_post" on public.community_messages for insert to authenticated
  with check (sender_id = auth.uid() and public.gx_feature_on('community'));
create policy "cm_admin" on public.community_messages for all to authenticated
  using (public.gx_is_admin()) with check (public.gx_is_admin());

do $$ begin
  alter publication supabase_realtime add table public.community_messages;
exception when duplicate_object then null; when undefined_object then null; end $$;
