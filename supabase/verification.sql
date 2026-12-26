-- GeoNEXA: notary / engineer verification — document upload + admin review. Safe to run again.
-- Creates what is missing (table, private storage bucket, access rules, one-identity rule, review function).
-- Existing objects are kept; the review function is only created if you do not already have one.

create table if not exists public.professional_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  profession text not null,
  document_url text,
  status text not null default 'pending',
  rejection_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.professional_verifications add column if not exists rejection_reason text;
alter table public.professional_verifications add column if not exists reviewed_by uuid;
alter table public.professional_verifications add column if not exists reviewed_at timestamptz;
alter table public.professional_verifications add column if not exists status text default 'pending';
alter table public.professional_verifications add column if not exists created_at timestamptz default now();
alter table public.professional_verifications enable row level security;
grant select, insert on public.professional_verifications to authenticated;

drop policy if exists gx_verif_insert_own on public.professional_verifications;
create policy gx_verif_insert_own on public.professional_verifications for insert to authenticated
  with check (user_id = auth.uid() and coalesce(status,'pending') = 'pending');
drop policy if exists gx_verif_select_own on public.professional_verifications;
create policy gx_verif_select_own on public.professional_verifications for select to authenticated
  using (user_id = auth.uid() or public.gx_can('verifications'));

-- one professional identity at a time: no second pending request, and engineer/notary cannot both be active
create or replace function public.gx_verif_exclusive() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.professional_verifications v
             where v.user_id = new.user_id and lower(coalesce(v.status,'pending')) = 'pending') then
    raise exception 'You already have a document waiting for review';
  end if;
  if exists (select 1 from public.professional_verifications v
             where v.user_id = new.user_id and lower(coalesce(v.status,'')) = 'approved' and v.profession is distinct from new.profession) then
    raise exception 'This account is already verified as a different profession';
  end if;
  return new;
end $$;
drop trigger if exists gx_verif_exclusive_trg on public.professional_verifications;
create trigger gx_verif_exclusive_trg before insert on public.professional_verifications
  for each row execute function public.gx_verif_exclusive();

-- private bucket for the documents (10 MB; PDF or images)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-docs', 'verification-docs', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp'];

drop policy if exists gx_vdocs_insert_own on storage.objects;
create policy gx_vdocs_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists gx_vdocs_select on storage.objects;
create policy gx_vdocs_select on storage.objects for select to authenticated
  using (bucket_id = 'verification-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.gx_can('verifications')));

-- review function: only created if you do not already have one
do $do$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'review_professional_verification') then
    execute $f$
      create function public.review_professional_verification(p_verification_id uuid, p_approve boolean, p_reason text default null)
      returns void language plpgsql security definer set search_path = public as $b$
      declare v public.professional_verifications%rowtype;
      begin
        if not public.gx_can('verifications') then raise exception 'Not allowed'; end if;
        select * into v from public.professional_verifications where id = p_verification_id;
        if not found then raise exception 'Request not found'; end if;
        update public.professional_verifications
           set status = case when p_approve then 'approved' else 'rejected' end,
               rejection_reason = case when p_approve then null else coalesce(p_reason, 'Document could not be accepted') end,
               reviewed_by = auth.uid(), reviewed_at = now()
         where id = p_verification_id;
        begin
          insert into public.notifications (user_id, title, message)
          values (v.user_id, case when p_approve then 'You are verified' else 'Verification not approved' end,
                  case when p_approve then 'Your ' || v.profession || ' document was approved. Add your public contact details to appear in the directory.'
                       else coalesce(p_reason, 'Your document could not be accepted. You can submit a clearer one.') end);
        exception when others then null;
        end;
      end $b$;
    $f$;
    execute 'revoke all on function public.review_professional_verification(uuid, boolean, text) from public, anon';
    execute 'grant execute on function public.review_professional_verification(uuid, boolean, text) to authenticated';
  end if;
end $do$;
