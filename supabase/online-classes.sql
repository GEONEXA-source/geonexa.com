-- GeoNEXA AI — Online training classes (pay per class, separate from subscription)
-- Run once in the Supabase SQL Editor. Safe to run again.

create table if not exists public.training_classes (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 140),
  description text check (char_length(description) <= 2000),
  host_name text not null default 'GeoNEXA AI',
  host_id uuid references auth.users(id) on delete set null,
  starts_at timestamptz not null,
  duration_min int not null default 90 check (duration_min between 15 and 480),
  price_rwf int not null default 0 check (price_rwf >= 0 and price_rwf <= 5000000),
  capacity int not null default 50 check (capacity between 1 and 500),
  status text not null default 'scheduled' check (status in ('scheduled','live','ended','cancelled')),
  created_at timestamptz not null default now()
);
create table if not exists public.class_payments (
  tx_ref text primary key,
  class_id uuid not null references public.training_classes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null,
  currency text not null default 'RWF',
  network text, phone text,
  status text not null default 'pending' check (status in ('pending','successful','failed')),
  flw_id text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create table if not exists public.class_enrollments (
  class_id uuid not null references public.training_classes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  tx_ref text, amount int not null default 0,
  created_at timestamptz not null default now(),
  primary key (class_id, user_id)
);
create index if not exists class_pay_user_idx on public.class_payments(user_id, created_at desc);

alter table public.training_classes enable row level security;
alter table public.class_payments   enable row level security;
alter table public.class_enrollments enable row level security;

drop policy if exists tc_read on public.training_classes;
create policy tc_read on public.training_classes for select to authenticated
  using (status <> 'cancelled' or public.gx_is_admin());
drop policy if exists tc_admin on public.training_classes;
create policy tc_admin on public.training_classes for all to authenticated
  using (public.gx_is_admin()) with check (public.gx_is_admin());

drop policy if exists ce_own on public.class_enrollments;
create policy ce_own on public.class_enrollments for select to authenticated
  using (user_id = auth.uid() or public.gx_is_admin());
drop policy if exists ce_admin_w on public.class_enrollments;
create policy ce_admin_w on public.class_enrollments for all to authenticated
  using (public.gx_is_admin()) with check (public.gx_is_admin());

drop policy if exists cp_own on public.class_payments;
create policy cp_own on public.class_payments for select to authenticated
  using (user_id = auth.uid() or public.gx_is_admin());
-- no insert/update policy: only the server (service role) writes payments

grant select on public.training_classes, public.class_enrollments, public.class_payments to authenticated;
grant insert, update, delete on public.training_classes, public.class_enrollments to authenticated; -- still limited by the admin policies above

-- Catalogue: one call, includes seats left and whether I am in.
create or replace function public.class_catalog()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.gx_feature_ok('online_classes') then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'title', c.title, 'description', c.description, 'host_name', c.host_name,
      'starts_at', c.starts_at, 'duration_min', c.duration_min, 'price_rwf', c.price_rwf,
      'capacity', c.capacity, 'status', c.status,
      'taken', (select count(*) from class_enrollments e where e.class_id = c.id),
      'enrolled', exists (select 1 from class_enrollments e where e.class_id = c.id and e.user_id = auth.uid()),
      'can_manage', public.gx_is_admin()
    ) order by c.starts_at)
    from training_classes c
    where c.status <> 'cancelled' or public.gx_is_admin()
  ), '[]'::jsonb);
end $$;

-- Who may enter the room? 'host' (admin) | 'student' (paid) | 'none'
create or replace function public.class_access(p_class uuid)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return 'none'; end if;
  if public.gx_is_admin() then return 'host'; end if;
  if not public.gx_feature_ok('online_classes') then return 'none'; end if;
  if exists (select 1 from class_enrollments where class_id = p_class and user_id = auth.uid()) then return 'student'; end if;
  return 'none';
end $$;

-- Free classes: join without paying.
create or replace function public.class_enroll_free(p_class uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c training_classes;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.gx_feature_ok('online_classes') then raise exception 'This function is not open yet'; end if;
  select * into c from training_classes where id = p_class;
  if not found or c.status in ('ended','cancelled') then raise exception 'This class is not open'; end if;
  if c.price_rwf > 0 then raise exception 'This class is paid'; end if;
  if (select count(*) from class_enrollments where class_id = p_class) >= c.capacity then raise exception 'This class is full'; end if;
  insert into class_enrollments(class_id, user_id, amount) values (p_class, auth.uid(), 0) on conflict do nothing;
end $$;

-- Called ONLY by the payment-check function (service role) once the provider confirmed the money.
create or replace function public.class_grant_payment(p_tx text, p_flw_id text, p_paid int)
returns text language plpgsql security definer set search_path = public as $$
declare p class_payments; c training_classes;
begin
  select * into p from class_payments where tx_ref = p_tx for update;
  if not found then return 'unknown'; end if;
  if p.status = 'successful' then return 'already'; end if;
  select * into c from training_classes where id = p.class_id;
  if p_paid < c.price_rwf then
    update class_payments set status = 'failed' where tx_ref = p_tx; return 'short';
  end if;
  update class_payments set status = 'successful', flw_id = p_flw_id, confirmed_at = now() where tx_ref = p_tx;
  insert into class_enrollments(class_id, user_id, tx_ref, amount) values (p.class_id, p.user_id, p_tx, p_paid)
    on conflict (class_id, user_id) do nothing;
  return 'ok';
end $$;
revoke all on function public.class_grant_payment(text,text,int) from public, anon, authenticated;
grant execute on function public.class_grant_payment(text,text,int) to service_role;

-- Admin: who joined and how much was paid.
create or replace function public.admin_class_roster(p_class uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(p.full_name, p.email, 'Member'), 'email', p.email,
           'amount', e.amount, 'paid_at', e.created_at) order by e.created_at)
         from class_enrollments e left join profiles p on p.id = e.user_id where e.class_id = p_class), '[]'::jsonb);
end $$;

revoke all on function public.class_catalog(), public.class_access(uuid), public.class_enroll_free(uuid), public.admin_class_roster(uuid) from public, anon;
grant execute on function public.class_catalog(), public.class_access(uuid), public.class_enroll_free(uuid), public.admin_class_roster(uuid) to authenticated;
