-- GeoNEXA — Report and block tools.
-- Run once in the Supabase SQL Editor (safe to run again). Needs gx_is_admin(); works best after staff-access.sql (gx_can).
--  * Any signed-in user can REPORT a listing, a community post, a direct message or an account (reason + optional note).
--  * Reports go to an admin queue (Admin -> Reports). Admins and Support staff can dismiss, take down the content, or (full admins only) deactivate the account.
--  * Any signed-in user can BLOCK another person (not GeoNEXA admins): their community posts disappear for you and they can no longer message you.

-- safety net: if staff-access.sql has not been run yet, only full admins pass (same as before)
do $$ begin if to_regprocedure('public.gx_can(text)') is null then
  execute 'create function public.gx_can(p text) returns boolean language sql stable security definer set search_path = public as $f$ select public.gx_is_admin() $f$';
  execute 'grant execute on function public.gx_can(text) to authenticated';
end if; end $$;

-- Support staff may also work the reports queue
create or replace function public.gx_role_perms(r text) returns text[] language sql immutable as $$
  select case r when 'support' then array['users', 'chat', 'requests', 'inbox', 'reports']
                when 'finance' then array['payments']
                else array[]::text[] end
$$;

create table if not exists public.content_reports (
  id bigserial primary key,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('listing', 'post', 'account', 'dm')),
  target_id text not null,
  target_label text,
  target_snapshot text,
  owner_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in ('spam', 'scam', 'inappropriate', 'wrong_info', 'harassment', 'other')),
  details text check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  admin_note text,
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index if not exists content_reports_status_idx on public.content_reports (status, created_at);
create index if not exists content_reports_target_idx on public.content_reports (target_type, target_id);
alter table public.content_reports enable row level security;
revoke all on public.content_reports from anon, authenticated;   -- only the functions below can touch it

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, authenticated;

-- did the signed-in person block this user?   /   has this user blocked the signed-in person?
create or replace function public.gx_blocked(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.user_blocks b where b.blocker_id = auth.uid() and b.blocked_id = p_user)
$$;
create or replace function public.gx_blocked_me(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.user_blocks b where b.blocker_id = p_user and b.blocked_id = auth.uid())
$$;
revoke all on function public.gx_blocked(uuid), public.gx_blocked_me(uuid) from public, anon;
grant execute on function public.gx_blocked(uuid), public.gx_blocked_me(uuid) to authenticated;

-- is this account a full admin / owner? (they cannot be blocked or deactivated by a report)
create or replace function public.gx_user_is_admin(p_uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type', '')) in ('admin', 'owner', 'superadmin', 'super_admin')
                      or lower(coalesce(to_jsonb(p)->>'is_owner', 'false')) in ('true', 't', '1')
                      or lower(coalesce(to_jsonb(p)->>'is_admin', 'false')) in ('true', 't', '1')
                   from public.profiles p where p.id = p_uid), false)
$$;
revoke all on function public.gx_user_is_admin(uuid) from public, anon, authenticated;

