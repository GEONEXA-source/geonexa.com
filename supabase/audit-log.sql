-- GeoNEXA — Admin audit log: who changed what, and when. Run once in the Supabase SQL Editor (safe to run again).
-- Needs gx_is_admin() (already there). Tables that do not exist yet are skipped; run this again after adding them.
-- Records: role / account-status / subscription changes, account deletion, maintenance mode, function ON/OFF, test accounts, project decisions, class status changes.

create table if not exists public.admin_audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  action text not null,
  target_type text,
  target text,
  target_label text,
  detail jsonb not null default '{}'::jsonb
);
create index if not exists admin_audit_at_idx on public.admin_audit_log (at desc);
create index if not exists admin_audit_action_idx on public.admin_audit_log (action, at desc);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from anon, authenticated;   -- nobody reads or edits it directly; only the admin function below reads it

-- write one line (called by the triggers; never raises, so it can never block the real change)
create or replace function public.gx_audit(p_action text, p_type text, p_target text, p_label text, p_detail jsonb)
returns void language plpgsql security definer set search_path = public, auth as $$
declare a uuid := auth.uid(); em text;
begin
  begin
    if a is not null then select email into em from auth.users where id = a; end if;
    insert into public.admin_audit_log(actor_id, actor_email, action, target_type, target, target_label, detail)
    values (a, coalesce(em, case when a is null then 'system / SQL editor' end), p_action, p_type, p_target, p_label, coalesce(p_detail, '{}'::jsonb));
  exception when others then null;
  end;
end $$;
revoke all on function public.gx_audit(text, text, text, text, jsonb) from public, anon, authenticated;

-- what changed between two rows (only the fields in the allow-list pattern)
create or replace function public.gx_audit_diff(o jsonb, n jsonb, pattern text) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('from', o->k, 'to', n->k)), '{}'::jsonb)
  from jsonb_object_keys(n) k where k ~ pattern and (o->k) is distinct from (n->k)
$$;

-- profiles: role, status, plan and similar (not names, avatars or last-seen)
create or replace function public.gx_audit_profiles() returns trigger language plpgsql security definer set search_path = public as $$
declare d jsonb; lbl text; act text;
begin
  d := public.gx_audit_diff(to_jsonb(old), to_jsonb(new), '^(role|user_type|is_active|is_subscribed|is_owner|is_admin|is_banned|is_deactivated|is_verified|active|status|banned|suspended|deactivated.*|premium.*|plan.*|subscription.*|verified.*)$');
  if d = '{}'::jsonb then return new; end if;
  lbl := coalesce(to_jsonb(new)->>'full_name', to_jsonb(new)->>'name', to_jsonb(new)->>'email', new.id::text);
  act := case when d ? 'role' or d ? 'user_type' or d ? 'is_owner' or d ? 'is_admin' then 'role_changed'
              when d ? 'is_subscribed' or d ? 'subscription_expires_at' then 'subscription_changed'
              else 'account_changed' end;
  perform public.gx_audit(act, 'user', new.id::text, lbl, d);
  return new;
end $$;

