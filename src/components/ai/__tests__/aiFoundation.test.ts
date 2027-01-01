import { describe, expect, it } from "vitest";
import {
  getTenantAiEnabledOverride,
  getTenantFeatures,
  setTenantAiEnabledOverride,
} from "@/lib/tenantFeatures";
import {
  canAccessPlanning,
  getInitials,
  mapProfileToAiUser,
  resolveAiRole,
} from "../roleMapping";

describe("Phase 1 — AI Command Centre foundation", () => {
  describe("Tenant feature flag (aiEnabled)", () => {
    it("defaults aiEnabled to true for regular tenants", () => {
      const features = getTenantFeatures("all", false, false, false);
      expect(features.aiEnabled).toBe(true);
    });

    it("disables aiEnabled immediately when explicitly turned off for a tenant", () => {
      const features = getTenantFeatures("all", false, false, false, false);
      expect(features.aiEnabled).toBe(false);
    });

    it("keeps aiEnabled false for Platform Super Admin (isSSA)", () => {
      const features = getTenantFeatures("all", true, false, false, true);
      expect(features.aiEnabled).toBe(false);
    });

    it("persists and reads per-tenant local AI toggle overrides", () => {
      expect(getTenantAiEnabledOverride("tenant-test-1")).toBeNull();
      setTenantAiEnabledOverride("tenant-test-1", false);
      expect(getTenantAiEnabledOverride("tenant-test-1")).toBe(false);
      setTenantAiEnabledOverride("tenant-test-1", true);
      expect(getTenantAiEnabledOverride("tenant-test-1")).toBe(true);
    });
  });

  describe("Role mapping (AuthContext profile -> PRD AI roles)", () => {
    it("maps admin -> Admin with planning access", () => {
      const user = mapProfileToAiUser({
        id: "u-1",
        full_name: "Mustasam Abbasi",
        role: "admin",
        designation: "Administrator",
        department: "Management",
      });
      expect(user.role).toBe("Admin");
      expect(user.initials).toBe("MA");
      expect(canAccessPlanning(user.role)).toBe(true);
    });

    it("maps project_manager and hr_manager -> Manager with planning access", () => {
      expect(resolveAiRole({ role: "project_manager", designation: "PM" })).toBe("Manager");
      expect(resolveAiRole({ role: "hr_manager", designation: "HR" })).toBe("Manager");
      expect(canAccessPlanning("Manager")).toBe(true);
    });

    it("maps employee -> Employee without planning access", () => {
      const user = mapProfileToAiUser({
        id: "u-2",
        full_name: "Ali Hassan",
        role: "employee",
        designation: "Senior Engineer",
        department: "Engineering",
      });
      expect(user.role).toBe("Employee");
      expect(user.initials).toBe("AH");
      expect(canAccessPlanning(user.role)).toBe(false);
    });

    it("maps client role or Client Member designation -> Client Member without planning access", () => {
      expect(resolveAiRole({ role: "client", designation: "Partner" })).toBe("Client Member");
      expect(resolveAiRole({ role: "employee", designation: "Client Member" })).toBe("Client Member");
      expect(canAccessPlanning("Client Member")).toBe(false);
    });

    it("computes initials safely for single-word or empty names", () => {
      expect(getInitials("Ayesha")).toBe("AY");
      expect(getInitials("")).toBe("ZU");
    });
  });
});
