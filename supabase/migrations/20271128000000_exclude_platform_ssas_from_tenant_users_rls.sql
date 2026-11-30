-- Migration: 20271128000000_exclude_platform_ssas_from_tenant_users_rls.sql
-- Description: Completely isolate Platform Super Super Admins (SSAs) from tenant & client views.
--
-- Scope:
-- 1. Helper Function: public.is_platform_user(UUID) to identify platform roles.
-- 2. Restrictive RLS Policy on public.users: hides platform SSAs from tenant users across all queries.
-- 3. Update get_project_members(UUID) RPC: exclude platform SSAs from project team and client lists.
-- 4. Clean up public.project_members: mark any existing SSA memberships as removed.
-- 5. Prevention Trigger: prevent inserting or re-activating platform SSAs in project_members.

-- ============================================================================
-- 1. Helper function: check if a target user ID holds any platform role
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_platform_user(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 
        FROM public.platform_roles 
        WHERE user_id = p_user_id
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_platform_user(UUID) TO authenticated, anon;

-- ============================================================================
-- 2. Update Restrictive Tenant Isolation Policy on public.users
-- ============================================================================
DROP POLICY IF EXISTS "tenant_isolation_restrictive" ON public.users;

CREATE POLICY "tenant_isolation_restrictive"
ON public.users
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    -- Any authenticated user can always access/view their own profile record
    id = auth.uid()
    -- Platform SSAs can access all user records across the platform
    OR public.platform_role() IS NOT NULL
    -- Regular tenant members/admins can only access users within their active tenant who are NOT platform SSAs
    OR (
        tenant_id = public.current_tenant_id()
        AND NOT public.is_platform_user(public.users.id)
    )
)
WITH CHECK (
    -- Users can update their own profile record
    id = auth.uid()
    -- Master and Provisioning SSAs have authority to provision/modify across tenants
    OR public.platform_role() IN ('Master_SSA', 'Provisioning_SSA')
    -- Regular tenant admins can only insert/modify tenant-scoped non-SSA users
    OR (
        tenant_id = public.current_tenant_id()
        AND NOT public.is_platform_user(public.users.id)
    )
);

-- ============================================================================
-- 3. Update get_project_members RPC to exclude Platform SSAs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_project_members(p_project_id uuid)
RETURNS TABLE (
  id uuid,
  project_id uuid,
  user_id uuid,
  project_role_id uuid,
  allocation_percentage numeric,
  assigned_at timestamptz,
  removed_at timestamptz,
  notified boolean,
  full_name text,
  designation text,
  avatar_url text,
  user_role text,
  project_role_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    pm.id,
    pm.project_id,
    pm.user_id,
    pm.project_role_id,
    pm.allocation_percentage::numeric,
    pm.assigned_at,
    pm.removed_at,
    pm.notified,
    u.full_name,
    u.designation,
    u.avatar_url,
    u.role AS user_role,
    pr.name AS project_role_name
  FROM public.project_members pm
  JOIN public.projects p ON p.id = pm.project_id
  LEFT JOIN public.users u ON u.id = pm.user_id
  LEFT JOIN public.project_roles pr ON pr.id = pm.project_role_id
  WHERE pm.project_id = p_project_id
    AND pm.removed_at IS NULL
    AND NOT public.is_platform_user(pm.user_id)
    AND (
      p.tenant_id = public.current_tenant_id()
      OR public.platform_role() IS NOT NULL
    )
    AND (
      public.get_my_role() = ANY (ARRAY['admin'::text, 'project_manager'::text, 'hr_manager'::text])
      OR public.is_project_member(p_project_id)
    )
    AND (
      public.get_my_role() = 'admin'
      OR NOT public.is_project_archived(p_project_id)
    );
$$;

REVOKE ALL ON FUNCTION public.get_project_members(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_project_members(uuid) TO authenticated;

-- ============================================================================
-- 4. Clean up existing active project memberships for platform users
-- ============================================================================
UPDATE public.project_members
SET removed_at = now()
WHERE user_id IN (SELECT user_id FROM public.platform_roles)
  AND removed_at IS NULL;

-- ============================================================================
-- 5. Trigger: Prevent Platform SSAs from being assigned as project members
-- ============================================================================
CREATE OR REPLACE FUNCTION public.prevent_ssa_project_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF public.is_platform_user(NEW.user_id) THEN
        RAISE EXCEPTION 'Platform Super Admins cannot be assigned as project team members.';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_ssa_project_membership ON public.project_members;
CREATE TRIGGER trg_prevent_ssa_project_membership
BEFORE INSERT OR UPDATE OF user_id, removed_at ON public.project_members
FOR EACH ROW
WHEN (NEW.removed_at IS NULL)
EXECUTE FUNCTION public.prevent_ssa_project_membership();
