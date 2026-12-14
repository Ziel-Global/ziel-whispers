import { format, subDays, differenceInDays, differenceInHours } from "date-fns";
import i18n from "@/i18n";
import { formatDate, formatHours, formatNumber, formatPercent } from "@/lib/formatters";

export interface AlertRuleDefinition {
  id: string;
  name: string;
  category: "workforce" | "project" | "compliance" | "security";
  defaultSeverity: "critical" | "warning" | "info";
  description: string;
  targetRoles: ("admin" | "hr_manager" | "project_manager" | "employee")[];
  thresholdDescription: string;
}

export interface SystemAlertItem {
  id: string;
  ruleId: string;
  ruleName: string;
  category: "workforce" | "project" | "compliance" | "security";
  severity: "critical" | "warning" | "info";
  title: string;
  description: string;
  entityType: "employee" | "project" | "task" | "leave" | "security";
  entityId: string;
  entityName: string;
  recipientRoles: string[];
  suggestedAction: string;
  actionHref?: string;
  createdAt: string;
  metricValue?: string | number;
  threshold?: string;
  isSnoozed?: boolean;
  snoozedUntil?: string | null;
}

export const ALERT_RULES_REGISTRY: AlertRuleDefinition[] = [
  {
    id: "RULE_01_OVERUTILIZATION",
    name: "Employee Overutilization (Burnout Risk)",
    category: "workforce",
    defaultSeverity: "critical",
    description: "Employee workload exceeds 110% net capacity over a sustained 14-day window.",
    targetRoles: ["employee", "hr_manager", "project_manager", "admin"],
    thresholdDescription: "Utilization > 110% over 14 days",
  },
  {
    id: "RULE_02_UNDERUTILIZATION",
    name: "Employee Underutilization (Bench Problem)",
    category: "workforce",
    defaultSeverity: "warning",
    description: "Employee workload falls below 50% net capacity without approved leave.",
    targetRoles: ["hr_manager", "project_manager", "admin"],
    thresholdDescription: "Utilization < 50% over 14 days with 0 leave",
  },
  {
    id: "RULE_03_MISSING_LOG",
    name: "Missing Daily Work Log",
    category: "compliance",
    defaultSeverity: "warning",
    description: "No daily work log submitted by 10:00 AM the following business day.",
    targetRoles: ["employee", "hr_manager", "project_manager"],
    thresholdDescription: "Unsubmitted log > 1 business day",
  },
  {
    id: "RULE_04_REPEATED_LATENESS",
    name: "Chronic Lateness & Punctuality",
    category: "compliance",
    defaultSeverity: "warning",
    description: "Employee has clocked in late 3 or more times within the past 30 days.",
    targetRoles: ["employee", "hr_manager"],
    thresholdDescription: ">= 3 late arrivals in 30 days",
  },
  {
    id: "RULE_05_BUDGET_BURN",
    name: "Project Budget Burn Risk",
    category: "project",
    defaultSeverity: "critical",
    description: "Logged project hours reach 75% (warning) or 90% (critical) of budget hours.",
    targetRoles: ["project_manager", "admin"],
    thresholdDescription: "Logged hours >= 75% or >= 90% of budget",
  },
  {
    id: "RULE_06_SCHEDULE_SLIP",
    name: "Project Schedule Slippage",
    category: "project",
    defaultSeverity: "critical",
    description: "Active project has breached its baseline target delivery date.",
    targetRoles: ["project_manager", "admin"],
    thresholdDescription: "Baseline end date passed without completion",
  },
  {
    id: "RULE_07_BLOCKER_AGING",
    name: "Unresolved Blocker Aging",
    category: "project",
    defaultSeverity: "critical",
    description: "Task blocker or impediment remains unresolved for longer than 3 days.",
    targetRoles: ["project_manager"],
    thresholdDescription: "Flagged blocker age > 3 days",
  },
  {
    id: "RULE_08_TASK_IDLE",
    name: "Stale In-Progress Task",
    category: "project",
    defaultSeverity: "warning",
    description: "Task marked 'In Progress' has no work logs or activity for 3 or more days.",
    targetRoles: ["employee", "project_manager"],
    thresholdDescription: "In-progress task untouched > 3 days",
  },
  {
    id: "RULE_09_APPROVAL_AGING",
    name: "Leave & Request Approval Aging",
    category: "compliance",
    defaultSeverity: "warning",
    description: "Leave request or WFH application pending approval for more than 48 hours.",
    targetRoles: ["hr_manager", "admin"],
    thresholdDescription: "Approval pending > 48 hours",
  },
  {
    id: "RULE_10_CLIENT_INPUT_OVERDUE",
    name: "Client Feedback / Signoff Overdue",
    category: "project",
    defaultSeverity: "warning",
    description: "Client action item or review deliverable is past due date.",
    targetRoles: ["project_manager", "admin"],
    thresholdDescription: "Client action item due date passed",
  },
  {
    id: "RULE_11_CAPACITY_CRUNCH",
    name: "Department Capacity Crunch",
    category: "workforce",
    defaultSeverity: "critical",
    description: "Department project allocations exceed total team FTE capacity.",
    targetRoles: ["hr_manager", "project_manager", "admin"],
    thresholdDescription: "Department total allocation > 100% capacity",
  },
  {
    id: "RULE_12_SECURITY_SIGNAL",
    name: "Security & System Access Anomaly",
    category: "security",
    defaultSeverity: "critical",
    description: "Elevated privilege modification or irregular session anomaly detected.",
    targetRoles: ["admin"],
    thresholdDescription: "High-privilege security event",
  },
];

