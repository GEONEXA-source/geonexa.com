-- GeoNEXA: Quantity Surveying project tracker (weekly progress, variance alerts, cost forecast)
-- Run once in Supabase → SQL Editor. Safe to run again. Each user only sees their own projects.

create table if not exists public.qs_projects(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  currency text not null default 'RWF',     -- RWF, TZS, USD ...
  created_at timestamptz not null default now()
);
create table if not exists public.qs_items(
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.qs_projects(id) on delete cascade,
  name text not null,
  budget numeric not null check (budget >= 0),
  planned_start date not null,
  planned_end date not null,
  created_at timestamptz not null default now()
);
create table if not exists public.qs_progress(
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.qs_items(id) on delete cascade,
  entry_date date not null,
  percent_complete numeric not null check (percent_complete between 0 and 100),
  cost_to_date numeric not null check (cost_to_date >= 0),
  note text,
  created_at timestamptz not null default now(),
  unique (item_id, entry_date)
);
create index if not exists qs_items_p on public.qs_items(project_id);
create index if not exists qs_prog_i on public.qs_progress(item_id, entry_date);

alter table public.qs_projects enable row level security;
alter table public.qs_items enable row level security;
alter table public.qs_progress enable row level security;

drop policy if exists qs_proj_own on public.qs_projects;
create policy qs_proj_own on public.qs_projects for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists qs_item_own on public.qs_items;
create policy qs_item_own on public.qs_items for all to authenticated
  using (exists (select 1 from public.qs_projects p where p.id = project_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.qs_projects p where p.id = project_id and p.user_id = auth.uid()));

drop policy if exists qs_prog_own on public.qs_progress;
create policy qs_prog_own on public.qs_progress for all to authenticated
  using (exists (select 1 from public.qs_items i join public.qs_projects p on p.id = i.project_id
                 where i.id = item_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.qs_items i join public.qs_projects p on p.id = i.project_id
                      where i.id = item_id and p.user_id = auth.uid()));

-- feature switch so admin can turn the QS Tracker on/off (needs community-and-features.sql first; harmless otherwise)
do $$ begin
  insert into public.feature_flags(key, label, enabled) values ('qs', 'QS Tracker (OFF = coming soon)', false) on conflict (key) do nothing;
exception when undefined_table then null; end $$;