-- account deleted (the admin panel's Delete button removes the profile through a cascade)
create or replace function public.gx_audit_profile_deleted() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.gx_audit('account_deleted', 'user', old.id::text,
    coalesce(to_jsonb(old)->>'full_name', to_jsonb(old)->>'name', to_jsonb(old)->>'email', old.id::text),
    jsonb_build_object('role', to_jsonb(old)->>'role'));
  return old;
end $$;

-- maintenance mode switched
create or replace function public.gx_audit_site() returns trigger language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  d := public.gx_audit_diff(to_jsonb(old), to_jsonb(new), '^(maintenance_mode|maintenance_message)$');
  if d <> '{}'::jsonb then perform public.gx_audit('maintenance_changed', 'site', 'site_settings', 'Maintenance mode', d); end if;
  return new;
end $$;

-- function ON/OFF
create or replace function public.gx_audit_flags() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.enabled is distinct from new.enabled and new.key !~ '_hidden$' then
    perform public.gx_audit('function_toggled', 'function', new.key, coalesce(new.label, new.key), jsonb_build_object('enabled', jsonb_build_object('from', old.enabled, 'to', new.enabled)));
  elsif tg_op = 'UPDATE' and old.enabled is distinct from new.enabled then
    perform public.gx_audit('function_hidden_changed', 'function', replace(new.key, '_hidden', ''), new.key, jsonb_build_object('hidden', jsonb_build_object('from', old.enabled, 'to', new.enabled)));
  end if;
  return new;
end $$;

-- test accounts added / removed
create or replace function public.gx_audit_testers() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; lbl text;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select coalesce(p.full_name, u.email, r.user_id::text) into lbl
    from auth.users u left join public.profiles p on p.id = u.id where u.id = r.user_id;
  perform public.gx_audit(case when tg_op = 'DELETE' then 'tester_removed' else 'tester_added' end, 'function', r.feature_key, coalesce(lbl, r.user_id::text), jsonb_build_object('user_id', r.user_id));
  return r;
end $$;

-- project approved / rejected
create or replace function public.gx_audit_projects() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status is distinct from new.status and new.status in ('approved', 'rejected') then
    perform public.gx_audit('project_' || new.status, 'project', new.id::text, new.title,
      jsonb_build_object('note', new.admin_note, 'owner', new.user_id));
  end if;
  return new;
end $$;

-- online class cancelled / ended / made live
create or replace function public.gx_audit_classes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status is distinct from new.status then
    perform public.gx_audit('class_' || new.status, 'class', new.id::text, new.title, jsonb_build_object('status', jsonb_build_object('from', old.status, 'to', new.status)));
  end if;
  return new;
end $$;

-- attach the triggers to the tables that exist
do $$ begin
  if to_regclass('public.profiles') is not null then
    drop trigger if exists gx_audit_t on public.profiles;
    create trigger gx_audit_t after update on public.profiles for each row execute function public.gx_audit_profiles();
  end if;
  if to_regclass('public.profiles') is not null then
    drop trigger if exists gx_audit_del on public.profiles;
    create trigger gx_audit_del after delete on public.profiles for each row execute function public.gx_audit_profile_deleted();
  end if;
  if to_regclass('public.site_settings') is not null then
    drop trigger if exists gx_audit_t on public.site_settings;
    create trigger gx_audit_t after update on public.site_settings for each row execute function public.gx_audit_site();
  end if;
  if to_regclass('public.feature_flags') is not null then
    drop trigger if exists gx_audit_t on public.feature_flags;
    create trigger gx_audit_t after update on public.feature_flags for each row execute function public.gx_audit_flags();
  end if;
  if to_regclass('public.feature_testers') is not null then
    drop trigger if exists gx_audit_t on public.feature_testers;
    create trigger gx_audit_t after insert or delete on public.feature_testers for each row execute function public.gx_audit_testers();
  end if;
  if to_regclass('public.project_submissions') is not null then
    drop trigger if exists gx_audit_t on public.project_submissions;
    create trigger gx_audit_t after update on public.project_submissions for each row execute function public.gx_audit_projects();
  end if;
  if to_regclass('public.training_classes') is not null then
    drop trigger if exists gx_audit_t on public.training_classes;
    create trigger gx_audit_t after update on public.training_classes for each row execute function public.gx_audit_classes();
  end if;
end $$;

-- admin: read the log (newest first, with search and an action filter; pass the last "at" you have as p_before for the next page)
create or replace function public.admin_audit_list(p_limit int default 50, p_before timestamptz default null, p_q text default null, p_action text default null)
returns table (id bigint, at timestamptz, actor_email text, action text, target_type text, target text, target_label text, detail jsonb)
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return query
  select l.id, l.at, l.actor_email::text, l.action::text, l.target_type::text, l.target::text, l.target_label::text, l.detail
  from public.admin_audit_log l
  where (p_before is null or l.at < p_before)
    and (p_action is null or l.action like p_action || '%')
    and (q is null or l.actor_email ilike '%' || q || '%' or l.target_label ilike '%' || q || '%' or l.action ilike '%' || q || '%')
  order by l.at desc, l.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;
revoke all on function public.admin_audit_list(int, timestamptz, text, text) from public, anon;
grant execute on function public.admin_audit_list(int, timestamptz, text, text) to authenticated;
