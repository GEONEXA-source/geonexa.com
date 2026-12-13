-- GeoNEXA — Audit Log, part 2: also record verification decisions, service-request status changes, announcements and moderation.
-- Run once in the Supabase SQL Editor (safe to run again). Needs audit-log.sql first. Tables that do not exist yet are skipped.
-- New entries: verification_approved / verification_rejected · request_status_changed · announcement_sent · group_message_deleted /
--              group_message_pinned / group_message_unpinned / group_announcement_posted · community_message_deleted / community_message_pin_changed

-- the Audit Log filter now accepts several kinds at once, e.g. "group,community" (comma separated)
create or replace function public.admin_audit_list(p_limit int default 50, p_before timestamptz default null, p_q text default null, p_action text default null)
returns table (id bigint, at timestamptz, actor_email text, action text, target_type text, target text, target_label text, detail jsonb)
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(btrim(coalesce(p_q, '')), ''); pre text := nullif(btrim(coalesce(p_action, '')), '');
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return query
  select l.id, l.at, l.actor_email::text, l.action::text, l.target_type::text, l.target::text, l.target_label::text, l.detail
  from public.admin_audit_log l
  where (p_before is null or l.at < p_before)
    and (pre is null or exists (select 1 from unnest(string_to_array(pre, ',')) x where l.action like btrim(x) || '%'))
    and (q is null or l.actor_email ilike '%' || q || '%' or l.target_label ilike '%' || q || '%' or l.action ilike '%' || q || '%')
  order by l.at desc, l.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;
revoke all on function public.admin_audit_list(int, timestamptz, text, text) from public, anon;
grant execute on function public.admin_audit_list(int, timestamptz, text, text) to authenticated;

