import type { ApiUserProfile } from "@/lib/api/auth";
import type { AiRole, AiUserContext } from "./types";

const DEFAULT_PROJECTS_BY_ROLE: Record<AiRole, { projects: string[]; managed: string[]; directoryId: string }> = {
  Admin: {
    projects: ["CaptainGo", "DigiStaff", "Windoorpedia"],
    managed: ["CaptainGo", "DigiStaff", "Windoorpedia"],
    directoryId: "EMP-001",
  },
  Manager: {
    projects: ["CaptainGo"],
    managed: ["CaptainGo"],
    directoryId: "EMP-036",
  },
  Employee: {
    projects: ["CaptainGo", "Windoorpedia"],
    managed: [],
    directoryId: "EMP-041",
  },
  "Client Member": {
    projects: ["CaptainGo"],
    managed: [],
    directoryId: "CLIENT-001",
  },
};

export function getInitials(name: string | null | undefined): string {
  const cleaned = String(name ?? "").trim();
  if (!cleaned) return "ZU";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Maps Ziel One's authenticated profile role/designation to the 4 PRD AI Command Centre roles.
 * Per PRD Section 07 (p. 8): manager specialisations (project_manager, hr_manager) map to Manager.
 */
export function resolveAiRole(profile: Pick<ApiUserProfile, "role" | "designation"> | null | undefined): AiRole {
  const rawRole = String(profile?.role ?? "").trim().toLowerCase();
  const designation = String(profile?.designation ?? "").trim().toLowerCase();

  if (
    rawRole === "client" ||
    rawRole === "client member" ||
    rawRole === "client_member" ||
    designation === "client" ||
    designation === "client member"
  ) {
    return "Client Member";
  }

  if (rawRole === "admin") {
    return "Admin";
  }

  if (rawRole === "project_manager" || rawRole === "hr_manager" || rawRole === "manager") {
    return "Manager";
  }

  return "Employee";
}

export function mapProfileToAiUser(
  profile: Pick<ApiUserProfile, "id" | "full_name" | "role" | "designation" | "department"> | null | undefined
): AiUserContext {
  const role = resolveAiRole(profile);
  const defaults = DEFAULT_PROJECTS_BY_ROLE[role];
  const name = String(profile?.full_name ?? "").trim() || "Ziel User";

  return {
    id: profile?.id || defaults.directoryId,
    directoryId: defaults.directoryId,
    name,
    initials: getInitials(name),
    role,
    rawRole: String(profile?.role ?? "employee"),
    department: profile?.department || undefined,
    projects: [...defaults.projects],
    managed: [...defaults.managed],
  };
}

export function isAdminRole(role: AiRole): boolean {
  return role === "Admin";
}

export function isManagerRole(role: AiRole): boolean {
  return role === "Manager";
}

export function isEmployeeRole(role: AiRole): boolean {
  return role === "Employee";
}

export function isClientRoleAi(role: AiRole): boolean {
  return role === "Client Member";
}

export function canAccessPlanning(role: AiRole): boolean {
  return role === "Admin" || role === "Manager";
}
