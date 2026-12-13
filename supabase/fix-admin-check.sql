-- Run this if the Admin Panel says "Admins only" even though you are the admin.
-- (admin check, with the optional authenticator-code rule from admin-mfa.sql)
create or replace function public.gx_is_admin()
returns boolean language plpgsql stable security definer set search_path = public as $$
declare r boolean := false; v boolean; ok boolean := true;
begin
  select (lower(coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'user_type','')) in ('admin','owner','superadmin','super_admin')
          or lower(coalesce(to_jsonb(p)->>'is_owner','false')) in ('true','t','1')
          or lower(coalesce(to_jsonb(p)->>'is_admin','false')) in ('true','t','1'))
    into r from public.profiles p where p.id = auth.uid();
  if not coalesce(r,false) then
    begin execute 'select public.is_admin()' into v; if coalesce(v,false) then r := true; end if; exception when others then null; end;
    if not coalesce(r,false) then begin execute 'select public.admin()' into v; if coalesce(v,false) then r := true; end if; exception when others then null; end; end if;
  end if;
  if not coalesce(r,false) then return false; end if;
  begin ok := public.gx_mfa_ok(); exception when undefined_function then ok := true; end;   -- code check (only when switched on)
  return ok;
end $$;

-- shows what the database sees for the logged-in account (used to explain "Admins only")
create or replace function public.gx_whoami()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('role', to_jsonb(p)->>'role', 'user_type', to_jsonb(p)->>'user_type',
           'is_owner', to_jsonb(p)->>'is_owner', 'is_admin', to_jsonb(p)->>'is_admin') from public.profiles p where p.id = auth.uid()),
         jsonb_build_object('note','no profile row for this login'))
$$;
grant execute on function public.gx_is_admin() to authenticated;
grant execute on function public.gx_whoami() to authenticated;