-- ---------- REPORT ----------
create or replace function public.report_content(p_type text, p_id text, p_reason text, p_details text default null) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_label text; v_snap text; v_owner uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if p_type not in ('listing', 'post', 'account', 'dm') then raise exception 'You cannot report that.'; end if;
  if p_reason not in ('spam', 'scam', 'inappropriate', 'wrong_info', 'harassment', 'other') then raise exception 'Choose a reason.'; end if;
  if coalesce(length(p_details), 0) > 500 then raise exception 'Please keep the note under 500 characters.'; end if;
  if (select count(*) from public.content_reports where reporter_id = me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'You have sent many reports today. Please try again tomorrow.';
  end if;

  if p_type = 'listing' then
    if to_regclass('public.land_listings') is null then raise exception 'That listing no longer exists.'; end if;
    execute 'select coalesce(to_jsonb(l)->>''title'', ''Listing''), nullif(to_jsonb(l)->>''seller_id'', '''')::uuid, left(coalesce(to_jsonb(l)->>''description'', ''''), 300)
             from public.land_listings l where l.id::text = $1' into v_label, v_owner, v_snap using p_id;
  elsif p_type = 'post' then
    if to_regclass('public.community_messages') is null then raise exception 'That post no longer exists.'; end if;
    execute 'select ''Community post by '' || coalesce(m.sender_name, ''a member''), m.sender_id, left(m.message, 300) from public.community_messages m where m.id::text = $1'
      into v_label, v_owner, v_snap using p_id;
  elsif p_type = 'account' then
    execute 'select coalesce(nullif(to_jsonb(p)->>''full_name'', ''''), to_jsonb(p)->>''email'', ''Account''), p.id, coalesce(to_jsonb(p)->>''role'', to_jsonb(p)->>''user_type'', '''')
             from public.profiles p where p.id::text = $1' into v_label, v_owner, v_snap using p_id;
  else
    if to_regclass('public.direct_messages') is null then raise exception 'That message no longer exists.'; end if;
    execute 'select ''Direct message'', d.sender_id, left(d.message, 300) from public.direct_messages d
             where d.id::text = $1 and d.recipient_id = $2' into v_label, v_owner, v_snap using p_id, me;   -- you can only report a message sent TO you
  end if;
  if v_label is null then raise exception 'That item no longer exists.'; end if;
  if v_owner = me then raise exception 'You cannot report your own content.'; end if;

  insert into public.content_reports(reporter_id, target_type, target_id, target_label, target_snapshot, owner_id, reason, details)
  values (me, p_type, p_id, v_label, v_snap, v_owner, p_reason, nullif(btrim(coalesce(p_details, '')), ''));
  return 'ok';
exception when unique_violation then
  raise exception 'You already reported this. We will review it.';
end $$;
revoke all on function public.report_content(text, text, text, text) from public, anon;
grant execute on function public.report_content(text, text, text, text) to authenticated;

-- ---------- BLOCK ----------
create or replace function public.block_user(p_user uuid) returns text language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_user = auth.uid() then raise exception 'You cannot block yourself.'; end if;
  if public.gx_user_is_admin(p_user) then raise exception 'You cannot block GeoNEXA staff. Use Report instead.'; end if;
  if (select count(*) from public.user_blocks where blocker_id = auth.uid()) >= 200 then raise exception 'Block list is full.'; end if;
  insert into public.user_blocks(blocker_id, blocked_id) values (auth.uid(), p_user) on conflict do nothing;
  return 'ok';
end $$;
create or replace function public.unblock_user(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin delete from public.user_blocks where blocker_id = auth.uid() and blocked_id = p_user; end $$;
create or replace function public.my_blocks() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', b.blocked_id, 'name', coalesce(nullif(to_jsonb(p)->>'full_name', ''), 'Member'), 'since', b.created_at) order by b.created_at desc), '[]'::jsonb)
  from public.user_blocks b left join public.profiles p on p.id = b.blocked_id where b.blocker_id = auth.uid()
$$;
revoke all on function public.block_user(uuid), public.unblock_user(uuid), public.my_blocks() from public, anon;
grant execute on function public.block_user(uuid), public.unblock_user(uuid), public.my_blocks() to authenticated;

-- blocked people's community posts disappear for the person who blocked them
do $$ begin
  if to_regclass('public.community_messages') is not null then
    execute 'drop policy if exists "cm_read" on public.community_messages';
    execute 'create policy "cm_read" on public.community_messages for select to authenticated using (not public.gx_blocked(sender_id))';
  end if;
end $$;
-- blocked people cannot message you, and their old messages are hidden from you
do $$ begin
  if to_regclass('public.direct_messages') is not null and to_regprocedure('public.gx_chat_role(uuid)') is not null then
    execute 'drop policy if exists "dm_read_own" on public.direct_messages';
    execute 'create policy "dm_read_own" on public.direct_messages for select to authenticated
             using (auth.uid() in (sender_id, recipient_id) and not (sender_id <> auth.uid() and public.gx_blocked(sender_id)))';
    execute 'drop policy if exists "dm_send" on public.direct_messages';
    execute 'create policy "dm_send" on public.direct_messages for insert to authenticated
             with check (sender_id = auth.uid() and recipient_id <> auth.uid()
               and (public.gx_chat_role(auth.uid()) in (''engineer'', ''admin'') or public.gx_chat_role(recipient_id) in (''engineer'', ''admin''))
               and not public.gx_blocked_me(recipient_id))';
  end if;
end $$;

-- ---------- ADMIN QUEUE ----------
-- one row per reported thing, with how many people reported it and why (most reported first)
create or replace function public.admin_reports_list(p_status text default 'open', p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_can('reports') then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.report_count desc, x.first_at asc) from (
    select g.*, coalesce(nullif(to_jsonb(po)->>'full_name', ''), po.email) as owner_name, po.email as owner_email,
           coalesce((to_jsonb(po)->>'is_deactivated')::boolean, false) as owner_deactivated,
           public.gx_user_is_admin(g.owner_id) as owner_is_admin,
           (select count(distinct o.target_type || ':' || o.target_id) from public.content_reports o where o.owner_id = g.owner_id and g.owner_id is not null) as owner_targets
    from (
      select r.target_type, r.target_id, r.status,
             max(r.target_label) as target_label, max(r.target_snapshot) as snapshot, (array_agg(r.owner_id))[1] as owner_id,
             count(*)::int as report_count, array_agg(distinct r.reason) as reasons,
             (array_agg(r.details order by r.created_at desc) filter (where r.details is not null))[1:3] as details,
             min(r.created_at) as first_at, max(r.handled_at) as handled_at, max(r.admin_note) as admin_note
      from public.content_reports r where p_status is null or r.status = p_status group by r.target_type, r.target_id, r.status) g
    left join public.profiles po on po.id = g.owner_id
    order by g.report_count desc, g.first_at asc limit least(greatest(coalesce(p_limit, 100), 1), 300)) x), '[]'::jsonb);
