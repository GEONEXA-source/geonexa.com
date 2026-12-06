-- Online status + "last seen" for chats. Run once in Supabase → SQL Editor. Safe to run again.
alter table public.profiles add column if not exists last_seen_at timestamptz;

create or replace function public.touch_last_seen()
returns void language sql security definer set search_path = public as $$
  update public.profiles set last_seen_at = now() where id = auth.uid()
$$;

-- Last-seen times, only for people you have chatted with or engineers, and never for anyone who switched it off in Settings.
create or replace function public.chat_last_seen(p_ids uuid[])
returns table(id uuid, last_seen_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.last_seen_at
  from public.profiles p
  where p.id = any(p_ids)
    and coalesce(to_jsonb(p) -> 'preferences' ->> 'show_online', 'true') <> 'false'
    and (public.gx_chat_role(p.id) in ('engineer','admin')
         or exists (select 1 from public.direct_messages m
                    where (m.sender_id = auth.uid() and m.recipient_id = p.id)
                       or (m.recipient_id = auth.uid() and m.sender_id = p.id)))
$$;

grant execute on function public.touch_last_seen() to authenticated;
grant execute on function public.chat_last_seen(uuid[]) to authenticated;
