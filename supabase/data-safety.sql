-- GeoNEXA — DATA SAFETY: stop the same data being used twice.
-- Safe to run again. It NEVER deletes or changes your data. For each rule it checks first:
--   * no duplicates found  -> the rule is switched on
--   * duplicates found     -> the rule is skipped and listed in the result, so you can clean those rows first
-- Already protected before this file: payment tx_ref (one per payment), receipt numbers, project upload per payment, tax receipt numbers, one enrolment per person per class.

create table if not exists public.data_safety_log (id bigserial primary key, rule text, status text, detail text, at timestamptz default now());
alter table public.data_safety_log enable row level security;
revoke all on public.data_safety_log from anon, authenticated;

create or replace function public.gx_safety_rule(p_rule text, p_table text, p_expr text, p_where text default null) returns text
language plpgsql security definer set search_path = public as $$
declare dup bigint; res text;
begin
  if to_regclass('public.' || p_table) is null then res := 'skipped: table missing'; 
  else
    begin
      execute format('select count(*) from (select 1 from public.%I where %s group by %s having count(*) > 1) q', p_table, coalesce(p_where, 'true'), p_expr) into dup;
      if dup > 0 then res := 'skipped: ' || dup || ' value(s) already used more than once, clean these first';
      else
        execute format('create unique index if not exists %I on public.%I (%s) %s', p_rule, p_table, p_expr, case when p_where is null then '' else 'where ' || p_where end);
        res := 'ON';
      end if;
    exception when others then res := 'skipped: ' || sqlerrm; end;
  end if;
  insert into public.data_safety_log(rule, status, detail) values (p_rule, split_part(res, ':', 1), res);
  return p_rule || ' => ' || res;
end $$;
revoke all on function public.gx_safety_rule(text, text, text, text) from public, anon, authenticated;

-- 1) one Flutterwave payment can pay for only one class / one project
select public.gx_safety_rule('uq_class_payments_flw', 'class_payments', 'flw_id', 'flw_id is not null');
select public.gx_safety_rule('uq_project_payments_flw', 'project_payments', 'flw_id', 'flw_id is not null');
-- 2) one phone number per account (digits only, so 0788 123 456 and 0788123456 are the same)
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='phone') then
    perform public.gx_safety_rule('uq_profiles_phone', 'profiles', $e$regexp_replace(phone, '\D', '', 'g')$e$, $e$phone is not null and length(regexp_replace(phone, '\D', '', 'g')) >= 9$e$);
  end if;
end $$;
-- 3) the same land (UPI) cannot be listed twice by the same seller
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='land_listings' and column_name='upi') then
    perform public.gx_safety_rule('uq_listing_seller_upi', 'land_listings', 'seller_id, lower(btrim(upi))', $e$upi is not null and btrim(upi) <> ''$e$);
  end if;
end $$;

-- admin: see what is on and what was skipped
create or replace function public.admin_data_safety() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('rule', rule, 'status', status, 'detail', detail, 'at', at) order by rule)
                   from (select distinct on (rule) * from public.data_safety_log order by rule, at desc) l), '[]'::jsonb);
end $$;
revoke all on function public.admin_data_safety() from public, anon; grant execute on function public.admin_data_safety() to authenticated;

select rule, status, detail from (select distinct on (rule) * from public.data_safety_log order by rule, at desc) l order by rule;
