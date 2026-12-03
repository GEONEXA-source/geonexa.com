-- GeoNEXA: private chats (engineer <-> engineer, client <-> engineer)
-- The engineers' GROUP room keeps using cadastral.engineer_messages.
-- Run once in Supabase → SQL Editor. Safe to run again.

create or replace function public.gx_chat_role(p_uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when r in ('engineer','surveyor') then 'engineer'
    when r in ('notary','notaire') then 'notary'
    when r = 'admin' then 'admin'
    else 'user' end
  from (select lower(coalesce(to_jsonb(p) ->> 'role', to_jsonb(p) ->> 'user_type', '')) as r
        from public.profiles p where p.id = p_uid) x
$$;

create table if not exists public.direct_messages(
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists dm_recipient_unread on public.direct_messages(recipient_id, read_at);
create index if not exists dm_pair_time on public.direct_messages(sender_id, recipient_id, created_at desc);

-- WhatsApp-style extras (forwarded label, delete for me / for everyone)
alter table public.direct_messages add column if not exists forwarded boolean not null default false;
alter table public.direct_messages add column if not exists deleted_for_all boolean not null default false;
alter table public.direct_messages add column if not exists hidden_by uuid[] not null default '{}';

alter table public.direct_messages enable row level security;
drop policy if exists "dm_read_own" on public.direct_messages;
drop policy if exists "dm_send" on public.direct_messages;

-- You can only read chats you are part of
create policy "dm_read_own" on public.direct_messages for select to authenticated
  using (auth.uid() in (sender_id, recipient_id));

-- You can only send as yourself; clients may only write to engineers
create policy "dm_send" on public.direct_messages for insert to authenticated
  with check (
    sender_id = auth.uid() and recipient_id <> auth.uid()
    and (public.gx_chat_role(auth.uid()) in ('engineer','admin')
         or public.gx_chat_role(recipient_id) in ('engineer','admin'))
  );

-- Live updates
do $$ begin
  alter publication supabase_realtime add table public.direct_messages;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- Engineers a client (or another engineer) can start a chat with
create or replace function public.get_chat_engineers()
returns table(id uuid, full_name text, avatar_url text, district text, sector text)
language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce(to_jsonb(p) ->> 'full_name', 'Engineer'),
         to_jsonb(p) ->> 'avatar_url',
         to_jsonb(p) ->> 'district',
         to_jsonb(p) ->> 'sector'
  from public.profiles p
  where public.gx_chat_role(p.id) = 'engineer' and p.id <> auth.uid()
  order by 2
$$;

-- The conversation list (one row per person you've chatted with)
create or replace function public.my_conversations()
returns table(user_id uuid, full_name text, avatar_url text, role_group text,
              last_message text, last_at timestamptz, last_from_me boolean, unread int)
language sql stable security definer set search_path = public as $$
  with m as (
    select case when sender_id = auth.uid() then recipient_id else sender_id end as other,
           case when deleted_for_all then '🚫 This message was deleted' else message end as message,
           created_at, sender_id, recipient_id, read_at
    from public.direct_messages
    where auth.uid() in (sender_id, recipient_id) and not (auth.uid() = any(hidden_by))
  ),
  last as (select distinct on (other) other, message, created_at, sender_id from m order by other, created_at desc),
  un as (select other, count(*)::int c from m where recipient_id = auth.uid() and read_at is null group by other)
  select l.other,
         coalesce(to_jsonb(p) ->> 'full_name', 'User'),
         to_jsonb(p) ->> 'avatar_url',
         public.gx_chat_role(l.other),
         l.message, l.created_at, (l.sender_id = auth.uid()), coalesce(u.c, 0)
  from last l
  left join public.profiles p on p.id = l.other
  left join un u on u.other = l.other
  order by l.created_at desc
$$;

create or replace function public.mark_conversation_read(p_other uuid)
returns void language sql security definer set search_path = public as $$
  update public.direct_messages set read_at = now()
  where recipient_id = auth.uid() and sender_id = p_other and read_at is null
$$;

-- Delete for me: hides the message only for you
create or replace function public.delete_message_for_me(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.direct_messages set hidden_by = array_append(hidden_by, auth.uid())
  where id = p_id and auth.uid() in (sender_id, recipient_id) and not (auth.uid() = any(hidden_by))
$$;

-- Delete for everyone: only the sender, text is wiped
create or replace function public.delete_message_for_everyone(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.direct_messages set deleted_for_all = true, message = '🚫'
  where id = p_id and sender_id = auth.uid()
$$;

grant execute on function public.delete_message_for_me(uuid) to authenticated;
grant execute on function public.delete_message_for_everyone(uuid) to authenticated;
grant execute on function public.get_chat_engineers() to authenticated;
grant execute on function public.my_conversations() to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;
