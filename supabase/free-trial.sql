-- GeoNEXA — 15-day free trial for every new account. Run once in the Supabase SQL Editor. Safe to run again.
-- A new profile starts as plan "trial" with full access until 15 days after sign-up.
-- After that the normal subscription check locks AI/reports (is_subscribed + expiry) and the app asks the person to pay.
-- Reminders (7 days and 1 day before the end) come from gx_issue_expiry_reminders (receipts.sql), which already covers trial accounts.

create or replace function public.gx_start_trial() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.is_subscribed, false) = false and new.subscription_plan is null and new.subscription_expires_at is null then
    new.is_subscribed := true;
    new.subscription_plan := 'trial';
    new.subscription_expires_at := now() + interval '15 days';
  end if;
  return new;
exception when others then
  return new;   -- never block sign-up because of the trial
end $$;

drop trigger if exists gx_start_trial_t on public.profiles;
create trigger gx_start_trial_t before insert on public.profiles for each row execute function public.gx_start_trial();

-- OPTIONAL (run only if you also want people who already have a free account to get 15 days from today):
-- update public.profiles
--    set is_subscribed = true, subscription_plan = 'trial', subscription_expires_at = now() + interval '15 days'
--  where coalesce(is_subscribed, false) = false and subscription_plan is null and subscription_expires_at is null;