// Pure evaluator functions
export function evaluateOverutilizationRule(
  users: { id: string; full_name: string; department?: string }[],
  utilizationMap: Map<string, number>
): SystemAlertItem[] {
  const alerts: SystemAlertItem[] = [];
  users.forEach((u) => {
    const util = utilizationMap.get(u.id) || 0;
    if (util > 110) {
      alerts.push({
        id: `alert-overutil-${u.id}`,
        ruleId: "RULE_01_OVERUTILIZATION",
        ruleName: i18n.t("analytics:alertsCenter.rules.RULE_01_OVERUTILIZATION.name"),
        category: "workforce",
        severity: "critical",
        title: i18n.t("analytics:alertsCenter.rules.RULE_01_OVERUTILIZATION.alertTitle", {
          name: u.full_name,
          pct: formatPercent(util),
        }),
        description: i18n.t("analytics:alertsCenter.rules.RULE_01_OVERUTILIZATION.alertDesc", {
          name: u.full_name,
          pct: formatPercent(util),
        }),
        entityType: "employee",
        entityId: u.id,
        entityName: u.full_name,
        recipientRoles: ["employee", "hr_manager", "project_manager", "admin"],
        suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_01_OVERUTILIZATION.action"),
        actionHref: `/analytics/department`,
        createdAt: new Date().toISOString(),
        metricValue: formatPercent(util),
        threshold: "> 110%",
      });
    }
  });
  return alerts;
}

export function evaluateUnderutilizationRule(
  users: { id: string; full_name: string }[],
  utilizationMap: Map<string, number>,
  leaveMap: Map<string, number>
): SystemAlertItem[] {
  const alerts: SystemAlertItem[] = [];
  users.forEach((u) => {
    const util = utilizationMap.get(u.id) || 0;
    const leaveHours = leaveMap.get(u.id) || 0;
    if (util < 50 && leaveHours === 0) {
      alerts.push({
        id: `alert-underutil-${u.id}`,
        ruleId: "RULE_02_UNDERUTILIZATION",
        ruleName: i18n.t("analytics:alertsCenter.rules.RULE_02_UNDERUTILIZATION.name"),
        category: "workforce",
        severity: "warning",
        title: i18n.t("analytics:alertsCenter.rules.RULE_02_UNDERUTILIZATION.alertTitle", {
          name: u.full_name,
          pct: formatPercent(util),
        }),
        description: i18n.t("analytics:alertsCenter.rules.RULE_02_UNDERUTILIZATION.alertDesc", {
          name: u.full_name,
          pct: formatPercent(util),
        }),
        entityType: "employee",
        entityId: u.id,
        entityName: u.full_name,
        recipientRoles: ["hr_manager", "project_manager", "admin"],
        suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_02_UNDERUTILIZATION.action"),
        actionHref: `/analytics/department`,
        createdAt: new Date().toISOString(),
        metricValue: formatPercent(util),
        threshold: "< 50%",
      });
    }
  });
  return alerts;
}

