-- GeoNEXA — Admin Payments page: every payment (classes, project fee, subscriptions) with status, and the ones that need attention.
-- Run once in the Supabase SQL Editor (safe to run again). Needs gx_is_admin(). Tables that do not exist yet are skipped.
-- Problems flagged: Failed · Stuck pending (waiting over 15 minutes) · Paid, no seat (class paid but learner not enrolled)
--                   · Paid, not subscribed (latest subscription payment is paid but the account is not subscribed)

-- (safety net) if staff-access.sql has not been run yet, behave exactly like before: admins only
do $$ begin if to_regprocedure('public.gx_can(text)') is null then
  execute 'create function public.gx_can(p text) returns boolean language sql stable security definer set search_path = public as $f$ select public.gx_is_admin() $f$';
  execute 'grant execute on function public.gx_can(text) to authenticated';
end if; end $$;

-- builds the "with base as (...), t as (...)" part that merges the payment tables (never callable from the browser)
create or replace function public.gx_payments_cte() returns text language plpgsql stable as $$
declare parts text[] := '{}'; base text; has_enr boolean := to_regclass('public.class_enrollments') is not null;
begin
  if to_regclass('public.class_payments') is not null then
    parts := array_append(parts, $q$
      select 'class'::text kind, p.tx_ref::text ref, p.user_id, coalesce(c.title, 'Class')::text label, p.amount::numeric amount,
             coalesce(p.currency,'RWF')::text currency, coalesce(p.network,'')::text via, p.status::text status,
             p.created_at, p.confirmed_at, p.class_id::text extra
      from public.class_payments p left join public.training_classes c on c.id = p.class_id $q$::text);
  end if;
  if to_regclass('public.project_payments') is not null then
    parts := array_append(parts, $q$
      select 'project'::text, p.tx_ref::text, p.user_id, coalesce(s.title, 'Project fee')::text, p.amount::numeric,
             coalesce(p.currency,'RWF')::text, coalesce(p.network,'')::text, p.status::text, p.created_at, p.confirmed_at, null::text
      from public.project_payments p left join public.project_submissions s on s.tx_ref = p.tx_ref $q$::text);
  end if;
  if to_regclass('cadastral.payments') is not null then
    parts := array_append(parts, $q$
      select 'subscription'::text, (x.j->>'id')::text, nullif(x.j->>'user_id','')::uuid,
             concat_ws(' · ', x.j->>'plan', x.j->>'billing_cycle')::text, nullif(x.j->>'amount','')::numeric,
             coalesce(x.j->>'currency','RWF')::text, coalesce(x.j->>'provider','')::text,
             (case when lower(coalesce(x.j->>'status','')) in ('successful','success','paid','completed','succeeded','active') then 'successful'
                   when lower(coalesce(x.j->>'status','')) in ('failed','cancelled','canceled','error','expired','declined') then 'failed'
                   else 'pending' end)::text,
             nullif(x.j->>'created_at','')::timestamptz,
             coalesce(nullif(x.j->>'paid_at',''), nullif(x.j->>'confirmed_at',''), nullif(x.j->>'updated_at',''))::timestamptz, null::text
      from cadastral.payments p cross join lateral (select to_jsonb(p) j) x $q$::text);
  end if;
  if array_length(parts, 1) is null then
    base := 'select null::text kind, null::text ref, null::uuid user_id, null::text label, null::numeric amount, null::text currency, null::text via, null::text status, null::timestamptz created_at, null::timestamptz confirmed_at, null::text extra where false';
  else
    base := array_to_string(parts, ' union all ');
  end if;
  return 'with base as (' || base || '), t as (
    select b.*, coalesce(pr.full_name, pr.email, ''Unknown'')::text as name, pr.email::text as email,
      (case
        when b.status = ''failed'' then ''Failed''
        when b.status = ''pending'' and b.created_at < now() - interval ''15 minutes'' then ''Stuck pending''
        when ' || case when has_enr then 'b.status = ''successful'' and b.kind = ''class''
             and not exists (select 1 from public.class_enrollments e where e.class_id::text = b.extra and e.user_id = b.user_id) then ''Paid, no seat''
        when ' else '' end || 'b.status = ''successful'' and b.kind = ''subscription'' and not coalesce(pr.is_subscribed, false)
             and not exists (select 1 from base b2 where b2.kind = ''subscription'' and b2.user_id = b.user_id and b2.status = ''successful'' and b2.created_at > b.created_at) then ''Paid, not subscribed''
       end)::text as problem
    from base b left join public.profiles pr on pr.id = b.user_id)';
