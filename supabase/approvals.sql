-- GeoNEXA — Admin Approvals inbox: everything waiting for an admin, in one list, with a count for the sidebar.
-- Run once in the Supabase SQL Editor (safe to run again). Needs gx_is_admin(). Tables that do not exist yet are skipped.
-- Waiting = project submissions (pending) · engineer / notaire verifications (pending) · service requests (new).
-- Decisions still go through the existing functions (admin_project_decide, review_professional_verification, admin_set_request_status).

-- (safety net) if staff-access.sql has not been run yet, behave exactly like before: admins only
do $$ begin if to_regprocedure('public.gx_can(text)') is null then
  execute 'create function public.gx_can(p text) returns boolean language sql stable security definer set search_path = public as $f$ select public.gx_is_admin() $f$';
  execute 'grant execute on function public.gx_can(text) to authenticated';
end if; end $$;

create or replace function public.gx_approvals_sql() returns text language plpgsql stable as $$
declare parts text[] := '{}';
begin
  if to_regclass('public.project_submissions') is not null then
    parts := array_append(parts, $q$
      select 'project'::text kind, s.id::text id, s.user_id, s.title::text title,
             concat_ws(' · ', s.category, s.file_name)::text detail, s.description::text message, null::text contact,
             s.file_path::text file, 'project-files'::text bucket, s.created_at
      from public.project_submissions s where s.status = 'pending' and public.gx_can('projects') $q$::text);
  end if;
  if to_regclass('public.professional_verifications') is not null then
    parts := array_append(parts, $q$
      select 'verification'::text, v.id::text, v.user_id,
             ('Wants to be verified as ' || coalesce(v.profession, 'professional'))::text, v.profession::text, null::text, null::text,
             v.document_url::text, 'verification-docs'::text, v.created_at
      from public.professional_verifications v where lower(coalesce(v.status, 'pending')) = 'pending' and public.gx_can('verifications') $q$::text);
  end if;
  if to_regclass('public.service_requests') is not null then
    parts := array_append(parts, $q$
      select 'request'::text, r.id::text, r.user_id, r.service::text, null::text, r.message::text, r.contact::text,
             null::text, null::text, r.created_at
      from public.service_requests r where r.status = 'new' and public.gx_can('requests') $q$::text);
  end if;
  if array_length(parts, 1) is null then
    return 'select null::text kind, null::text id, null::uuid user_id, null::text title, null::text detail, null::text message, null::text contact, null::text file, null::text bucket, null::timestamptz created_at where false';
  end if;
  return array_to_string(parts, ' union all ');
end $$;
revoke all on function public.gx_approvals_sql() from public, anon, authenticated;

-- the waiting list, oldest first (the one waiting longest is on top). p_kind: project | verification | request
create or replace function public.admin_approvals_list(p_kind text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  if not public.gx_can('inbox') then raise exception 'Admins only'; end if;
  execute 'select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at asc), ''[]''::jsonb) from (
      select a.*, coalesce(pr.full_name, pr.email, ''Unknown'')::text as who, pr.email::text as email
      from (' || public.gx_approvals_sql() || ') a left join public.profiles pr on pr.id = a.user_id
      where $1 is null or a.kind = $1 order by a.created_at asc limit 200) r'
  into res using nullif(p_kind, '');
  return res;
end $$;
revoke all on function public.admin_approvals_list(text) from public, anon;
grant execute on function public.admin_approvals_list(text) to authenticated;

-- the numbers for the sidebar badge and the page chips
create or replace function public.admin_approvals_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  if not public.gx_can('inbox') then raise exception 'Admins only'; end if;
  execute 'select jsonb_build_object(
      ''projects'',      count(*) filter (where kind = ''project''),
      ''verifications'', count(*) filter (where kind = ''verification''),
      ''requests'',      count(*) filter (where kind = ''request''),
      ''total'',         count(*)) from (' || public.gx_approvals_sql() || ') a'
  into res;
  return res;
end $$;
revoke all on function public.admin_approvals_counts() from public, anon;
grant execute on function public.admin_approvals_counts() to authenticated;