export function evaluateMissingLogsRule(
  users: { id: string; full_name: string }[],
  submittedUsersSet: Set<string>,
  dateStr: string
): SystemAlertItem[] {
  const alerts: SystemAlertItem[] = [];
  users.forEach((u) => {
    if (!submittedUsersSet.has(u.id)) {
      alerts.push({
        id: `alert-missing-log-${u.id}-${dateStr}`,
        ruleId: "RULE_03_MISSING_LOG",
        ruleName: i18n.t("analytics:alertsCenter.rules.RULE_03_MISSING_LOG.name"),
        category: "compliance",
        severity: "warning",
        title: i18n.t("analytics:alertsCenter.rules.RULE_03_MISSING_LOG.alertTitle", { name: u.full_name }),
        description: i18n.t("analytics:alertsCenter.rules.RULE_03_MISSING_LOG.alertDesc", {
          name: u.full_name,
          date: formatDate(dateStr),
        }),
        entityType: "employee",
        entityId: u.id,
        entityName: u.full_name,
        recipientRoles: ["employee", "hr_manager", "project_manager"],
        suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_03_MISSING_LOG.action"),
        actionHref: `/logs/all`,
        createdAt: new Date().toISOString(),
        metricValue: "Missing",
        threshold: "Submitted by 10 AM",
      });
    }
  });
  return alerts;
}

export function evaluateRepeatedLatenessRule(
  users: { id: string; full_name: string }[],
  lateCountMap: Map<string, number>
): SystemAlertItem[] {
  const alerts: SystemAlertItem[] = [];
  users.forEach((u) => {
    const lateCount = lateCountMap.get(u.id) || 0;
    if (lateCount >= 3) {
      alerts.push({
        id: `alert-late-${u.id}`,
        ruleId: "RULE_04_REPEATED_LATENESS",
        ruleName: i18n.t("analytics:alertsCenter.rules.RULE_04_REPEATED_LATENESS.name"),
        category: "compliance",
        severity: "warning",
        title: i18n.t("analytics:alertsCenter.rules.RULE_04_REPEATED_LATENESS.alertTitle", {
          name: u.full_name,
          count: formatNumber(lateCount),
        }),
        description: i18n.t("analytics:alertsCenter.rules.RULE_04_REPEATED_LATENESS.alertDesc", {
          name: u.full_name,
          count: formatNumber(lateCount),
        }),
        entityType: "employee",
        entityId: u.id,
        entityName: u.full_name,
        recipientRoles: ["employee", "hr_manager"],
        suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_04_REPEATED_LATENESS.action"),
        actionHref: `/attendance`,
        createdAt: new Date().toISOString(),
        metricValue: formatNumber(lateCount),
        threshold: ">= 3 incidents",
      });
    }
  });
  return alerts;
}

