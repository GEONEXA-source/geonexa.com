-- GeoNEXA — payment receipts and subscription expiry reminders.
-- Run once in the Supabase SQL Editor (safe to run again). Needs payments-admin.sql first (it merges class, project and subscription payments).
-- 1) Every successful payment gets a receipt number (GX-YYMM-000123), an in-app notification and an email.
-- 2) Subscribers get a notification and an email 7 days and 1 day before their subscription ends.
-- Emails are sent by the billing-notify function (see billing-notify.sql for the schedule). Users see their receipts on Receipts (receipts.html).

create sequence if not exists public.receipt_seq;
create table if not exists public.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  kind text not null, ref text not null,
  user_id uuid not null, label text, amount numeric, currency text default 'RWF', via text,
  paid_at timestamptz, created_at timestamptz not null default now(), emailed_at timestamptz,
  unique (kind, ref)
);
create index if not exists payment_receipts_user_idx on public.payment_receipts (user_id, paid_at desc);
alter table public.payment_receipts enable row level security;
drop policy if exists receipts_read_own on public.payment_receipts;
create policy receipts_read_own on public.payment_receipts for select to authenticated using (user_id = auth.uid());
revoke all on public.payment_receipts from anon; revoke insert, update, delete on public.payment_receipts from authenticated;

create table if not exists public.subscription_reminders (
  user_id uuid not null, expires_at timestamptz not null, stage int not null,   -- 7 = about a week left, 1 = about a day left
  created_at timestamptz not null default now(), emailed_at timestamptz,
  primary key (user_id, expires_at, stage)
);
alter table public.subscription_reminders enable row level security;   -- server only
revoke all on public.subscription_reminders from anon, authenticated;

-- one place that says what to show for "kind" in words
create or replace function public.gx_kind_word(k text) returns text language sql immutable as $$
  select case k when 'class' then 'Online class' when 'project' then 'Project upload fee' when 'subscription' then 'Subscription' else 'Payment' end $$;

-- make receipts (and the in-app notice) for payments that do not have one yet. p_user = only that person (null = everyone)
create or replace function public.gx_issue_receipts(p_user uuid default null) returns int language plpgsql security definer set search_path = public as $$
declare n int; r record;
begin
  if to_regprocedure('public.gx_payments_cte()') is null then return 0; end if;
  perform set_config('gx.skip_audit', '1', true);
  n := 0;
  for r in execute public.gx_payments_cte() || ' select kind, ref, user_id, label, amount, currency, via, coalesce(confirmed_at, created_at) as paid_at from t
        where status = ''successful'' and user_id is not null and ref is not null and amount is not null and amount > 0 and ($1 is null or user_id = $1)
          and coalesce(confirmed_at, created_at) > now() - interval ''400 days''
          and not exists (select 1 from public.payment_receipts x where x.kind = t.kind and x.ref = t.ref)
        order by coalesce(confirmed_at, created_at) limit 500' using p_user
  loop
    declare rno text := 'GX-' || to_char(coalesce(r.paid_at, now()), 'YYMM') || '-' || lpad(nextval('public.receipt_seq')::text, 6, '0'); begin
      insert into public.payment_receipts(receipt_no, kind, ref, user_id, label, amount, currency, via, paid_at)
      values (rno, r.kind, r.ref, r.user_id, r.label, r.amount, coalesce(r.currency, 'RWF'), nullif(r.via, ''), r.paid_at) on conflict (kind, ref) do nothing;
      if found then
        n := n + 1;
        begin
          insert into public.notifications(title, body, audience, target_user_ids, expires_at)
          values ('Payment received', 'We received ' || to_char(r.amount, 'FM999G999G990') || ' ' || coalesce(r.currency, 'RWF') || ' for ' || coalesce(r.label, public.gx_kind_word(r.kind)) || '. Receipt ' || rno || ' is in Receipts.', 'specific', array[r.user_id], now() + interval '30 days');
        exception when others then null; end;
      end if;
    end;
  end loop;
  return n;
end $$;
revoke all on function public.gx_issue_receipts(uuid) from public, anon, authenticated;

