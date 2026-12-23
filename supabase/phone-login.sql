-- GeoNEXA — log in with phone number + the SAME password as the email login. Replaces the PIN idea. Safe to run again.
create extension if not exists pgcrypto with schema extensions;

-- remove the PIN pieces if they were installed
drop function if exists public.set_my_pin(text);
drop function if exists public.has_my_pin();
drop function if exists public.remove_my_pin();
drop function if exists public.login_with_pin(text, text);
drop table if exists public.user_pins;

create table if not exists public.pin_attempts (
  phone9 text primary key,
  fails int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.pin_attempts enable row level security;
revoke all on public.pin_attempts from anon, authenticated;

-- Phone + password check. Returns ok + the account email (the emailed login code is still sent to it) + where to go next.
-- The email is only revealed when the password is right. 5 wrong tries lock that phone number for 15 minutes.
-- Unknown phone and wrong password look identical.
create or replace function public.login_with_phone(p_phone text, p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  k text := right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 9);
  att public.pin_attempts%rowtype;
  uid uuid; n int; h text; em text; prof jsonb; dest text := 'dashboard.html'; role text;
begin
  if length(k) < 9 or coalesce(p_password,'') = '' then return jsonb_build_object('ok', false); end if;

  select * into att from public.pin_attempts where phone9 = k;
  if found and att.locked_until is not null and att.locked_until > now() then
    return jsonb_build_object('ok', false, 'retry_after_seconds', ceil(extract(epoch from att.locked_until - now()))::int);
  end if;

  select count(*), (array_agg(p.id))[1] into n, uid
  from public.profiles p where right(regexp_replace(coalesce(p.phone,''), '\D', '', 'g'), 9) = k;

  if n = 1 then
    select u.encrypted_password, u.email into h, em from auth.users u where u.id = uid;
  end if;

  if n = 1 and h is not null and h <> '' and h = crypt(p_password, h) then
    delete from public.pin_attempts where phone9 = k;
    select to_jsonb(p) into prof from public.profiles p where p.id = uid;
    role := lower(coalesce(prof->>'role', prof->>'user_type', ''));
    if (prof->>'is_owner') = 'true' then dest := 'owner-control.html';
    elsif (prof->>'is_deactivated') = 'true' then dest := 'account-deactivated.html';
    elsif role = 'admin' then dest := 'admin-panel.html';
    elsif role in ('engineer','surveyor') then dest := 'engineer-panel.html';
    end if;
    return jsonb_build_object('ok', true, 'email', em, 'dest', dest, 'owner', (prof->>'is_owner') = 'true');
  end if;

  insert into public.pin_attempts(phone9, fails, locked_until, updated_at) values (k, 1, null, now())
  on conflict (phone9) do update set
    fails = case when public.pin_attempts.locked_until is not null and public.pin_attempts.locked_until <= now() then 1 else public.pin_attempts.fails + 1 end,
    locked_until = case when (case when public.pin_attempts.locked_until is not null and public.pin_attempts.locked_until <= now() then 1 else public.pin_attempts.fails + 1 end) >= 5 then now() + interval '15 minutes' else null end,
    updated_at = now();
  return jsonb_build_object('ok', false);
end $$;
revoke all on function public.login_with_phone(text, text) from public;
grant execute on function public.login_with_phone(text, text) to anon, authenticated;
