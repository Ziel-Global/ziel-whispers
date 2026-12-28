import { useState, useEffect } from "react";

export interface KpiTargetConfig {
  companyUtilizationMin: number;
  companyUtilizationMax: number;
  billableUtilizationTarget: number;
  logComplianceTarget: number;
  onTimeDeliveryTarget: number;
  attendanceTarget: number;
  grossMarginTarget: number;
  maxBlockerAgeDays: number;
  budgetBurnWarningPct: number;
  budgetBurnCriticalPct: number;
  burnoutUtilizationPct: number;
}

export const DEFAULT_KPI_TARGETS: KpiTargetConfig = {
  companyUtilizationMin: 75,
  companyUtilizationMax: 85,
  billableUtilizationTarget: 70,
  logComplianceTarget: 95,
  onTimeDeliveryTarget: 90,
  attendanceTarget: 95,
  grossMarginTarget: 45,
  maxBlockerAgeDays: 3,
  budgetBurnWarningPct: 75,
  budgetBurnCriticalPct: 90,
  burnoutUtilizationPct: 105,
};

const STORAGE_KEY = "ziel_kpi_targets_config_v1";
const KPI_TARGETS_EVENT = "ziel:kpi-targets-updated";

export function loadKpiTargets(): KpiTargetConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_KPI_TARGETS;
    return { ...DEFAULT_KPI_TARGETS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_KPI_TARGETS;
  }
}

export function saveKpiTargets(config: KpiTargetConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(KPI_TARGETS_EVENT, { detail: config }));
    }
  } catch (e) {
    console.error("Failed to save KPI targets to localStorage:", e);
  }
}

export function resetKpiTargets(): KpiTargetConfig {
  try {
    localStorage.removeItem(STORAGE_KEY);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(KPI_TARGETS_EVENT, { detail: DEFAULT_KPI_TARGETS }));
    }
  } catch (e) {
    console.error("Failed to reset KPI targets:", e);
  }
  return DEFAULT_KPI_TARGETS;
}

export function useKpiTargets(): KpiTargetConfig {
  const [targets, setTargets] = useState<KpiTargetConfig>(loadKpiTargets);

  useEffect(() => {
    const handleUpdate = (e: Event) => {
      const custom = e as CustomEvent<KpiTargetConfig>;
      setTargets(custom.detail ? { ...DEFAULT_KPI_TARGETS, ...custom.detail } : loadKpiTargets());
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setTargets(loadKpiTargets());
    };
    window.addEventListener(KPI_TARGETS_EVENT, handleUpdate);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(KPI_TARGETS_EVENT, handleUpdate);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  return targets;
}

