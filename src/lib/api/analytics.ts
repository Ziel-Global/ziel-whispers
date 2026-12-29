import { apiGet, apiPost, apiPut, apiDelete } from "./client";

export const analyticsApi = {
  // Skills & Staffing
  getSkillsDictionary: () => apiGet<{ skills: any[] }>("/api-analytics/skills/dictionary"),

  addSkillToDictionary: (payload: { name: string; category: string; description?: string | null }) =>
    apiPost<{ created: boolean }>("/api-analytics/skills/dictionary", payload),

  getEmployeeSkills: (userId: string) =>
    apiGet<{ employeeSkills: any[]; skillEvaluations: any[] }>(
      `/api-analytics/skills/employee/${userId}`
    ),

  upsertEmployeeSkill: (
    userId: string,
    payload: {
      skill_id: string;
      proficiency_level: number;
      seed?: { name: string; category: string; description?: string | null } | null;
    }
  ) => apiPut<{ skillId: string }>(`/api-analytics/skills/employee/${userId}`, payload),

  removeEmployeeSkill: (userId: string, skillId: string) =>
    apiDelete<{ deleted: boolean }>(`/api-analytics/skills/employee/${userId}/${skillId}`),

  submitSkillEvaluation: (
    userId: string,
    payload: { skill_id: string; score: number; comments?: string | null }
  ) => apiPost<{ created: boolean }>(`/api-analytics/skills/employee/${userId}/evaluations`, payload),

  getProjectSkillRequirements: (projectId: string) =>
    apiGet<{ projectRequirements: any[] }>(`/api-analytics/skills/project/${projectId}`),

  upsertProjectSkillRequirement: (
    projectId: string,
    payload: {
      skill_id: string;
      required_proficiency_level: number;
      seed?: { name: string; category: string; description?: string | null } | null;
    }
  ) => apiPut<{ skillId: string }>(`/api-analytics/skills/project/${projectId}`, payload),

  removeProjectSkillRequirement: (projectId: string, skillId: string) =>
    apiDelete<{ deleted: boolean }>(`/api-analytics/skills/project/${projectId}/${skillId}`),

  getRecommendationsSource: () =>
    apiGet<{
      employees: any[];
      allEmployeeSkills: any[];
      activeMemberships: any[];
    }>("/api-analytics/skills/recommendations-source"),

  getStaffingOverview: () =>
    apiGet<{
      projects: any[];
      users: any[];
      employeeSkills: any[];
      projectRequirements: any[];
    }>("/api-analytics/skills/staffing-overview"),

  // Operational Dashboards
  getTeamDashboardHome: (params: {
    today: string;
    leaveYearStart: string;
    leaveYearEnd: string;
  }) =>
    apiGet<{
      todayRecords: any[];
      todayLogs: any[];
      usedLeaveDays: number;
      halfDayHours: number;
      myProjects: any[];
      recentLogs: any[];
      urgentAnnouncements: any[];
      unnotifiedProjects: any[];
      recentLeaves: any[];
      recentWfh: any[];
      requestsSeenAt: string | null;
    }>("/api-analytics/dashboard/team-home", params),

  getTeamTodayStatus: (today: string) =>
    apiGet<{
      usedRpc: boolean;
      rpcData?: any[];
      users?: any[];
      attendance?: any[];
      todayLeaves?: any[];
    }>("/api-analytics/dashboard/team-today", { today }),

  dismissAnnouncement: (announcementId: string) =>
    apiPost<{ dismissed: boolean }>("/api-analytics/dashboard/dismiss-announcement", {
      announcement_id: announcementId,
    }),

  dismissProjectNotifications: (projectIds: string[]) =>
    apiPost<{ dismissed: boolean }>("/api-analytics/dashboard/dismiss-project-notifications", {
      project_ids: projectIds,
    }),

  markRequestsSeen: () =>
    apiPost<{ requestsSeenAt: string }>("/api-analytics/dashboard/mark-requests-seen", {}),

  getAdminDashboardOverview: (params: {
    today: string;
    from: string;
    includeLogs: boolean;
    includeLeave: boolean;
    includeAudit: boolean;
  }) =>
    apiGet<{
      staff: any[];
      attendance: any[];
      logs: any[];
      leaves: any[];
      remote: any[];
      holidays: string[];
      audit: any[];
    }>("/api-analytics/dashboard/admin-overview", {
      today: params.today,
      from: params.from,
      includeLogs: String(params.includeLogs),
      includeLeave: String(params.includeLeave),
      includeAudit: String(params.includeAudit),
    }),

  getEmployeeDashboardHub: (params: {
    today: string;
    yesterday: string;
    monthStart: string;
    monthEnd: string;
    year: number;
    leaveYearStart: string;
    leaveYearEnd: string;
  }) =>
    apiGet<{
      holidays: Array<{ date: string; name: string }>;
      todayAttendance: any | null;
      todayApprovedLeaves: any[];
      monthAttendance: any[];
      todayStandup: any | null;
      todayLogs: any[];
      monthLogs: any[];
      myTasks: any[];
      myProjects: any[];
      hasTeammates: boolean;
      approvedLeavesMonth: any[];
      leaveYearRequests: Array<{ days_count: number; hours: number | null }>;
      unacknowledgedAutoClockout: { id: string; date: string } | null;
    }>("/api-analytics/dashboard/employee-hub", params),

  getEmployeeTodayLeaves: (today: string) =>
    apiGet<{ leaves: any[] }>("/api-analytics/dashboard/employee-today-leaves", { today }),

  markStandupDone: (date: string) =>
    apiPost<{ done: boolean }>("/api-analytics/dashboard/standup", { date }),

  acknowledgeAutoClockout: (attendanceId: string) =>
    apiPost<{ acknowledged: boolean }>("/api-analytics/dashboard/ack-auto-clockout", {
      attendance_id: attendanceId,
    }),

  // Team Lead & Department Operational Analytics
  getTeamLeadBase: () =>
    apiGet<{ tenantDepartments: string[]; allUsers: any[] }>("/api-analytics/team-lead/base"),

  getTeamLeadMetrics: (payload: {
    member_ids: string[];
    today: string;
    yesterday: string;
    thirty_days_ago: string;
  }) =>
    apiPost<{
      todayAttendance: any[];
      yesterdayLogs: any[];
      todayLogs: any[];
      teamTasks: any[];
      pastMonthLogs: any[];
      approvedLeaves: any[];
      holidays: string[];
      pastMonthAttendance: any[];
      completedTasks: any[];
    }>("/api-analytics/team-lead/metrics", payload),

  getDepartmentMetrics: (payload: {
    member_ids: string[];
    start_date: string;
    end_date: string;
    today: string;
  }) =>
    apiPost<{
      holidays: string[];
      deptLogs: any[];
      attendanceRecords: any[];
      todayAttendance: any[];
      deptTasks: any[];
      projectMemberships: any[];
      leaveRequests: any[];
    }>("/api-analytics/department/metrics", payload),

  // Global Filters, Executive, Portfolio, Compliance, Alerts & Financials
  getAnalyticsFilters: () =>
    apiGet<{
      clients: Array<{ id: string; name: string }>;
      projects: Array<{ id: string; name: string; client_id: string | null; status: string }>;
      sprints: Array<{ id: string; name: string; project_id: string; status: string }>;
      tenantDepartments: string[];
      allEmployees: Array<{
        id: string;
        full_name: string;
        department: string | null;
        designation: string | null;
        role: string;
        avatar_url: string | null;
      }>;
    }>("/api-analytics/filters"),

  getExecutiveOverview: (params: {
    startDate: string;
    endDate: string;
    today: string;
    projectId?: string | null;
    comparisonStartDate?: string | null;
    comparisonEndDate?: string | null;
  }) =>
    apiGet<{
      users: any[];
      holidays: string[];
      projects: any[];
      currentLogs: any[];
      comparisonLogs: any[];
      attendanceRecords: any[];
      todayAttendance: any[];
      leaveRequests: any[];
      tasks: any[];
    }>("/api-analytics/executive/overview", {
      startDate: params.startDate,
      endDate: params.endDate,
      today: params.today,
      projectId: params.projectId || undefined,
      comparisonStartDate: params.comparisonStartDate || undefined,
      comparisonEndDate: params.comparisonEndDate || undefined,
    }),

  getPortfolioDelivery: () =>
    apiGet<{
      projects: any[];
      projectMembers: any[];
      tasks: any[];
      dailyLogs: any[];
      workflowStatuses: any[];
      statusHistory: any[];
      projectStatusUpdates: any[];
      goals: any[];
      taskDependencies: any[];
    }>("/api-analytics/portfolio/delivery"),

  getComplianceOverview: (startDate: string, endDate: string) =>
    apiGet<{
      users: any[];
      attendanceRecords: any[];
      dailyLogs: any[];
      clients: any[];
      projects: any[];
      clientActionItems: any[];
      standups: any[];
      loginAttempts: any[];
    }>("/api-analytics/compliance/overview", { startDate, endDate }),

  getAlertsSource: (params: {
    today: string;
    fourteenDaysAgo: string;
    thirtyDaysAgo: string;
  }) =>
    apiGet<{
      users: any[];
      projects: any[];
      dailyLogs: any[];
      attendanceRecords: any[];
      tasks: any[];
      recentTaskHistory: any[];
      pendingLeaves: any[];
      approvedLeaves14d: any[];
      projectMembers: any[];
      clientActionItems: any[];
      recentLogins: any[];
    }>("/api-analytics/alerts/source", params),

  getFinancialsOverview: (params?: {
    startDate?: string;
    endDate?: string;
    includeApproved?: boolean;
  }) =>
    apiGet<{
      projects: any[];
      logs: any[];
      users: any[];
    }>("/api-analytics/financials/overview", {
      startDate: params?.startDate || undefined,
      endDate: params?.endDate || undefined,
      includeApproved: params?.includeApproved ? "true" : undefined,
    }),

  // Reports Domain
  getMissedLogsReport: (startDate: string, endDate: string) =>
    apiGet<{
      missed: any[];
      activeWorkforce: any[];
      dailyLogs: any[];
      leaves: any[];
    }>("/api-analytics/reports/missed-logs", { startDate, endDate }),

  sendMissedLogReminder: (payload: {
    user_id: string;
    title: string;
    message: string;
    log_date: string;
  }) => apiPost<{ sent: boolean }>("/api-analytics/reports/missed-logs/remind", payload),

  getDailyLogsReport: (logDate: string) =>
    apiGet<{
      employees: any[];
      logs: any[];
      leaves: any[];
      cutoffSetting: string;
    }>("/api-analytics/reports/daily-logs", { logDate }),

  getAttendanceTrendReport: (startDate: string, today: string) =>
    apiGet<{
      employees: any[];
      attendance: any[];
      todayLeaves: any[];
    }>("/api-analytics/reports/attendance-trend", { startDate, today }),

  getLeaveReport: (startDate: string, endDate: string) =>
    apiGet<{ requests: any[] }>("/api-analytics/reports/leaves", { startDate, endDate }),

  getReportPreview: (startDate: string, endDate: string) =>
    apiGet<{ users: any[]; logs: any[] }>("/api-analytics/reports/preview", {
      startDate,
      endDate,
    }),

  // Admin Shell Shared Data
  getAdminPeople: () => apiGet<{ people: any[] }>("/api-analytics/admin/people"),

  getAdminProjectMetrics: () =>
    apiGet<{
      projects: any[];
      members: any[];
      tasks: any[];
      statuses: any[];
    }>("/api-analytics/admin/project-metrics"),

  getAdminDirectory: (params: { includeProjects: boolean; includeClients: boolean }) =>
    apiGet<{ users: any[]; projects: any[]; clients: any[] }>("/api-analytics/admin/directory", {
      includeProjects: String(params.includeProjects),
      includeClients: String(params.includeClients),
    }),
};
