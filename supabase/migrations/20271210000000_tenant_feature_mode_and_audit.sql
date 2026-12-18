-- ============================================================================
-- Tenant Feature Mode Toggle (`all` | `attendance_only`) & SSA Audit Logging
-- ============================================================================

-- 1. Add `feature_mode` column on `public.tenants`
--    Defaults to 'all' for all existing and newly created tenants.
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS feature_mode TEXT NOT NULL DEFAULT 'all'
  CONSTRAINT tenants_feature_mode_check CHECK (feature_mode IN ('all', 'attendance_only'));

-- 2. RPC to update a tenant's feature mode (Verified Platform SSA only)
CREATE OR REPLACE FUNCTION public.set_tenant_feature_mode(
    p_tenant_id UUID,
    p_feature_mode TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_old_mode TEXT;
BEGIN
    IF public.platform_role() IS NULL THEN
        RAISE EXCEPTION 'Access Denied: Only verified Platform SSAs can update tenant feature access.';
    END IF;

    IF p_feature_mode NOT IN ('all', 'attendance_only') THEN
        RAISE EXCEPTION 'Invalid feature_mode "%". Allowed values: all, attendance_only.', p_feature_mode;
    END IF;

    SELECT feature_mode INTO v_old_mode
    FROM public.tenants
    WHERE id = p_tenant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Tenant not found.';
    END IF;

    UPDATE public.tenants
    SET feature_mode = p_feature_mode,
        updated_at = now()
    WHERE id = p_tenant_id;

    INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
    VALUES (
        p_tenant_id,
        auth.uid(),
        'tenant.feature_mode_changed',
        'tenants',
        p_tenant_id,
        jsonb_build_object(
            'previous_mode', COALESCE(v_old_mode, 'all'),
            'new_mode', p_feature_mode
        )
    );

    RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_tenant_feature_mode(UUID, TEXT) TO authenticated;

-- 3. Enhance `set_tenant_status` to also record an audit log entry for the tenant
CREATE OR REPLACE FUNCTION public.set_tenant_status(
    p_tenant_id UUID,
    p_status public.tenant_status
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_old_status public.tenant_status;
BEGIN
    IF public.platform_role() != 'Master_SSA' THEN
        RAISE EXCEPTION 'Access Denied: Only Master_SSA can alter tenant workspace status.';
    END IF;

    SELECT status INTO v_old_status
    FROM public.tenants
    WHERE id = p_tenant_id;

    UPDATE public.tenants
    SET status = p_status,
        updated_at = now()
    WHERE id = p_tenant_id;

    INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
    VALUES (
        p_tenant_id,
        auth.uid(),
        'tenant.status_changed',
        'tenants',
        p_tenant_id,
        jsonb_build_object(
            'previous_status', v_old_status::text,
            'new_status', p_status::text
        )
    );

    RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_tenant_status(UUID, public.tenant_status) TO authenticated;

-- 4. Update `get_tenants_overview()` to include `feature_mode`
DROP FUNCTION IF EXISTS public.get_tenants_overview();

CREATE OR REPLACE FUNCTION public.get_tenants_overview()
RETURNS TABLE (
    id UUID,
    name TEXT,
    slug TEXT,
    status public.tenant_status,
    feature_mode TEXT,
    created_at TIMESTAMPTZ,
    app_name TEXT,
    logo_url TEXT,
    primary_color TEXT,
    secondary_color TEXT,
    total_users BIGINT,
    active_users BIGINT,
    admin_email TEXT,
    admin_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF public.platform_role() IS NULL THEN
        RAISE EXCEPTION 'Access Denied: Only Platform SSAs can access tenant overview telemetry.';
    END IF;

    RETURN QUERY
    SELECT
        t.id,
        t.name,
        t.slug,
        t.status,
        t.feature_mode,
        t.created_at,
        b.app_name,
        b.logo_url,
        b.primary_color,
        b.secondary_color,
        COALESCE(u_stats.total_users, 0::bigint) AS total_users,
        COALESCE(u_stats.active_users, 0::bigint) AS active_users,
        adm.email AS admin_email,
        adm.full_name AS admin_name
    FROM public.tenants t
    LEFT JOIN public.tenant_branding b ON b.tenant_id = t.id
    LEFT JOIN (
        SELECT
            u.tenant_id,
            count(*) AS total_users,
            count(*) FILTER (WHERE u.status = 'active') AS active_users
        FROM public.users u
        GROUP BY u.tenant_id
    ) u_stats ON u_stats.tenant_id = t.id
    LEFT JOIN LATERAL (
        SELECT u2.email, u2.full_name
        FROM public.users u2
        WHERE u2.tenant_id = t.id AND u2.role = 'admin'
        ORDER BY u2.created_at ASC
        LIMIT 1
    ) adm ON true
    ORDER BY t.created_at DESC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_tenants_overview() TO authenticated;
