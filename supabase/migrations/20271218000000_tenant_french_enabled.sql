-- ============================================================================
-- Tenant French Language Toggle (`french_enabled`) & SSA Audit Logging
-- ============================================================================

-- 1. Add `french_enabled` column on `public.tenants`
--    Defaults to false for all existing and newly created tenants.
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS french_enabled BOOLEAN NOT NULL DEFAULT false;

-- 2. RPC to update a tenant's French language support (Verified Platform SSA only)
CREATE OR REPLACE FUNCTION public.set_tenant_french_enabled(
    p_tenant_id UUID,
    p_enabled BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_old_enabled BOOLEAN;
BEGIN
    IF public.platform_role() IS NULL THEN
        RAISE EXCEPTION 'Access Denied: Only verified Platform SSAs can update tenant language settings.';
    END IF;

    SELECT french_enabled INTO v_old_enabled
    FROM public.tenants
    WHERE id = p_tenant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Tenant not found.';
    END IF;

    UPDATE public.tenants
    SET french_enabled = COALESCE(p_enabled, false),
        updated_at = now()
    WHERE id = p_tenant_id;

    INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
    VALUES (
        p_tenant_id,
        auth.uid(),
        'tenant.french_enabled_changed',
        'tenants',
        p_tenant_id,
        jsonb_build_object(
            'previous_french_enabled', COALESCE(v_old_enabled, false),
            'new_french_enabled', COALESCE(p_enabled, false)
        )
    );

    RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_tenant_french_enabled(UUID, BOOLEAN) TO authenticated;

-- 3. Update `get_tenants_overview()` to include `french_enabled` alongside `arabic_enabled`
DROP FUNCTION IF EXISTS public.get_tenants_overview();

CREATE OR REPLACE FUNCTION public.get_tenants_overview()
RETURNS TABLE (
    id UUID,
    name TEXT,
    slug TEXT,
    status public.tenant_status,
    feature_mode TEXT,
    arabic_enabled BOOLEAN,
    french_enabled BOOLEAN,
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
        COALESCE(t.arabic_enabled, false) AS arabic_enabled,
        COALESCE(t.french_enabled, false) AS french_enabled,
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
