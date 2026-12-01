-- Already applied on live via SQL Editor on 2026-12-01. Recorded here so a rebuild
-- from migrations does not bring back the old version that trusted sign-up metadata.
-- New accounts always start as an inactive employee in the default tenant;
-- invite-user and provision_tenant_workspace set the real role, tenant and status.


CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant_id uuid;
  v_user_type text;
BEGIN
  -- CHANGED 1: always the default tenant; tenant_id sent at sign-up is ignored.
  -- invite-user and provision_tenant_workspace set the real tenant afterwards.
  v_tenant_id := '00000000-0000-0000-0000-000000000001'::uuid;
  v_user_type := new.raw_user_meta_data->>'user_type';

  IF v_user_type = 'tenant_admin' THEN
    INSERT INTO public.users (
      id, tenant_id, email, full_name, role, status,
      designation, department, employment_type, join_date
    )
    VALUES (
      new.id,
      v_tenant_id,
      new.email,
      COALESCE(new.raw_user_meta_data->>'full_name', new.email),
      'employee',   -- CHANGED 2: provision_tenant_workspace sets 'admin'
      'inactive',   -- CHANGED 3: provision_tenant_workspace sets 'active'
      COALESCE(new.raw_user_meta_data->>'designation', 'Tenant Administrator'),
      COALESCE(new.raw_user_meta_data->>'department', 'Executive'),
      NULL,
      NOW()::date
    )
    ON CONFLICT (id) DO UPDATE SET
      tenant_id = COALESCE(public.users.tenant_id, EXCLUDED.tenant_id),
      email = EXCLUDED.email,
      full_name = EXCLUDED.full_name,
      role = EXCLUDED.role;
  ELSE
    INSERT INTO public.users (
      id, tenant_id, email, full_name, role, status,
      designation, department, employment_type, join_date
    )
    VALUES (
      new.id,
      v_tenant_id,
      new.email,
      COALESCE(new.raw_user_meta_data->>'full_name', 'System Admin'),
      'employee',   -- CHANGED 2: invite-user sets the real role
      'inactive',   -- CHANGED 3: invite-user sets 'active'
      COALESCE(new.raw_user_meta_data->>'designation', 'Administrator'),
      COALESCE(new.raw_user_meta_data->>'department', 'Management'),
      COALESCE(new.raw_user_meta_data->>'employment_type', 'full-time'),
      COALESCE((new.raw_user_meta_data->>'join_date')::date, NOW()::date)
    )
    ON CONFLICT (id) DO UPDATE SET
      tenant_id = COALESCE(public.users.tenant_id, EXCLUDED.tenant_id),
      email = EXCLUDED.email,
      full_name = EXCLUDED.full_name,
      role = EXCLUDED.role;
  END IF;

  RETURN new;
EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'handle_new_user trigger error for user %: %', new.id, SQLERRM;
  RETURN new;
END;
$function$;

