import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export const DEPARTMENTS_QUERY_KEY = ["tenant-departments"] as const;

export interface DepartmentRecord {
  id: string;
  name: string;
  tenant_id: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Fetches the active tenant's dynamic departments configured in Settings -> Global Settings.
 */
export function useDepartments() {
  const { user, profile } = useAuth();
  const tenantId = profile?.tenant_id ?? null;

  const query = useQuery<DepartmentRecord[]>({
    queryKey: [...DEPARTMENTS_QUERY_KEY, tenantId],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("departments")
        .select("id, name, tenant_id, created_by, created_at, updated_at")
        .order("name", { ascending: true });

      if (error) throw error;
      return (data ?? []) as DepartmentRecord[];
    },
  });

  const departments = query.data ?? [];

  const departmentNames = useMemo(
    () => departments.map((d) => d.name),
    [departments]
  );

  return {
    departments,
    departmentNames,
    hasDepartments: departments.length > 0,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}

/**
 * Combines tenant-configured departments with any existing legacy department values
 * present in loaded records (for read-only filters in Reports & Directory under Option B).
 */
export function mergeDepartmentOptions(
  configuredNames: string[],
  legacyNames?: Array<string | null | undefined>
): string[] {
  const seen = new Map<string, string>();

  for (const name of configuredNames) {
    const trimmed = name?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) seen.set(key, trimmed);
  }

  if (legacyNames) {
    for (const raw of legacyNames) {
      const trimmed = raw?.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) seen.set(key, trimmed);
    }
  }

  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" })
  );
}

/**
 * Returns the full sorted list of department names for read-only filters
 * (Reports, Employee Directory, Announcements): combines dynamic tenant departments
 * from Settings -> Global Settings with any legacy department values still present
 * on existing users.
 */
export function useFilterDepartments() {
  const { user, profile } = useAuth();
  const tenantId = profile?.tenant_id ?? null;
  const { departmentNames, isLoading: loadingConfigured } = useDepartments();

  const { data: userDepts = [], isLoading: loadingUserDepts } = useQuery<string[]>({
    queryKey: ["tenant-user-departments", tenantId],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("department");
      if (error) throw error;
      return (data ?? [])
        .map((row) => row.department)
        .filter((d): d is string => Boolean(d && d.trim()));
    },
  });

  const filterDepartments = useMemo(
    () => mergeDepartmentOptions(departmentNames, userDepts),
    [departmentNames, userDepts]
  );

  return {
    filterDepartments,
    configuredDepartments: departmentNames,
    isLoading: loadingConfigured || loadingUserDepts,
  };
}
