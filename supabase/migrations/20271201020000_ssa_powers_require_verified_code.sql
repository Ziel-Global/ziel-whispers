-- Super Admin login code, part 2 of 2: Super Admin powers only for a login session that passed the code.
-- Run ONLY after the new SuperAdminLogin page is live (it calls ssa-send-code / ssa-verify-code).
-- Every Super Admin permission in RLS and RPCs goes through these two functions.
-- Effect: a password-only session is treated as a normal user. Already-open Super Admin
-- sessions lose their powers until they sign in again through the code.
-- Undo: re-run the two original bodies (same text without the AND EXISTS (...) part).

CREATE OR REPLACE FUNCTION public.platform_role()
 RETURNS platform_role_type
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT pr.role
  FROM public.platform_roles pr
  WHERE pr.user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.ssa_verified_sessions v
      WHERE v.user_id = auth.uid()
        AND v.session_id::text = auth.jwt() ->> 'session_id'
    )
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.is_ssa()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_roles pr
    WHERE pr.user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.ssa_verified_sessions v
        WHERE v.user_id = auth.uid()
          AND v.session_id::text = auth.jwt() ->> 'session_id'
      )
  );
$function$;