export function evaluateBudgetBurnRule(
  projects: { id: string; name: string; budget_hours?: number | null }[],
  projectLoggedHoursMap: Map<string, number>
): SystemAlertItem[] {
  const alerts: SystemAlertItem[] = [];
  projects.forEach((p) => {
    const budget = p.budget_hours || 0;
    if (budget > 0) {
      const logged = projectLoggedHoursMap.get(p.id) || 0;
      const burnPct = Math.round((logged / budget) * 100);

      if (burnPct >= 90) {
        alerts.push({
          id: `alert-budget-90-${p.id}`,
          ruleId: "RULE_05_BUDGET_BURN",
          ruleName: i18n.t("analytics:alertsCenter.rules.RULE_05_BUDGET_BURN.name"),
          category: "project",
          severity: "critical",
          title: i18n.t("analytics:alertsCenter.rules.RULE_05_BUDGET_BURN.alertTitle", {
            name: p.name,
            pct: formatPercent(burnPct),
          }),
          description: i18n.t("analytics:alertsCenter.rules.RULE_05_BUDGET_BURN.alertDesc90", {
            name: p.name,
            logged: formatHours(logged, logged % 1 === 0 ? 0 : 1),
            budget: formatHours(budget, 0),
            pct: formatPercent(burnPct),
          }),
          entityType: "project",
          entityId: p.id,
          entityName: p.name,
          recipientRoles: ["project_manager", "admin"],
          suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_05_BUDGET_BURN.action90"),
          actionHref: `/projects`,
          createdAt: new Date().toISOString(),
          metricValue: formatPercent(burnPct),
          threshold: ">= 90%",
        });
      } else if (burnPct >= 75) {
        alerts.push({
          id: `alert-budget-75-${p.id}`,
          ruleId: "RULE_05_BUDGET_BURN",
          ruleName: i18n.t("analytics:alertsCenter.rules.RULE_05_BUDGET_BURN.name"),
          category: "project",
          severity: "warning",
          title: i18n.t("analytics:alertsCenter.rules.RULE_05_BUDGET_BURN.alertTitle", {
            name: p.name,
            pct: formatPercent(burnPct),
          }),
          description: i18n.t("analytics:alertsCenter.rules.RULE_05_BUDGET_BURN.alertDesc75", {
            name: p.name,
            logged: formatHours(logged, logged % 1 === 0 ? 0 : 1),
            budget: formatHours(budget, 0),
          }),
          entityType: "project",
          entityId: p.id,
          entityName: p.name,
          recipientRoles: ["project_manager"],
          suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_05_BUDGET_BURN.action75"),
          actionHref: `/projects`,
          createdAt: new Date().toISOString(),
          metricValue: formatPercent(burnPct),
          threshold: ">= 75%",
        });
      }
    }
  });
  return alerts;
}

export function evaluateScheduleSlipRule(
  projects: { id: string; name: string; baseline_end_date?: string | null; status?: string }[],
  todayStr: string
): SystemAlertItem[] {
  const alerts: SystemAlertItem[] = [];
  projects.forEach((p) => {
    if (p.baseline_end_date && p.status !== "completed") {
      if (p.baseline_end_date < todayStr) {
        alerts.push({
          id: `alert-slip-${p.id}`,
          ruleId: "RULE_06_SCHEDULE_SLIP",
          ruleName: i18n.t("analytics:alertsCenter.rules.RULE_06_SCHEDULE_SLIP.name"),
          category: "project",
          severity: "critical",
          title: i18n.t("analytics:alertsCenter.rules.RULE_06_SCHEDULE_SLIP.alertTitle", { name: p.name }),
          description: i18n.t("analytics:alertsCenter.rules.RULE_06_SCHEDULE_SLIP.alertDesc", {
            name: p.name,
            date: formatDate(p.baseline_end_date),
          }),
          entityType: "project",
          entityId: p.id,
          entityName: p.name,
          recipientRoles: ["project_manager", "admin"],
          suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_06_SCHEDULE_SLIP.action"),
          actionHref: `/projects`,
          createdAt: new Date().toISOString(),
          metricValue: formatDate(p.baseline_end_date),
          threshold: formatDate(p.baseline_end_date),
        });
      }
    }
  });
  return alerts;
}

export function evaluateBlockerAgingRule(
  tasks: { id: string; title: string; is_flagged?: boolean | null; created_at: string; projects?: { name: string } }[],
  now: Date = new Date()
): SystemAlertItem[] {
  const alerts: SystemAlertItem[] = [];
  tasks.forEach((t) => {
    if (t.is_flagged) {
      const daysOld = differenceInDays(now, new Date(t.created_at));
      if (daysOld >= 3) {
        alerts.push({
          id: `alert-blocker-${t.id}`,
          ruleId: "RULE_07_BLOCKER_AGING",
          ruleName: i18n.t("analytics:alertsCenter.rules.RULE_07_BLOCKER_AGING.name"),
          category: "project",
          severity: "critical",
          title: i18n.t("analytics:alertsCenter.rules.RULE_07_BLOCKER_AGING.alertTitle", {
            title: t.title,
            days: formatNumber(daysOld),
          }),
          description: i18n.t("analytics:alertsCenter.rules.RULE_07_BLOCKER_AGING.alertDesc", {
            project: (t.projects as any)?.name || i18n.t("analytics:filters.project"),
            days: formatNumber(daysOld),
          }),
          entityType: "task",
          entityId: t.id,
          entityName: t.title,
          recipientRoles: ["project_manager"],
          suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_07_BLOCKER_AGING.action"),
          actionHref: `/analytics/team`,
          createdAt: new Date().toISOString(),
          metricValue: formatNumber(daysOld),
          threshold: ">= 3 days",
        });
      }
    }
  });
  return alerts;
}

