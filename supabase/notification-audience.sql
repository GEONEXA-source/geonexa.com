-- GeoNEXA: choose who receives an announcement
-- (everyone / real users / engineers / notaries / specific people)
-- Run once in Supabase → SQL Editor. Safe to run again.

alter table public.notifications add column if not exists audience text not null default 'all';
alter table public.notifications add column if not exists target_user_ids uuid[];

-- Which group is this person in?
create or replace function public.gx_audience_group(p_uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when r in ('engineer','surveyor') then 'engineer'
    when r in ('notary','notaire') then 'notary'
    when r = 'admin' then 'admin'
    else 'user' end
  from (select lower(coalesce(to_jsonb(p) ->> 'role', to_jsonb(p) ->> 'user_type', '')) as r
        from public.profiles p where p.id = p_uid) x
$$;

-- Each person only sees announcements meant for them (admins see all)
alter table public.notifications enable row level security;
do $$ declare pol record; begin
  for pol in select policyname from pg_policies
             where schemaname='public' and tablename='notifications' and cmd in ('SELECT','ALL')
  loop execute format('drop policy %I on public.notifications', pol.policyname); end loop;
end $$;

create policy "notifications_read_own_audience" on public.notifications for select to authenticated using (
  coalesce(audience,'all') = 'all'
  or audience = public.gx_audience_group(auth.uid())
  or (audience = 'specific' and auth.uid() = any(target_user_ids))
  or public.gx_audience_group(auth.uid()) = 'admin'
);

-- Send to a chosen audience. Uses your existing admin_broadcast_notification
-- (so expiry etc. behave the same) and then tags that new row with the audience.
create or replace function public.admin_send_notification(
  p_title text, p_body text, p_duration_hours int, p_audience text, p_user_ids uuid[] default null
) returns void language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if public.gx_audience_group(auth.uid()) <> 'admin' then raise exception 'Admins only'; end if;
  if p_audience not in ('all','user','engineer','notary','specific') then raise exception 'Unknown audience %', p_audience; end if;
  if p_audience = 'specific' and coalesce(array_length(p_user_ids,1),0) = 0 then raise exception 'Choose at least one person'; end if;

  perform public.admin_broadcast_notification(p_title, p_body, p_duration_hours);

  select id into new_id from public.notifications order by created_at desc limit 1;
  update public.notifications
     set audience = p_audience,
         target_user_ids = case when p_audience = 'specific' then p_user_ids else null end
   where id = new_id;
end $$;

grant execute on function public.admin_send_notification(text,text,int,text,uuid[]) to authenticated;
