import React from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { useEmployeeDashboardData } from "@/hooks/useEmployeeDashboardData";
import { EmployeeDashboardHero } from "./EmployeeDashboardHero";
import { EmployeeLiveSessionRow } from "./EmployeeLiveSessionRow";
import { EmployeeDailyStrip } from "./EmployeeDailyStrip";
import { PersonalKpiCards } from "./PersonalKpiCards";
import { MyTasksKanbanWidget } from "./MyTasksKanbanWidget";
import { PersonalTimeBreakdownWidget } from "./PersonalTimeBreakdownWidget";
import { MyProjectsWidget } from "./MyProjectsWidget";
import { toSlug } from "@/lib/utils";

export interface EmployeeDashboardProps {
  teamStatus?: any[];
}

export function EmployeeDashboard({ teamStatus = [] }: EmployeeDashboardProps) {
  const { profile, isSSA } = useAuth();
  const features = useTenantFeatures();
  const navigate = useNavigate();
  const data = useEmployeeDashboardData();

  const isClient =
    profile?.role === "client" ||
    profile?.role === "client member" ||
    profile?.designation === "Client" ||
    profile?.designation === "Client Member";
  const isEmployeePortal = !isSSA && !isClient && profile?.role === "employee";

  const completedTasksCount = data.myTasks.filter(
    (t: any) => t.workflow_statuses?.category === "done"
  ).length;

  return (
    <div className="flex flex-col gap-5 w-full pb-6">
      {/* 1. Split Hero: Greeting + Appraisal/Log Work + Dark Today's Shift Card */}
      <EmployeeDashboardHero
        profile={profile}
        todayAttendance={data.todayAttendance}
        todayApprovedLeave={data.todayApprovedLeave}
        shiftStart={data.shiftStart}
        shiftEnd={data.shiftEnd}
        shiftHours={data.shiftHours}
        attendanceOnly={features.isAttendanceOnly}
        isEmployeePortal={isEmployeePortal}
        appraisalProps={{
          monthUtilizationPct: data.monthUtilizationPct,
          monthLoggedHours: data.monthLoggedHours,
          netMonthCapacity: data.netMonthCapacity,
          attendanceRate: data.attendanceRate,
          punctualityRate: data.punctualityRate,
          completedTasksCount,
          onTimeDeliveryRate: data.onTimeDeliveryRate,
          estimateAccuracy: data.estimateAccuracy,
          projectsCount: data.myProjects.length,
        }}
      />

      {/* 1.5 Live Active Task, Separated Daily Work Breakdown & Actionable Next Steps */}
      <EmployeeLiveSessionRow
        todayAttendanceRecords={data.todayAttendanceRecords}
        todayBreaks={data.todayBreaks}
        todayLogs={data.todayLogs}
        todayObligations={data.todayObligations}
        attendanceOnly={features.isAttendanceOnly}
      />

      {/* 2. Daily Action Row (3 cards: Work Logging, Daily Standup, Team Today) */}
      <EmployeeDailyStrip
        todayAttendance={data.todayAttendance}
        todayApprovedLeave={data.todayApprovedLeave}
        todayHourlyLeaveCap={data.todayHourlyLeaveCap}
        loadingAttendance={data.loadingAttendance}
        todayStandup={data.todayStandup}
        todaySubmittedHours={data.todaySubmittedHours}
        todayDraftCount={data.todayDraftCount}
        shiftHours={data.shiftHours}
        shiftStart={data.shiftStart}
        shiftEnd={data.shiftEnd}
        unacknowledgedAutoClockout={data.unacknowledgedAutoClockout}
        hasTeammates={data.hasTeammates}
        teamStatus={teamStatus}
        onStandupComplete={() => data.standupMutation.mutate()}
        isStandupPending={data.standupMutation.isPending}
        onAcknowledgeAutoClockout={(id) => data.acknowledgeAutoClockoutMutation.mutate(id)}
        attendanceOnly={features.isAttendanceOnly}
        leaveBalances={data.leaveBalances}
        annualLeaveEntitlement={data.annualLeaveEntitlement}
      />

      {/* 3. Personal KPI Cards (All 8 full cards preserved & restyled) */}
      <PersonalKpiCards
        monthUtilizationPct={data.monthUtilizationPct}
        utilizationColors={data.utilizationColors}
        monthLoggedHours={data.monthLoggedHours}
        netMonthCapacity={data.netMonthCapacity}
        attendanceRate={data.attendanceRate}
        punctualityRate={data.punctualityRate}
        logStreak={data.logStreak}
        tasksDueCounts={data.tasksDueCounts}
        onTimeDeliveryRate={data.onTimeDeliveryRate}
        estimateAccuracy={data.estimateAccuracy}
        leaveBalances={data.leaveBalances}
        annualLeaveEntitlement={data.annualLeaveEntitlement}
        attendanceOnly={features.isAttendanceOnly}
        onNavigateToTasks={() => {
          const firstTask = data.myTasks[0];
          if (firstTask) {
            navigate(`/projects/${toSlug(firstTask.projects?.name || firstTask.project_id)}?tab=tasks`);
          } else {
            navigate("/projects");
          }
        }}
        onNavigateToLeave={() => navigate("/leave/my")}
      />

      {/* 4. Personal Tasks Kanban Board (with Project & Stage filters) */}
      {features.projects && <MyTasksKanbanWidget tasks={data.myTasks} />}

      {/* 5. Recent 7-Workday Logs + Time Breakdown (Project Donut & Category Bar) */}
      {features.logs && (
        <PersonalTimeBreakdownWidget
          hoursByProject={data.hoursByProject}
          hoursByCategory={data.hoursByCategory}
          recentDailyHours={data.recentDailyHours}
          shiftHours={data.shiftHours}
        />
      )}

      {/* 6. My Active Projects */}
      {features.projects && <MyProjectsWidget projects={data.myProjects} />}
    </div>
  );
}
