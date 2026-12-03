-- GeoNEXA: Notary case review (professional review of marketplace sales)
-- Run once in Supabase → SQL Editor. Safe to run again.

create table if not exists public.transaction_reviews(
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null,
  notary_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('correction_requested','rejected','escalated','approved')),
  note text not null check (char_length(note) between 3 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists tr_tx on public.transaction_reviews(transaction_id, created_at desc);
alter table public.transaction_reviews enable row level security;   -- access only through the functions below

create or replace function public.gx_is_notary_or_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type','')) in ('notary','notaire','admin')
                   from public.profiles p where p.id = auth.uid()), false)
$$;

-- All sales for the notary queue, with parties, listing and latest review
create or replace function public.notary_list_transactions()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_is_notary_or_admin() then raise exception 'Not allowed'; end if;
  return coalesce((
    select jsonb_agg(x order by x->>'created_at' desc) from (
      select jsonb_build_object(
        'id', t.id,
        'status', to_jsonb(t)->>'status',
        'created_at', coalesce(to_jsonb(t)->>'created_at', ''),
        'payment_method', to_jsonb(t)->>'payment_method',
        'payment_reference', to_jsonb(t)->>'payment_reference',
        'payment_amount', to_jsonb(t)->>'payment_amount',
        'title', l.title, 'upi', l.upi,
        'location', concat_ws(', ', l.cell, l.sector, l.district),
        'price', case when l.price is null then null else l.price::text || ' ' || coalesce(l.currency,'') end,
        'buyer', coalesce((select to_jsonb(p)->>'full_name' from public.profiles p where p.id = t.buyer_id), 'Buyer'),
        'seller', coalesce((select to_jsonb(p)->>'full_name' from public.profiles p where p.id = t.seller_id), 'Seller'),
        'review_status', (select r.status from public.transaction_reviews r where r.transaction_id = t.id order by r.created_at desc limit 1),
        'review_count', (select count(*) from public.transaction_reviews r where r.transaction_id = t.id)
      ) as x
      from public.marketplace_transactions t
      left join public.land_listings l on l.id = t.listing_id
    ) q), '[]'::jsonb);
end $$;

-- Audit trail for one sale
create or replace function public.notary_transaction_history(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_is_notary_or_admin() then raise exception 'Not allowed'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('status', r.status, 'note', r.note, 'created_at', r.created_at,
             'by', coalesce((select to_jsonb(p)->>'full_name' from public.profiles p where p.id = r.notary_id), 'Notary')) order by r.created_at desc)
    from public.transaction_reviews r where r.transaction_id = p_id), '[]'::jsonb);
end $$;

-- Record a decision (note required)
create or replace function public.notary_review_transaction(p_id uuid, p_status text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.gx_is_notary_or_admin() then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.marketplace_transactions where id = p_id) then raise exception 'Sale not found'; end if;
  insert into public.transaction_reviews(transaction_id, notary_id, status, note)
  values (p_id, auth.uid(), p_status, btrim(p_note));
end $$;

grant execute on function public.notary_list_transactions() to authenticated;
grant execute on function public.notary_transaction_history(uuid) to authenticated;
grant execute on function public.notary_review_transaction(uuid, text, text) to authenticated;
