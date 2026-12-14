-- ============================================================================
-- Dynamic Tenant-Scoped Departments & Admin Management RPCs
-- Option B: Empty catalog for existing & new tenants (existing users' department
-- values are preserved intact until reassigned; admins must add departments in
-- Settings -> Global Settings before creating new internal users).
-- ============================================================================

-- 1. Create public.departments table
CREATE TABLE IF NOT EXISTS public.departments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(btrim(name)) > 0 AND char_length(btrim(name)) <= 100),
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Case-insensitive uniqueness per tenant
CREATE UNIQUE INDEX IF NOT EXISTS departments_tenant_name_unique_idx
    ON public.departments (tenant_id, lower(btrim(name)));

CREATE INDEX IF NOT EXISTS departments_tenant_id_idx
    ON public.departments (tenant_id, name);

-- 2. Enable RLS & Tenant Isolation
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_restrictive" ON public.departments;
CREATE POLICY "tenant_isolation_restrictive"
ON public.departments
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    tenant_id = public.current_tenant_id()
    OR public.platform_role() IS NOT NULL
)
WITH CHECK (
    tenant_id = public.current_tenant_id()
    OR public.platform_role() IS NOT NULL
);

DROP POLICY IF EXISTS "departments_select_policy" ON public.departments;
CREATE POLICY "departments_select_policy"
ON public.departments
FOR SELECT
TO authenticated
USING (
    tenant_id = public.current_tenant_id()
    OR public.platform_role() IS NOT NULL
);

DROP POLICY IF EXISTS "departments_insert_admin_policy" ON public.departments;
CREATE POLICY "departments_insert_admin_policy"
ON public.departments
FOR INSERT
TO authenticated
WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND EXISTS (
        SELECT 1
        FROM public.users
        WHERE id = auth.uid()
          AND role = 'admin'
          AND tenant_id = public.current_tenant_id()
    )
);

DROP POLICY IF EXISTS "departments_update_admin_policy" ON public.departments;
CREATE POLICY "departments_update_admin_policy"
ON public.departments
FOR UPDATE
TO authenticated
USING (
    tenant_id = public.current_tenant_id()
    AND EXISTS (
        SELECT 1
        FROM public.users
        WHERE id = auth.uid()
          AND role = 'admin'
          AND tenant_id = public.current_tenant_id()
    )
)
WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND EXISTS (
        SELECT 1
        FROM public.users
        WHERE id = auth.uid()
          AND role = 'admin'
          AND tenant_id = public.current_tenant_id()
    )
);

DROP POLICY IF EXISTS "departments_delete_admin_policy" ON public.departments;
CREATE POLICY "departments_delete_admin_policy"
ON public.departments
FOR DELETE
TO authenticated
USING (
    tenant_id = public.current_tenant_id()
    AND EXISTS (
        SELECT 1
        FROM public.users
        WHERE id = auth.uid()
          AND role = 'admin'
          AND tenant_id = public.current_tenant_id()
    )
);

-- 3. Atomic RPC: Rename department and cascade update to users & announcements
CREATE OR REPLACE FUNCTION public.rename_department(
    p_department_id UUID,
    p_new_name TEXT
)
RETURNS TABLE (
    id UUID,
    name TEXT,
    updated_users_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tenant_id UUID;
    v_old_name TEXT;
    v_trimmed_name TEXT;
    v_updated_users INTEGER := 0;
BEGIN
    v_tenant_id := public.current_tenant_id();

    IF NOT EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id = auth.uid()
          AND u.role = 'admin'
          AND u.tenant_id = v_tenant_id
    ) THEN
        RAISE EXCEPTION 'Access Denied: Only tenant administrators can rename departments.';
    END IF;

    v_trimmed_name := btrim(COALESCE(p_new_name, ''));
    IF char_length(v_trimmed_name) = 0 OR char_length(v_trimmed_name) > 100 THEN
        RAISE EXCEPTION 'Department name must be between 1 and 100 characters.';
    END IF;

    SELECT d.name INTO v_old_name
    FROM public.departments d
    WHERE d.id = p_department_id
      AND d.tenant_id = v_tenant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Department not found in your organization.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.departments d
        WHERE d.tenant_id = v_tenant_id
          AND d.id <> p_department_id
          AND lower(btrim(d.name)) = lower(v_trimmed_name)
    ) THEN
        RAISE EXCEPTION 'A department named "%" already exists.', v_trimmed_name;
    END IF;

    UPDATE public.departments d
    SET name = v_trimmed_name,
        updated_at = now()
    WHERE d.id = p_department_id
      AND d.tenant_id = v_tenant_id;

    IF v_old_name IS DISTINCT FROM v_trimmed_name THEN
        UPDATE public.users u
        SET department = v_trimmed_name
        WHERE u.tenant_id = v_tenant_id
          AND u.department = v_old_name;

        GET DIAGNOSTICS v_updated_users = ROW_COUNT;

        UPDATE public.announcements a
        SET audience = v_trimmed_name
        WHERE a.tenant_id = v_tenant_id
          AND a.audience = v_old_name;
    END IF;

    INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
    VALUES (
        v_tenant_id,
        auth.uid(),
        'department.renamed',
        'departments',
        p_department_id,
        jsonb_build_object(
            'previous_name', v_old_name,
            'new_name', v_trimmed_name,
            'updated_users_count', v_updated_users
        )
    );

    RETURN QUERY SELECT p_department_id, v_trimmed_name, v_updated_users;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rename_department(UUID, TEXT) TO authenticated;

-- 4. Atomic RPC: Delete department (blocked if any users are assigned)
CREATE OR REPLACE FUNCTION public.delete_department(
    p_department_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tenant_id UUID;
    v_dept_name TEXT;
    v_assigned_count INTEGER := 0;
BEGIN
    v_tenant_id := public.current_tenant_id();

    IF NOT EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id = auth.uid()
          AND u.role = 'admin'
          AND u.tenant_id = v_tenant_id
    ) THEN
        RAISE EXCEPTION 'Access Denied: Only tenant administrators can delete departments.';
    END IF;

    SELECT d.name INTO v_dept_name
    FROM public.departments d
    WHERE d.id = p_department_id
      AND d.tenant_id = v_tenant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Department not found in your organization.';
    END IF;

    SELECT count(*)::integer INTO v_assigned_count
    FROM public.users u
    WHERE u.tenant_id = v_tenant_id
      AND u.department = v_dept_name;

    IF v_assigned_count > 0 THEN
        RAISE EXCEPTION 'Cannot delete department "%" because % user(s) are currently assigned to it. Please reassign those users first.',
            v_dept_name, v_assigned_count;
    END IF;

    DELETE FROM public.departments d
    WHERE d.id = p_department_id
      AND d.tenant_id = v_tenant_id;

    INSERT INTO public.audit_logs (tenant_id, actor_id, action, target_entity, target_id, metadata)
    VALUES (
        v_tenant_id,
        auth.uid(),
        'department.deleted',
        'departments',
        p_department_id,
        jsonb_build_object('deleted_name', v_dept_name)
    );

    RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_department(UUID) TO authenticated;
