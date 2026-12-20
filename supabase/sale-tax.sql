-- GeoNEXA — SALE TAX TRACKING. GeoNEXA never collects tax. It (1) estimates it, (2) points the seller to RRA to pay, (3) records the RRA receipt number,
-- (4) lets a notary/admin verify it. Rates are ESTIMATES and can be changed by the owner/admin; always confirm with RRA.
-- Run in SQL Editor (safe to run again). Needs the marketplace tables and gx_is_notary_or_admin() (notary-cases.sql).

create table if not exists public.tax_rates (key text primary key, value numeric not null, label text, updated_at timestamptz default now());
insert into public.tax_rates(key, value, label) values
  ('cgt_rate', 5, 'Capital gains tax, % of the gain (sale price minus what the seller paid)'),
  ('fee_rate', 0.5, 'Transfer / registration fee, % of the sale price')
on conflict (key) do nothing;
alter table public.tax_rates enable row level security;
revoke all on public.tax_rates from anon, authenticated;

create table if not exists public.sale_tax (
  transaction_id uuid primary key,
  seller_id uuid, buyer_id uuid,
  sale_price numeric not null, acquisition_cost numeric not null default 0,
  cgt_due numeric not null default 0, fee_due numeric not null default 0, total_due numeric not null default 0,
  status text not null default 'due' check (status in ('due','proof_submitted','verified','rejected')),
  rra_receipt_no text, proof_note text, submitted_at timestamptz,
  reviewed_by uuid, reviewed_at timestamptz, reject_reason text,
  created_at timestamptz default now()
);
create unique index if not exists sale_tax_receipt_uq on public.sale_tax (lower(rra_receipt_no)) where rra_receipt_no is not null and status <> 'rejected';
alter table public.sale_tax enable row level security;
revoke all on public.sale_tax from anon, authenticated;

create or replace function public.gx_tax_calc(p_price numeric, p_cost numeric) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'sale_price', p_price, 'acquisition_cost', p_cost, 'gain', greatest(p_price - p_cost, 0),
    'cgt_rate', (select value from public.tax_rates where key='cgt_rate'), 'fee_rate', (select value from public.tax_rates where key='fee_rate'),
    'cgt_due', round(greatest(p_price - p_cost, 0) * (select value from public.tax_rates where key='cgt_rate') / 100),
    'fee_due', round(p_price * (select value from public.tax_rates where key='fee_rate') / 100),
    'total_due', round(greatest(p_price - p_cost, 0) * (select value from public.tax_rates where key='cgt_rate') / 100) + round(p_price * (select value from public.tax_rates where key='fee_rate') / 100))
$$;

-- anyone signed in can try the calculator
create or replace function public.tax_estimate(p_price numeric, p_cost numeric default 0) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  if p_price is null or p_price <= 0 then raise exception 'Enter the sale price.'; end if;
  return public.gx_tax_calc(p_price, greatest(coalesce(p_cost, 0), 0));
end $$;

-- the seller opens (or updates, until proof is sent) the tax record for a sale
create or replace function public.tax_open(p_tx uuid, p_cost numeric default 0) returns jsonb language plpgsql security definer set search_path = public as $$
declare t record; price numeric; c jsonb;
begin
  select * into t from public.marketplace_transactions where id = p_tx;
  if t.id is null then raise exception 'Sale not found.'; end if;
  if t.seller_id is distinct from auth.uid() then raise exception 'Only the seller opens the tax record.'; end if;
  select l.price into price from public.land_listings l where l.id = t.listing_id;
  if price is null or price <= 0 then raise exception 'This sale has no price.'; end if;
  c := public.gx_tax_calc(price, greatest(coalesce(p_cost, 0), 0));
  insert into public.sale_tax(transaction_id, seller_id, buyer_id, sale_price, acquisition_cost, cgt_due, fee_due, total_due)
  values (p_tx, t.seller_id, t.buyer_id, price, greatest(coalesce(p_cost, 0), 0), (c->>'cgt_due')::numeric, (c->>'fee_due')::numeric, (c->>'total_due')::numeric)
  on conflict (transaction_id) do update set acquisition_cost = excluded.acquisition_cost, cgt_due = excluded.cgt_due, fee_due = excluded.fee_due, total_due = excluded.total_due
    where public.sale_tax.status in ('due','rejected');
  return (select to_jsonb(s) from public.sale_tax s where s.transaction_id = p_tx);
end $$;

