-- GeoNEXA — Project submissions: pay 3,000 RWF, upload a PDF/DOCX, the GeoNEXA team approves or rejects, the person gets an email.
-- Run once in the Supabase SQL Editor (after feature-control.sql). Safe to run again.

create table if not exists public.project_payments (
  tx_ref text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null,
  currency text not null default 'RWF',
  network text, phone text,
  status text not null default 'pending' check (status in ('pending','successful','failed')),
  flw_id text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create table if not exists public.project_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tx_ref text not null unique references public.project_payments(tx_ref),
  title text not null check (char_length(title) between 3 and 160),
  category text,
  description text check (char_length(description) <= 3000),
  file_path text not null,
  file_name text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 20971520),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  email_sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists project_pay_user_idx on public.project_payments(user_id, created_at desc);
create index if not exists project_sub_user_idx on public.project_submissions(user_id, created_at desc);
create index if not exists project_sub_status_idx on public.project_submissions(status, created_at desc);

alter table public.project_payments enable row level security;
alter table public.project_submissions enable row level security;
drop policy if exists project_pay_own on public.project_payments;
create policy project_pay_own on public.project_payments for select to authenticated using (user_id = auth.uid());
drop policy if exists project_sub_own on public.project_submissions;
create policy project_sub_own on public.project_submissions for select to authenticated using (user_id = auth.uid());
revoke all on public.project_payments, public.project_submissions from anon, authenticated;
grant select on public.project_payments, public.project_submissions to authenticated;

-- the fee lives in one place; change the number here to change the price
create or replace function public.project_fee() returns int language sql immutable as $$ select 3000 $$;
grant execute on function public.project_fee() to authenticated;

-- is the Projects function switched on for this person? (admin and test accounts always pass)
create or replace function public.project_open() returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  begin return coalesce(public.gx_feature_ok('projects'), true); exception when undefined_function then return true; end;
end $$;
revoke all on function public.project_open() from public, anon; grant execute on function public.project_open() to authenticated;

-- a paid fee that has not been used for a submission yet
create or replace function public.project_can_upload() returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.project_open() and exists (
    select 1 from public.project_payments p
    where p.user_id = auth.uid() and p.status = 'successful'
      and not exists (select 1 from public.project_submissions s where s.tx_ref = p.tx_ref));
$$;
revoke all on function public.project_can_upload() from public, anon; grant execute on function public.project_can_upload() to authenticated;

-- private file storage: nobody can read a file except its owner and admins; nobody can upload without a paid fee
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-files', 'project-files', false, 20971520,
        array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = false, file_size_limit = 20971520,
  allowed_mime_types = array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
drop policy if exists project_files_insert on storage.objects;
create policy project_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and (storage.foldername(name))[1] = auth.uid()::text and public.project_can_upload());
drop policy if exists project_files_read on storage.objects;
create policy project_files_read on storage.objects for select to authenticated
  using (bucket_id = 'project-files' and ((storage.foldername(name))[1] = auth.uid()::text or public.gx_is_admin()));

-- the person's own page: fee, unused paid fees, and their submissions
create or replace function public.project_my_state() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select jsonb_build_object(
    'fee', public.project_fee(),
    'open', public.project_open(),
    'credits', coalesce((select jsonb_agg(p.tx_ref order by p.created_at) from public.project_payments p
                         where p.user_id = auth.uid() and p.status = 'successful'
                           and not exists (select 1 from public.project_submissions s where s.tx_ref = p.tx_ref)), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'category', s.category, 'status', s.status,
                         'note', s.admin_note, 'file_name', s.file_name, 'created_at', s.created_at, 'decided_at', s.decided_at)
                         order by s.created_at desc) from public.project_submissions s where s.user_id = auth.uid()), '[]'::jsonb))
  into r;
  return r;
end $$;
revoke all on function public.project_my_state() from public, anon; grant execute on function public.project_my_state() to authenticated;