-- what a signed-in person sees: their own receipts (new ones are created on the spot)
create or replace function public.my_receipts() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform public.gx_issue_receipts(auth.uid());
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'receipt_no', r.receipt_no, 'kind', r.kind, 'ref', r.ref, 'label', coalesce(r.label, public.gx_kind_word(r.kind)),
      'amount', r.amount, 'currency', r.currency, 'via', r.via, 'paid_at', r.paid_at,
      'name', coalesce(p.full_name, p.email, ''), 'email', coalesce(p.email, '')) order by r.paid_at desc nulls last)
    from public.payment_receipts r left join public.profiles p on p.id = r.user_id where r.user_id = auth.uid()), '[]'::jsonb);
end $$;
revoke all on function public.my_receipts() from public, anon; grant execute on function public.my_receipts() to authenticated;

-- reminders: about a week and about a day before the end date (each sent once per end date)
create or replace function public.gx_issue_expiry_reminders() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r record; st int; days int;
begin
  perform set_config('gx.skip_audit', '1', true);
  for r in select p.id, p.subscription_expires_at as exp from public.profiles p
            where coalesce(p.is_subscribed, false) and p.subscription_expires_at > now() and p.subscription_expires_at <= now() + interval '7 days'
  loop
    st := case when r.exp <= now() + interval '1 day' then 1 else 7 end;
    insert into public.subscription_reminders(user_id, expires_at, stage) values (r.id, r.exp, st) on conflict do nothing;
    if found then
      n := n + 1; days := greatest(1, ceil(extract(epoch from (r.exp - now())) / 86400)::int);
      begin
        insert into public.notifications(title, body, audience, target_user_ids, expires_at)
        values (case when st = 1 then 'Your subscription ends tomorrow' else 'Your subscription ends soon' end,
                'Your GeoNEXA subscription ends on ' || to_char(r.exp at time zone 'Africa/Kigali', 'DD Mon YYYY') || ' (' || case when days = 1 then 'in about a day' else 'in ' || days || ' days' end || '). Renew from Subscription to keep your access.',
                'specific', array[r.id], r.exp);
      exception when others then null; end;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.gx_issue_expiry_reminders() from public, anon, authenticated;

-- for the email function (service role only): the emails still to send
create or replace function public.gx_billing_pending() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.gx_issue_receipts(null); perform public.gx_issue_expiry_reminders();
  return jsonb_build_object(
    'receipts', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'receipt_no', r.receipt_no, 'label', coalesce(r.label, public.gx_kind_word(r.kind)), 'kind', r.kind, 'ref', r.ref, 'amount', r.amount,
        'currency', r.currency, 'via', r.via, 'paid_at', r.paid_at, 'name', coalesce(p.full_name, ''), 'email', p.email))
      from public.payment_receipts r join public.profiles p on p.id = r.user_id
      where r.emailed_at is null and r.created_at > now() - interval '3 days' and coalesce(p.email, '') <> ''), '[]'::jsonb),
    'reminders', coalesce((select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'expires_at', s.expires_at, 'stage', s.stage, 'name', coalesce(p.full_name, ''), 'email', p.email))
      from public.subscription_reminders s join public.profiles p on p.id = s.user_id
      where s.emailed_at is null and s.expires_at > now() and coalesce(p.email, '') <> ''), '[]'::jsonb));
end $$;
create or replace function public.gx_billing_mark(p_receipts uuid[], p_reminders jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  update public.payment_receipts set emailed_at = now() where id = any(coalesce(p_receipts, '{}'));
  update public.subscription_reminders s set emailed_at = now()
   where exists (select 1 from jsonb_array_elements(coalesce(p_reminders, '[]'::jsonb)) j where (j->>'user_id')::uuid = s.user_id and (j->>'expires_at')::timestamptz = s.expires_at and (j->>'stage')::int = s.stage);
  -- anything that can no longer be emailed (no address, too old) is closed so it does not pile up
  update public.payment_receipts set emailed_at = now() where emailed_at is null and created_at <= now() - interval '3 days';
end $$;
revoke all on function public.gx_billing_pending(), public.gx_billing_mark(uuid[], jsonb) from public, anon, authenticated;
grant execute on function public.gx_billing_pending(), public.gx_billing_mark(uuid[], jsonb) to service_role;