export function evaluateApprovalAgingRule(
  leaves: { id: string; user_id: string; created_at: string; status: string; users?: { full_name: string } }[],
  now: Date = new Date()
): SystemAlertItem[] {
  const alerts: SystemAlertItem[] = [];
  leaves.forEach((l) => {
    if (l.status === "pending") {
      const hoursOld = differenceInHours(now, new Date(l.created_at));
      if (hoursOld >= 48) {
        const empName = (l.users as any)?.full_name || i18n.t("analytics:filters.employee");
        alerts.push({
          id: `alert-leave-aging-${l.id}`,
          ruleId: "RULE_09_APPROVAL_AGING",
          ruleName: i18n.t("analytics:alertsCenter.rules.RULE_09_APPROVAL_AGING.name"),
          category: "compliance",
          severity: "warning",
          title: i18n.t("analytics:alertsCenter.rules.RULE_09_APPROVAL_AGING.alertTitle", {
            name: empName,
            days: formatNumber(Math.round(hoursOld / 24)),
          }),
          description: i18n.t("analytics:alertsCenter.rules.RULE_09_APPROVAL_AGING.alertDesc", {
            hours: formatNumber(hoursOld),
          }),
          entityType: "leave",
          entityId: l.id,
          entityName: i18n.t("analytics:alertsCenter.rules.RULE_09_APPROVAL_AGING.entityName", { name: empName }),
          recipientRoles: ["hr_manager", "admin"],
          suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_09_APPROVAL_AGING.action"),
          actionHref: `/leave/requests`,
          createdAt: new Date().toISOString(),
          metricValue: formatHours(hoursOld, 0),
          threshold: ">= 48h",
        });
      }
    }
  });
  return alerts;
}

export function evaluateCapacityCrunchRule(
  departments: { name: string; totalAllocationPct: number; memberCount: number }[]
): SystemAlertItem[] {
  const alerts: SystemAlertItem[] = [];
  departments.forEach((dept) => {
    if (dept.totalAllocationPct > 100 * dept.memberCount) {
      const avgAlloc = Math.round(dept.totalAllocationPct / (dept.memberCount || 1));
      alerts.push({
        id: `alert-crunch-${dept.name}`,
        ruleId: "RULE_11_CAPACITY_CRUNCH",
        ruleName: i18n.t("analytics:alertsCenter.rules.RULE_11_CAPACITY_CRUNCH.name"),
        category: "workforce",
        severity: "critical",
        title: i18n.t("analytics:alertsCenter.rules.RULE_11_CAPACITY_CRUNCH.alertTitle", {
          name: dept.name,
          pct: formatPercent(avgAlloc),
        }),
        description: i18n.t("analytics:alertsCenter.rules.RULE_11_CAPACITY_CRUNCH.alertDesc", {
          name: dept.name,
          excess: formatPercent(avgAlloc - 100),
        }),
        entityType: "employee",
        entityId: dept.name,
        entityName: dept.name,
        recipientRoles: ["hr_manager", "project_manager", "admin"],
        suggestedAction: i18n.t("analytics:alertsCenter.rules.RULE_11_CAPACITY_CRUNCH.action"),
        actionHref: `/analytics/department`,
        createdAt: new Date().toISOString(),
        metricValue: formatPercent(avgAlloc),
        threshold: "> 100%",
      });
    }
  });
  return alerts;
}

