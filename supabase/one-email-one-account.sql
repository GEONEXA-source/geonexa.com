-- GeoNEXA — one email = one account (and one free trial). Run once in the Supabase SQL Editor. Safe to run again.
-- Gmail treats  name@gmail.com, n.ame@gmail.com and name+x@gmail.com as the SAME inbox, so we compare emails in that normal form.
-- 1) a function that reduces an email to its real inbox form
-- 2) a block on sign-up when that inbox already has an account (works even if someone skips the website form)
-- 3) a check the sign-up page calls first, to show a clear message

create or replace function public.gx_norm_email(p text) returns text language sql immutable as $$
  select case
    when p is null or position('@' in p) = 0 then lower(trim(coalesce(p,'')))
    when lower(split_part(trim(p),'@',2)) in ('gmail.com','googlemail.com')
      then replace(split_part(split_part(lower(trim(p)),'@',1),'+',1),'.','') || '@gmail.com'
    else split_part(split_part(lower(trim(p)),'@',1),'+',1) || '@' || lower(split_part(trim(p),'@',2))
  end $$;

create or replace function public.gx_block_duplicate_email() returns trigger language plpgsql security definer set search_path = public, auth as $$
begin
  if new.email is not null and exists (
       select 1 from auth.users u where u.id <> new.id and u.email is not null and public.gx_norm_email(u.email) = public.gx_norm_email(new.email)) then
    raise exception 'This email already has a GeoNEXA account. Please log in.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists gx_block_duplicate_email_t on auth.users;
create trigger gx_block_duplicate_email_t before insert on auth.users for each row execute function public.gx_block_duplicate_email();

create or replace function public.email_in_use(p_email text) returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users u where u.email is not null and public.gx_norm_email(u.email) = public.gx_norm_email(p_email));
$$;
revoke all on function public.email_in_use(text) from public;
grant execute on function public.email_in_use(text) to anon, authenticated;

-- See accounts that already share one inbox (read-only list, to review by hand):
-- select public.gx_norm_email(email) as inbox, count(*) as accounts, array_agg(email) as emails
--   from auth.users where email is not null group by 1 having count(*) > 1;
