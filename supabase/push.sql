-- GeoNEXA — phone push notifications. Run once in the Supabase SQL Editor AFTER deploying the send-push function (see steps in chat).
-- 1) Replace REPLACE_WITH_YOUR_CRON_SECRET below with the same CRON_SECRET you set in Supabase secrets. Do not paste it anywhere else.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique, p256dh text not null, auth text not null,
  created_at timestamptz not null default now());
create index if not exists push_sub_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;          -- only through the functions below

create or replace function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into public.push_subscriptions(user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
create or replace function public.remove_push_sub(p_endpoint text) returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where user_id = auth.uid() and endpoint = p_endpoint; $$;
revoke all on function public.save_push_sub(text,text,text), public.remove_push_sub(text) from public, anon;
grant execute on function public.save_push_sub(text,text,text), public.remove_push_sub(text) to authenticated;

create extension if not exists pg_net;
create or replace function public.gx_push_on_notification() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.audience in ('specific','all') then
    perform net.http_post(
      url := 'https://ogwckglzluhjwmucrodb.supabase.co/functions/v1/send-push',
      headers := jsonb_build_object('Content-Type','application/json','x-cron-secret','REPLACE_WITH_YOUR_CRON_SECRET'),
      body := jsonb_build_object('id', new.id));
  end if;
  return new;
exception when others then return new;   -- a push problem must never block a notification
end $$;
drop trigger if exists gx_push_on_notification_t on public.notifications;
create trigger gx_push_on_notification_t after insert on public.notifications for each row execute function public.gx_push_on_notification();
