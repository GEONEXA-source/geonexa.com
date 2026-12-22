-- GeoNEXA — log in with phone number + 6-digit PIN (email + password keeps working).
-- Safe to run more than once.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.user_pins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.user_pins enable row level security;     -- no policies: only the functions below can touch it
revoke all on public.user_pins from anon, authenticated;

create table if not exists public.pin_attempts (
  phone9 text primary key,
  fails int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.pin_attempts enable row level security;
revoke all on public.pin_attempts from anon, authenticated;

-- Set or change my PIN (must be signed in).
create or replace function public.set_my_pin(p_pin text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{6}$' then raise exception 'PIN must be exactly 6 digits'; end if;
  if p_pin ~ '^(.)\1{5}$' or p_pin in ('123456','654321','012345','123123') then raise exception 'Choose a PIN that is harder to guess'; end if;
  insert into public.user_pins(user_id, pin_hash) values (auth.uid(), crypt(p_pin, gen_salt('bf', 10)))
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
end $$;

create or replace function public.has_my_pin()
returns boolean language sql security definer set search_path = public as $$
  select exists (select 1 from public.user_pins where user_id = auth.uid());
$$;

create or replace function public.remove_my_pin()
returns void language sql security definer set search_path = public as $$
  delete from public.user_pins where user_id = auth.uid();
$$;

-- Phone + PIN check. Returns ok + the account email (the emailed login code is still sent to it) + where to go next.
-- 5 wrong tries lock that phone number for 15 minutes. Unknown phone and wrong PIN look identical.
create or replace function public.login_with_pin(p_phone text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  k text := right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 9);
  att public.pin_attempts%rowtype;
  uid uuid; n int; h text; em text; prof jsonb; dest text := 'dashboard.html'; role text;
begin
  if length(k) < 9 or p_pin !~ '^[0-9]{6}$' then return jsonb_build_object('ok', false); end if;

  select * into att from public.pin_attempts where phone9 = k;
  if found and att.locked_until is not null and att.locked_until > now() then
    return jsonb_build_object('ok', false, 'retry_after_seconds', ceil(extract(epoch from att.locked_until - now()))::int);
  end if;

  select count(*), (array_agg(p.id))[1] into n, uid
  from public.profiles p where right(regexp_replace(coalesce(p.phone,''), '\D', '', 'g'), 9) = k;

  if n = 1 then
    select pin_hash into h from public.user_pins where user_id = uid;
  end if;

  if n = 1 and h is not null and h = crypt(p_pin, h) then
    delete from public.pin_attempts where phone9 = k;
    select u.email into em from auth.users u where u.id = uid;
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

revoke all on function public.set_my_pin(text), public.has_my_pin(), public.remove_my_pin() from public, anon;
grant execute on function public.set_my_pin(text), public.has_my_pin(), public.remove_my_pin() to authenticated;
revoke all on function public.login_with_pin(text, text) from public;
grant execute on function public.login_with_pin(text, text) to anon, authenticated;
