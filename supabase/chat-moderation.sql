-- GeoNEXA: admin moderation of the Engineers Group chat (cadastral.engineer_messages)
-- Run once in Supabase → SQL Editor. Safe to run again.

-- (admin check, with the optional authenticator-code rule from admin-mfa.sql)
create or replace function public.gx_is_admin()
returns boolean language plpgsql stable security definer set search_path = public as $$
declare r boolean := false; v boolean; ok boolean := true;
begin
  select (lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type','')) in ('admin','owner','superadmin','super_admin')
          or lower(coalesce(to_jsonb(p)->>'is_owner','false')) in ('true','t','1')
          or lower(coalesce(to_jsonb(p)->>'is_admin','false')) in ('true','t','1'))
    into r from public.profiles p where p.id = auth.uid();
  if not coalesce(r,false) then
    begin execute 'select public.is_admin()' into v; if coalesce(v,false) then r := true; end if; exception when others then null; end;
    if not coalesce(r,false) then begin execute 'select public.admin()' into v; if coalesce(v,false) then r := true; end if; exception when others then null; end; end if;
  end if;
  if not coalesce(r,false) then return false; end if;
  begin ok := public.gx_mfa_ok(); exception when undefined_function then ok := true; end;   -- code check (only when switched on)
  return ok;
end $$;

-- shows what the database sees for the logged-in account (used to explain "Admins only")
create or replace function public.gx_whoami()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('role', to_jsonb(p)->>'role', 'user_type', to_jsonb(p)->>'user_type',
           'is_owner', to_jsonb(p)->>'is_owner', 'is_admin', to_jsonb(p)->>'is_admin') from public.profiles p where p.id = auth.uid()),
         jsonb_build_object('note','no profile row for this login'))
$$;
grant execute on function public.gx_is_admin() to authenticated;
grant execute on function public.gx_whoami() to authenticated;

-- (safety net) if staff-access.sql has not been run yet, behave exactly like before: admins only
do $$ begin if to_regprocedure('public.gx_can(text)') is null then
  execute 'create function public.gx_can(p text) returns boolean language sql stable security definer set search_path = public as $f$ select public.gx_is_admin() $f$';
  execute 'grant execute on function public.gx_can(text) to authenticated';
end if; end $$;

create or replace function public.admin_list_group_messages(p_limit int default 200)
returns jsonb language plpgsql stable security definer set search_path = public, cadastral as $$
begin
  if not public.gx_can('chat') then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc)
    from (select id, sender_id, sender_name, message, is_announcement, created_at
          from cadastral.engineer_messages where recipient_id is null
          order by created_at desc limit greatest(1, least(p_limit, 500))) m), '[]'::jsonb);
end $$;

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

grant execute on function public.admin_list_group_messages(int) to authenticated;
grant execute on function public.admin_delete_group_message(uuid) to authenticated;
grant execute on function public.admin_set_group_announcement(uuid, boolean) to authenticated;
grant execute on function public.admin_post_group_announcement(text) to authenticated;