-- some system jobs (and the report tool's own notices) should not be logged as admin announcements
create or replace function public.gx_audit_skip() returns boolean language sql stable as $$ select coalesce(current_setting('gx.skip_audit', true), '') = '1' $$;

-- 1. engineer / notaire verification decisions
create or replace function public.gx_audit_verification() returns trigger language plpgsql security definer set search_path = public, auth as $$
declare em text; st text := lower(coalesce(new.status, '')); j jsonb := to_jsonb(new);
begin
  if st is distinct from lower(coalesce(old.status, '')) and st <> 'pending' and auth.uid() is not null then
    select email into em from auth.users where id = new.user_id;
    begin perform public.gx_audit('verification_' || case when st in ('approved', 'verified') then 'approved' when st = 'rejected' then 'rejected' else st end,
        'verification', new.id::text, coalesce(em, 'Unknown') || ' (' || coalesce(j->>'profession', 'professional') || ')',
        jsonb_strip_nulls(jsonb_build_object('profession', j->>'profession', 'reason', nullif(j->>'rejection_reason', ''))));
    exception when undefined_function then null; end;
  end if;
  return new;
end $$;
do $$ begin
  if to_regclass('public.professional_verifications') is not null then
    drop trigger if exists gx_audit_more_verif on public.professional_verifications;
    create trigger gx_audit_more_verif after update on public.professional_verifications for each row execute function public.gx_audit_verification();
  end if;
end $$;

-- 2. service requests: who moved a request to in progress / done / declined
create or replace function public.gx_audit_request() returns trigger language plpgsql security definer set search_path = public, auth as $$
begin
  if new.status is distinct from old.status and auth.uid() is not null then
    begin perform public.gx_audit('request_status_changed', 'service_request', new.id::text, coalesce(to_jsonb(new)->>'service', 'Service request'),
        jsonb_build_object('status', jsonb_build_object('from', old.status, 'to', new.status)));
    exception when undefined_function then null; end;
  end if;
  return new;
end $$;
do $$ begin
  if to_regclass('public.service_requests') is not null then
    drop trigger if exists gx_audit_more_req on public.service_requests;
    create trigger gx_audit_more_req after update on public.service_requests for each row execute function public.gx_audit_request();
  end if;
end $$;

-- 3. announcements sent to everyone / a group / chosen people (checked at the end of the transaction so the chosen audience is known)
create or replace function public.gx_audit_announcement() returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null or public.gx_audit_skip() then return null; end if;
  select to_jsonb(n) into r from public.notifications n where n.id = new.id;
  begin perform public.gx_audit('announcement_sent', 'announcement', new.id::text, coalesce(r->>'title', 'Announcement'),
      jsonb_strip_nulls(jsonb_build_object('audience', r->>'audience', 'people', case when r->>'audience' = 'specific' then jsonb_array_length(coalesce(r->'target_user_ids', '[]'::jsonb)) end)));
  exception when undefined_function then null; end;
  return null;
end $$;
do $$ begin
  if to_regclass('public.notifications') is not null then
    drop trigger if exists gx_audit_more_ann on public.notifications;
    create constraint trigger gx_audit_more_ann after insert on public.notifications deferrable initially deferred for each row execute function public.gx_audit_announcement();
  end if;
end $$;

-- 4. moderation of the community chat (an admin deleting or pinning someone else's post)
create or replace function public.gx_audit_community() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.gx_audit_skip() then return coalesce(new, old); end if;
  begin
    if tg_op = 'DELETE' then
      if old.sender_id is distinct from auth.uid() then
        perform public.gx_audit('community_message_deleted', 'community_message', old.id::text, 'Post by ' || coalesce(old.sender_name, 'a member'), jsonb_build_object('text', left(old.message, 200)));
      end if;
    elsif new.is_announcement is distinct from old.is_announcement then
      perform public.gx_audit('community_message_pin_changed', 'community_message', new.id::text, 'Post by ' || coalesce(new.sender_name, 'a member'),
        jsonb_build_object('pinned', new.is_announcement, 'text', left(new.message, 200)));
    end if;
  exception when undefined_function then null; end;
  return coalesce(new, old);
end $$;
do $$ begin
  if to_regclass('public.community_messages') is not null then
    drop trigger if exists gx_audit_more_cmd on public.community_messages;
    create trigger gx_audit_more_cmd after delete on public.community_messages for each row execute function public.gx_audit_community();
    drop trigger if exists gx_audit_more_cmu on public.community_messages;
    create trigger gx_audit_more_cmu after update of is_announcement on public.community_messages for each row execute function public.gx_audit_community();
  end if;
end $$;

-- 5. moderation of the Engineers group chat
create or replace function public.admin_delete_group_message(p_id uuid)
returns void language plpgsql security definer set search_path = public, cadastral as $$
declare m record;
begin
  if not public.gx_can('chat') then raise exception 'Not allowed'; end if;
  select sender_name, left(message, 200) as txt, is_announcement into m from cadastral.engineer_messages where id = p_id;
  delete from cadastral.engineer_messages where id = p_id;
  if found then
    begin perform public.gx_audit('group_message_deleted', 'chat_message', p_id::text, 'Message by ' || coalesce(m.sender_name, 'a member'), jsonb_build_object('text', m.txt, 'was_announcement', m.is_announcement));
    exception when undefined_function then null; end;
  end if;
end $$;

create or replace function public.admin_set_group_announcement(p_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public, cadastral as $$
declare m record;
begin
  if not public.gx_can('chat') then raise exception 'Not allowed'; end if;
  update cadastral.engineer_messages set is_announcement = p_on where id = p_id returning sender_name, left(message, 200) as txt into m;
  if found then
    begin perform public.gx_audit(case when p_on then 'group_message_pinned' else 'group_message_unpinned' end, 'chat_message', p_id::text, 'Message by ' || coalesce(m.sender_name, 'a member'), jsonb_build_object('text', m.txt));
    exception when undefined_function then null; end;
  end if;
end $$;

create or replace function public.admin_post_group_announcement(p_text text)
returns void language plpgsql security definer set search_path = public, cadastral as $$
declare nm text;
begin
  if not public.gx_can('chat') then raise exception 'Not allowed'; end if;
  select coalesce(to_jsonb(p)->>'full_name', 'GeoNEXA Team') into nm from public.profiles p where p.id = auth.uid();
  insert into cadastral.engineer_messages(sender_id, sender_name, recipient_id, message, is_announcement)
  values (auth.uid(), coalesce(nm, 'GeoNEXA Team'), null, btrim(p_text), true);
  begin perform public.gx_audit('group_announcement_posted', 'chat_message', null, 'Engineers group announcement', jsonb_build_object('text', left(btrim(p_text), 200)));
  exception when undefined_function then null; end;
end $$;