end $$;
revoke all on function public.gx_payments_cte() from public, anon, authenticated;

-- the list (newest first). p_kind: class | project | subscription · p_status: successful | pending | failed · p_problem: only those needing attention
create or replace function public.admin_payments_list(p_limit int default 50, p_before timestamptz default null, p_kind text default null,
  p_status text default null, p_q text default null, p_problem boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  if not public.gx_can('payments') then raise exception 'Admins only'; end if;
  execute public.gx_payments_cte() || ' select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), ''[]''::jsonb) from (
      select * from t
      where ($1 is null or created_at < $1) and ($2 is null or kind = $2) and ($3 is null or status = $3)
        and (not $4 or problem is not null)
        and ($5 is null or coalesce(name,'''') ilike ''%'' || $5 || ''%'' or coalesce(email,'''') ilike ''%'' || $5 || ''%''
             or coalesce(ref,'''') ilike ''%'' || $5 || ''%'' or coalesce(label,'''') ilike ''%'' || $5 || ''%'')
      order by created_at desc nulls last limit least(greatest(coalesce($6, 50), 1), 200)) r'
  into res using p_before, nullif(p_kind,''), nullif(p_status,''), coalesce(p_problem, false), nullif(trim(p_q),''), p_limit;
  return res;
end $$;
revoke all on function public.admin_payments_list(int, timestamptz, text, text, text, boolean) from public, anon;
grant execute on function public.admin_payments_list(int, timestamptz, text, text, text, boolean) to authenticated;

-- the numbers at the top: money received (paid only), and what needs attention
create or replace function public.admin_payments_summary()
returns jsonb language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  if not public.gx_can('payments') then raise exception 'Admins only'; end if;
  execute public.gx_payments_cte() || ' select jsonb_build_object(
      ''received_total'',  coalesce(sum(amount) filter (where status = ''successful''), 0),
      ''received_30d'',    coalesce(sum(amount) filter (where status = ''successful'' and created_at > now() - interval ''30 days''), 0),
      ''class'',           coalesce(sum(amount) filter (where status = ''successful'' and kind = ''class''), 0),
      ''project'',         coalesce(sum(amount) filter (where status = ''successful'' and kind = ''project''), 0),
      ''subscription'',    coalesce(sum(amount) filter (where status = ''successful'' and kind = ''subscription''), 0),
      ''pending'',         count(*) filter (where status = ''pending''),
      ''failed'',          count(*) filter (where status = ''failed''),
      ''problems'',        count(*) filter (where problem is not null),
      ''no_access'',       count(*) filter (where problem in (''Paid, no seat'', ''Paid, not subscribed'')),
      ''count'',           count(*)) from t' into res;
  return res;
end $$;
revoke all on function public.admin_payments_summary() from public, anon;
grant execute on function public.admin_payments_summary() to authenticated;

-- Fix "Paid, no seat": the learner paid for a class but has no place. Gives the seat (admin only, recorded in the audit log).
create or replace function public.admin_payment_fix_class(p_tx text)
returns text language plpgsql security definer set search_path = public as $$
declare p class_payments; ok boolean;
begin
  if not public.gx_can('payments') then raise exception 'Admins only'; end if;
  select * into p from class_payments where tx_ref = p_tx;
  if not found then raise exception 'Payment not found'; end if;
  if p.status <> 'successful' then raise exception 'Only a paid payment can be given a seat'; end if;
  insert into class_enrollments(class_id, user_id, tx_ref, amount) values (p.class_id, p.user_id, p.tx_ref, p.amount)
    on conflict (class_id, user_id) do nothing;
  begin perform public.gx_audit('payment_seat_granted', 'class_payment', p.tx_ref, p.tx_ref, jsonb_build_object('class_id', p.class_id, 'user_id', p.user_id, 'amount', p.amount));
  exception when undefined_function then null; end;
  return 'ok';
end $$;
revoke all on function public.admin_payment_fix_class(text) from public, anon;
grant execute on function public.admin_payment_fix_class(text) to authenticated;
