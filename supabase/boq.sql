-- GeoNEXA: saved Bills of Quantities (owner-only). Run once in Supabase → SQL Editor. Safe to re-run.
create table if not exists public.qs_boqs(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  currency text not null default 'RWF',
  items jsonb not null default '[]',
  settings jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.qs_boqs enable row level security;
drop policy if exists qs_boq_own on public.qs_boqs;
create policy qs_boq_own on public.qs_boqs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
do $$ begin insert into public.feature_flags(key, label, enabled) values ('boq', 'BOQ & Drawing AI (OFF = coming soon)', false) on conflict (key) do nothing;
exception when undefined_table then null; end $$;