-- the seller says "I paid on RRA" and gives the receipt number
create or replace function public.tax_submit_proof(p_tx uuid, p_receipt text, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare s record;
begin
  select * into s from public.sale_tax where transaction_id = p_tx;
  if s.transaction_id is null then raise exception 'Open the tax record first.'; end if;
  if s.seller_id is distinct from auth.uid() then raise exception 'Only the seller can send the receipt.'; end if;
  if s.status = 'verified' then raise exception 'Already verified.'; end if;
  if p_receipt is null or length(btrim(p_receipt)) < 4 then raise exception 'Enter the RRA receipt or payment number.'; end if;
  begin
    update public.sale_tax set status = 'proof_submitted', rra_receipt_no = btrim(p_receipt), proof_note = nullif(btrim(coalesce(p_note,'')), ''), submitted_at = now(), reject_reason = null where transaction_id = p_tx;
  exception when unique_violation then raise exception 'That receipt number was already used on another sale.'; end;
end $$;

-- my sales (seller or buyer)
create or replace function public.my_sale_taxes() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object('transaction_id', t.id, 'created_at', coalesce(to_jsonb(t)->>'created_at',''),
      'title', l.title, 'upi', l.upi, 'price', l.price, 'currency', coalesce(l.currency,'RWF'),
      'i_am', case when t.seller_id = auth.uid() then 'seller' else 'buyer' end,
      'tax', (select to_jsonb(s) - 'reviewed_by' from public.sale_tax s where s.transaction_id = t.id)) x
    from public.marketplace_transactions t left join public.land_listings l on l.id = t.listing_id
    where t.seller_id = auth.uid() or t.buyer_id = auth.uid()) q), '[]'::jsonb);
end $$;

-- notary/admin: all records waiting for a check
create or replace function public.tax_review_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_is_notary_or_admin() then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(x order by x->>'submitted_at' desc nulls last) from (
    select jsonb_build_object('transaction_id', s.transaction_id, 'status', s.status, 'sale_price', s.sale_price, 'total_due', s.total_due, 'cgt_due', s.cgt_due, 'fee_due', s.fee_due,
      'rra_receipt_no', s.rra_receipt_no, 'proof_note', s.proof_note, 'submitted_at', s.submitted_at, 'title', l.title, 'upi', l.upi,
      'seller', coalesce((select to_jsonb(p)->>'full_name' from public.profiles p where p.id = s.seller_id), 'Seller')) x
    from public.sale_tax s join public.marketplace_transactions t on t.id = s.transaction_id left join public.land_listings l on l.id = t.listing_id) q), '[]'::jsonb);
end $$;

create or replace function public.tax_review(p_tx uuid, p_ok boolean, p_reason text default null) returns void language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if not public.gx_is_notary_or_admin() then raise exception 'Not allowed'; end if;
  select * into s from public.sale_tax where transaction_id = p_tx;
  if s.transaction_id is null or s.status <> 'proof_submitted' then raise exception 'No receipt waiting for this sale.'; end if;
  if not p_ok and length(btrim(coalesce(p_reason,''))) < 3 then raise exception 'Say why the receipt was rejected.'; end if;
  update public.sale_tax set status = case when p_ok then 'verified' else 'rejected' end, reviewed_by = auth.uid(), reviewed_at = now(), reject_reason = case when p_ok then null else btrim(p_reason) end where transaction_id = p_tx;
  begin perform public.gx_audit(case when p_ok then 'sale_tax_verified' else 'sale_tax_rejected' end, 'sale', p_tx::text, 'Sale tax', jsonb_build_object('receipt', s.rra_receipt_no)); exception when others then null; end;
  begin
    perform set_config('gx.skip_audit', 'on', true);
    insert into public.notifications(title, message, audience, target_user_ids, expires_at)
    values (case when p_ok then 'Sale tax verified' else 'Sale tax receipt rejected' end,
            case when p_ok then 'Your RRA tax receipt was checked and accepted.' else 'Your RRA receipt was not accepted: ' || btrim(p_reason) || '. Please send the correct receipt.' end,
            'specific', array[s.seller_id], now() + interval '14 days');
  exception when others then null; end;
end $$;

-- owner/admin: change the estimate rates
create or replace function public.admin_set_tax_rate(p_key text, p_value numeric) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_admin() then raise exception 'Admins only'; end if;
  if p_key not in ('cgt_rate','fee_rate') or p_value is null or p_value < 0 or p_value > 50 then raise exception 'Invalid rate.'; end if;
  update public.tax_rates set value = p_value, updated_at = now() where key = p_key;
end $$;
create or replace function public.tax_rates_get() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from public.tax_rates
$$;

revoke all on function public.gx_tax_calc(numeric, numeric), public.tax_estimate(numeric, numeric), public.tax_open(uuid, numeric), public.tax_submit_proof(uuid, text, text), public.my_sale_taxes(), public.tax_review_list(), public.tax_review(uuid, boolean, text), public.admin_set_tax_rate(text, numeric), public.tax_rates_get() from public, anon;
grant execute on function public.tax_estimate(numeric, numeric), public.tax_open(uuid, numeric), public.tax_submit_proof(uuid, text, text), public.my_sale_taxes(), public.tax_review_list(), public.tax_review(uuid, boolean, text), public.admin_set_tax_rate(text, numeric), public.tax_rates_get() to authenticated;
select 'Sale tax ready' as result;
