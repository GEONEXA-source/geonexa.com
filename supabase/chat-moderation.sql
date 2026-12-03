-- GeoNEXA: admin moderation of the Engineers Group chat (cadastral.engineer_messages)
-- Run once in Supabase → SQL Editor. Safe to run again.

create or replace function public.gx_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type','')) = 'admin'
                   from public.profiles p where p.id = auth.uid()), false)
$$;

create or replace function public.admin_list_group_messages(p_limit int default 200)
returns jsonb language plpgsql stable security definer set search_path = public, cadastral as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc)
    from (select id, sender_id, sender_name, message, is_announcement, created_at
          from cadastral.engineer_messages where recipient_id is null
          order by created_at desc limit greatest(1, least(p_limit, 500))) m), '[]'::jsonb);
end $$;

create or replace function public.admin_delete_group_message(p_id uuid)
returns void language plpgsql security definer set search_path = public, cadastral as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  delete from cadastral.engineer_messages where id = p_id;
end $$;

create or replace function public.admin_set_group_announcement(p_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public, cadastral as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  update cadastral.engineer_messages set is_announcement = p_on where id = p_id;
end $$;

create or replace function public.admin_post_group_announcement(p_text text)
returns void language plpgsql security definer set search_path = public, cadastral as $$
declare nm text;
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  select coalesce(to_jsonb(p)->>'full_name', 'GeoNEXA Team') into nm from public.profiles p where p.id = auth.uid();
  insert into cadastral.engineer_messages(sender_id, sender_name, recipient_id, message, is_announcement)
  values (auth.uid(), coalesce(nm, 'GeoNEXA Team'), null, btrim(p_text), true);
end $$;

grant execute on function public.admin_list_group_messages(int) to authenticated;
grant execute on function public.admin_delete_group_message(uuid) to authenticated;
grant execute on function public.admin_set_group_announcement(uuid, boolean) to authenticated;
grant execute on function public.admin_post_group_announcement(text) to authenticated;