-- called only by the payment-check function (service role) once the provider confirms
create or replace function public.project_grant_payment(p_tx text, p_flw_id text, p_paid int) returns text
language plpgsql security definer set search_path = public as $$
declare pay public.project_payments;
begin
  select * into pay from public.project_payments where tx_ref = p_tx for update;
  if not found then return 'missing'; end if;
  if pay.status = 'successful' then return 'already'; end if;
  if coalesce(p_paid, 0) < pay.amount then return 'short'; end if;
  update public.project_payments set status = 'successful', flw_id = p_flw_id, confirmed_at = now() where tx_ref = p_tx;
  return 'ok';
end $$;
revoke all on function public.project_grant_payment(text, text, int) from public, anon, authenticated;
grant execute on function public.project_grant_payment(text, text, int) to service_role;

-- send the project in (needs a paid, unused fee and an already-uploaded file in the person's own folder)
create or replace function public.project_submit(p_tx text, p_title text, p_category text, p_description text,
                                                 p_path text, p_name text, p_size bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid; ext text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.project_open() then raise exception 'Project submission is not open yet.'; end if;
  if char_length(btrim(coalesce(p_title, ''))) < 3 then raise exception 'Give the project a title.'; end if;
  ext := lower(substring(coalesce(p_name, '') from '\.([A-Za-z0-9]+)$'));
  if ext is null or ext not in ('pdf', 'docx') then raise exception 'Only PDF or DOCX files are accepted.'; end if;
  if p_size is null or p_size <= 0 or p_size > 20971520 then raise exception 'The file must be 20 MB or smaller.'; end if;
  if p_path is null or split_part(p_path, '/', 1) <> auth.uid()::text then raise exception 'Invalid file.'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'project-files' and o.name = p_path) then raise exception 'The file did not upload. Try again.'; end if;
  if not exists (select 1 from public.project_payments p where p.tx_ref = p_tx and p.user_id = auth.uid() and p.status = 'successful') then
    raise exception 'Pay the 3,000 RWF fee first.'; end if;
  if exists (select 1 from public.project_submissions s where s.tx_ref = p_tx) then raise exception 'This payment was already used.'; end if;
  insert into public.project_submissions (user_id, tx_ref, title, category, description, file_path, file_name, file_size)
  values (auth.uid(), p_tx, btrim(p_title), nullif(btrim(coalesce(p_category, '')), ''), nullif(btrim(coalesce(p_description, '')), ''), p_path, left(p_name, 200), p_size)
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.project_submit(text, text, text, text, text, text, bigint) from public, anon;
grant execute on function public.project_submit(text, text, text, text, text, text, bigint) to authenticated;

-- admin: the review list (with the sender's email and name)
create or replace function public.admin_project_list(p_status text default null) returns table (
  id uuid, title text, category text, description text, status text, admin_note text, file_path text, file_name text, file_size bigint,
  sender_email text, sender_name text, created_at timestamptz, decided_at timestamptz, email_sent_at timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return query
  select s.id, s.title::text, s.category::text, s.description::text, s.status::text, s.admin_note::text, s.file_path::text, s.file_name::text, s.file_size,
         u.email::text, coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), nullif(u.raw_user_meta_data->>'name', ''), split_part(u.email, '@', 1))::text,
         s.created_at, s.decided_at, s.email_sent_at
  from public.project_submissions s join auth.users u on u.id = s.user_id
  where p_status is null or s.status = p_status
  order by (s.status = 'pending') desc, s.created_at desc limit 300;
end $$;
revoke all on function public.admin_project_list(text) from public, anon; grant execute on function public.admin_project_list(text) to authenticated;

-- admin: approve or reject (the email goes out from the project-notify function right after)
create or replace function public.admin_project_decide(p_id uuid, p_decision text, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'Choose approved or rejected.'; end if;
  update public.project_submissions set status = p_decision, admin_note = nullif(btrim(coalesce(p_note, '')), ''),
         decided_at = now(), decided_by = auth.uid(), email_sent_at = null
  where id = p_id;
  if not found then raise exception 'Project not found.'; end if;
  return p_decision;
end $$;
revoke all on function public.admin_project_decide(uuid, text, text) from public, anon; grant execute on function public.admin_project_decide(uuid, text, text) to authenticated;

-- shows up in the admin Functions panel, switched OFF until you finish testing
insert into public.feature_flags(key, label, enabled, group_name) values ('projects', 'Submit a Project', false, 'Learning') on conflict (key) do nothing;