end $$;

create or replace function public.admin_reports_open_count() returns int language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gx_can('reports') then return 0; end if;
  return (select count(distinct target_type || ':' || target_id) from public.content_reports where status = 'open');
end $$;

-- p_action: dismiss (nothing wrong) | remove (take the content down) | deactivate (turn the owner's account off; full admins only)
create or replace function public.admin_report_decide(p_type text, p_target text, p_action text, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_label text; n int;
begin
  if not public.gx_can('reports') then raise exception 'Not allowed'; end if;
  if p_action not in ('dismiss', 'remove', 'deactivate') then raise exception 'Choose dismiss, remove or deactivate.'; end if;
  select owner_id, target_label into v_owner, v_label from public.content_reports where target_type = p_type and target_id = p_target limit 1;
  if not found then raise exception 'Report not found.'; end if;

  if p_action = 'remove' then
    if p_type = 'listing' then execute 'update public.land_listings set status = ''draft'' where id::text = $1' using p_target;
    elsif p_type = 'post' then execute 'delete from public.community_messages where id::text = $1' using p_target;
    elsif p_type = 'dm' then execute 'update public.direct_messages set deleted_for_all = true where id::text = $1' using p_target;
    else raise exception 'To act on an account, use Deactivate account.'; end if;
  elsif p_action = 'deactivate' then
    if not public.gx_is_admin() then raise exception 'Only a full admin can deactivate an account.'; end if;
    if v_owner is null then raise exception 'This account no longer exists.'; end if;
    if public.gx_user_is_admin(v_owner) then raise exception 'You cannot deactivate an admin from a report.'; end if;
    update public.profiles set is_deactivated = true where id = v_owner;
  end if;

  update public.content_reports set status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end,
         admin_note = nullif(btrim(coalesce(p_note, '')), ''), handled_by = auth.uid(), handled_at = now()
   where target_type = p_type and target_id = p_target and status = 'open';
  get diagnostics n = row_count;
  -- tell each reporter the outcome (best effort; never blocks the decision, and is not logged as an admin announcement)
  begin
    perform set_config('gx.skip_audit', '1', true);
    insert into public.notifications(title, body, audience, target_user_ids, expires_at)
    select 'About your report',
           case when p_action = 'dismiss' then 'We reviewed your report and found no violation. Thank you for helping keep GEONEXA safe.'
                else 'We reviewed your report and took action. Thank you for helping keep GEONEXA safe.' end,
           'specific', array[r.reporter_id], now() + interval '14 days'
      from (select distinct reporter_id from public.content_reports
             where target_type = p_type and target_id = p_target and handled_by = auth.uid() and handled_at >= now() - interval '1 minute' and status <> 'open') r;
  exception when others then null; end;
  begin perform public.gx_audit('report_' || p_action, 'report', p_type || ':' || p_target, v_label, jsonb_build_object('reports', n, 'note', nullif(btrim(coalesce(p_note, '')), '')));
  exception when undefined_function then null; end;
  return 'ok';
end $$;
revoke all on function public.admin_reports_list(text, int), public.admin_reports_open_count(), public.admin_report_decide(text, text, text, text) from public, anon;
grant execute on function public.admin_reports_list(text, int), public.admin_reports_open_count(), public.admin_report_decide(text, text, text, text) to authenticated;
