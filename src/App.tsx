import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { useAuth } from "@/contexts/AuthContext";
import { WorkSessionProvider } from "@/contexts/WorkSessionContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { isClientRole } from "@/lib/workflow";
import AppLayout from "@/layouts/AppLayout";
import LoginPage from "@/pages/Login";
import SetPasswordPage from "@/pages/SetPassword";
import DashboardPage from "@/pages/Dashboard";
import EmployeesPage from "@/pages/Employees";
import EmployeeNewPage from "@/pages/EmployeeNew";
import EmployeeProfilePage from "@/pages/EmployeeProfile";
import MyProfilePage from "@/pages/MyProfile";
import MyAttendancePage from "@/pages/MyAttendance";
import AttendanceAdminPage from "@/pages/AttendanceAdmin";
import LogSubmitPage from "@/pages/LogSubmit";
import MyLogsPage from "@/pages/MyLogs";
import LogsAdminPage from "@/pages/LogsAdmin";
import TeamActivityPage from "@/pages/TeamActivity";
import MyLeavePage from "@/pages/MyLeave";
import LeaveAdminPage from "@/pages/LeaveAdmin";
import ClientsPage from "@/pages/Clients";
import ProjectsPage from "@/pages/Projects";
import ProjectNewPage from "@/pages/ProjectNew";
import ProjectDetailPage from "@/pages/ProjectDetail";
import PhaseEditPage from "@/pages/PhaseEditPage";
import AnnouncementsPage from "@/pages/Announcements";
import ReportsPage from "@/pages/Reports";
import SettingsPage from "@/pages/Settings";
import AuditLogPage from "@/pages/AuditLog";
import WorkflowTemplatesPage from "@/pages/WorkflowTemplates";
import NotificationsPage from "@/pages/Notifications";
import ExecutiveDashboardPage from "@/pages/ExecutiveDashboard";
import DepartmentDashboardPage from "@/pages/DepartmentDashboard";
import TeamLeadDashboardPage from "@/pages/TeamLeadDashboard";
import AlertsCenterPage from "@/pages/AlertsCenter";
import FinancialsDashboardPage from "@/pages/FinancialsDashboard";
import SkillsStaffingDashboardPage from "@/pages/SkillsStaffingDashboard";
import KpiSettingsPage from "@/pages/KpiSettings";
import PlatformAdminPage from "@/pages/PlatformAdmin";
import TenantsPage from "@/pages/TenantsPage";
import TenantDetailPage from "@/pages/TenantDetailPage";
import PlatformAdminsPage from "@/pages/PlatformAdminsPage";
import PlatformAnalyticsPage from "@/pages/PlatformAnalyticsPage";
import SuperAdminLoginPage from "@/pages/SuperAdminLogin";
import { SuperAdminProtectedRoute } from "@/components/SuperAdminProtectedRoute";
import { SSADashboard } from "@/components/platform-admin/SSADashboard";
import ExceptionsPlaceholderPage from "@/pages/ExceptionsPlaceholder";
import NotFound from "@/pages/NotFound";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

function SignOutToLogin() {
  const { signOut } = useAuth();
  const [done, setDone] = useState(false);
  useEffect(() => {
    signOut().finally(() => setDone(true));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return done ? <Navigate to="/login" replace /> : null;
}

function HomeRouter() {
  const { profile, isSSA, loading } = useAuth();
  if (loading) {
    return <div className="flex flex-1 items-center justify-center animate-pulse text-muted-foreground">Loading…</div>;
  }
  if (isSSA) {
    const isOtpVerified = typeof window !== "undefined" && sessionStorage.getItem("ziel_ssa_otp_verified") === "true";
    if (!isOtpVerified) {
      // Leftover Super Admin session (no code entered in this tab): sign it out and show the
      // normal login. The Super Admin login is reached only by typing /super-admin/login.
      return <SignOutToLogin />;
    }
    return <Navigate to="/super-admin/dashboard" replace />;
  }
  if (!profile) {
    return <div className="flex flex-1 items-center justify-center animate-pulse text-muted-foreground">Loading…</div>;
  }
  if (isClientRole(profile)) {
    return <Navigate to="/projects" replace />;
  }
  return <Navigate to="/dashboard" replace />;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <BrowserRouter>
        <AuthProvider>
          <WorkSessionProvider>
            <LanguageProvider>
            <Toaster />
            <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/super-admin/login" element={<SuperAdminLoginPage />} />
            <Route path="/set-password" element={<ProtectedRoute><SetPasswordPage /></ProtectedRoute>} />

            {/* Backwards-compatibility redirects for existing platform bookmarks */}
            <Route path="/tenants" element={<Navigate to="/super-admin/tenants" replace />} />
            <Route path="/platform-admins" element={<Navigate to="/super-admin/admins" replace />} />
            <Route path="/platform-analytics" element={<Navigate to="/super-admin/analytics" replace />} />
            <Route path="/platform-admin" element={<Navigate to="/super-admin/tenants" replace />} />

            <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
              <Route path="/" element={<HomeRouter />} />
              <Route path="/dashboard" element={<DashboardPage />} />

              {/* Super Super Admin Console — Same AppLayout, Dedicated /super-admin URLs */}
              <Route path="/super-admin" element={<Navigate to="/super-admin/dashboard" replace />} />
              <Route path="/super-admin/dashboard" element={<SuperAdminProtectedRoute><SSADashboard /></SuperAdminProtectedRoute>} />
              <Route path="/super-admin/tenants" element={<SuperAdminProtectedRoute><TenantsPage /></SuperAdminProtectedRoute>} />
              <Route path="/super-admin/tenants/:tenantId" element={<SuperAdminProtectedRoute><TenantDetailPage /></SuperAdminProtectedRoute>} />
              <Route path="/super-admin/admins" element={<SuperAdminProtectedRoute><PlatformAdminsPage /></SuperAdminProtectedRoute>} />
              <Route path="/super-admin/analytics" element={<SuperAdminProtectedRoute><PlatformAnalyticsPage /></SuperAdminProtectedRoute>} />
              <Route path="/super-admin/audit" element={<Navigate to="/super-admin/tenants" replace />} />
              <Route path="/super-admin/settings" element={<SuperAdminProtectedRoute><SettingsPage /></SuperAdminProtectedRoute>} />

              {/* Employee Management — admin only */}
              <Route path="/employees" element={<ProtectedRoute allowedRoles={["admin"]}><EmployeesPage /></ProtectedRoute>} />
              <Route path="/employees/new" element={<ProtectedRoute allowedRoles={["admin"]}><EmployeeNewPage /></ProtectedRoute>} />
              <Route path="/employees/:id" element={<ProtectedRoute allowedRoles={["admin"]}><EmployeeProfilePage /></ProtectedRoute>} />
              <Route path="/profile" element={<MyProfilePage />} />

              {/* Attendance */}
              <Route path="/attendance/my" element={<MyAttendancePage />} />
              <Route path="/attendance" element={<ProtectedRoute allowedRoles={["admin", "hr_manager"]}><AttendanceAdminPage /></ProtectedRoute>} />

              {/* Daily Logs */}
              <Route path="/logs/submit" element={<ProtectedRoute requiredFeature="logs"><LogSubmitPage /></ProtectedRoute>} />
              <Route path="/logs/my" element={<ProtectedRoute requiredFeature="logs"><MyLogsPage /></ProtectedRoute>} />
              <Route path="/logs/all" element={<ProtectedRoute requiredFeature="logs" allowedRoles={["admin", "hr_manager", "project_manager"]}><LogsAdminPage /></ProtectedRoute>} />
              <Route path="/exceptions" element={<ProtectedRoute requiredFeature="logs" allowedRoles={["admin", "hr_manager", "project_manager"]}><ExceptionsPlaceholderPage /></ProtectedRoute>} />
              <Route path="/team-activity" element={<ProtectedRoute requiredFeature="logs" allowedRoles={["admin", "project_manager"]}><TeamActivityPage /></ProtectedRoute>} />

              {/* Leave */}
              <Route path="/leave/my" element={<ProtectedRoute requiredFeature="leave"><MyLeavePage /></ProtectedRoute>} />
              <Route path="/leave/requests" element={<ProtectedRoute requiredFeature="leave" allowedRoles={["admin", "hr_manager"]}><LeaveAdminPage /></ProtectedRoute>} />

              {/* Clients & Projects */}
              <Route path="/clients" element={<ProtectedRoute requiredFeature="clients" allowedRoles={["admin", "project_manager"]}><ClientsPage /></ProtectedRoute>} />
              <Route path="/projects" element={<ProtectedRoute requiredFeature="projects"><ProjectsPage /></ProtectedRoute>} />
              <Route path="/projects/new" element={<ProtectedRoute requiredFeature="projects" allowedRoles={["admin", "project_manager"]}><ProjectNewPage /></ProtectedRoute>} />
              <Route path="/projects/:slug" element={<ProtectedRoute requiredFeature="projects"><ProjectDetailPage /></ProtectedRoute>} />
              <Route path="/projects/:slug/phases/:phaseId" element={<ProtectedRoute requiredFeature="projects" allowedRoles={["admin", "project_manager"]}><PhaseEditPage /></ProtectedRoute>} />

              {/* Analytics & Dashboards */}
              <Route path="/analytics" element={<ProtectedRoute requiredFeature="analytics" allowedRoles={["admin", "hr_manager", "project_manager"]}><ExecutiveDashboardPage /></ProtectedRoute>} />
              <Route path="/analytics/department" element={<ProtectedRoute requiredFeature="analytics" allowedRoles={["admin", "hr_manager", "project_manager"]}><DepartmentDashboardPage /></ProtectedRoute>} />
              <Route path="/analytics/team" element={<ProtectedRoute requiredFeature="analytics" allowedRoles={["admin", "hr_manager", "project_manager", "employee"]}><TeamLeadDashboardPage /></ProtectedRoute>} />
              <Route path="/analytics/alerts" element={<ProtectedRoute requiredFeature="analytics" allowedRoles={["admin", "hr_manager", "project_manager"]}><AlertsCenterPage /></ProtectedRoute>} />
              <Route path="/analytics/financials" element={<ProtectedRoute requiredFeature="analytics" allowedRoles={["admin"]}><FinancialsDashboardPage /></ProtectedRoute>} />
              <Route path="/analytics/skills-staffing" element={<ProtectedRoute requiredFeature="analytics" allowedRoles={["admin", "project_manager"]}><SkillsStaffingDashboardPage /></ProtectedRoute>} />
              <Route path="/analytics/kpi-settings" element={<ProtectedRoute requiredFeature="analytics" allowedRoles={["admin"]}><KpiSettingsPage /></ProtectedRoute>} />

              {/* Other */}
              <Route path="/announcements" element={<ProtectedRoute requiredFeature="announcements"><AnnouncementsPage /></ProtectedRoute>} />
              <Route path="/reports" element={<ProtectedRoute allowedRoles={["admin", "hr_manager", "project_manager"]} attendanceOnlyRoles={["admin", "hr_manager"]}><ReportsPage /></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute allowedRoles={["admin"]}><SettingsPage /></ProtectedRoute>} />
              <Route path="/audit" element={<ProtectedRoute requiredFeature="audit" allowedRoles={["admin", "hr_manager"]}><AuditLogPage /></ProtectedRoute>} />
              <Route path="/workflow-templates" element={<ProtectedRoute requiredFeature="workflow" allowedRoles={["admin", "project_manager"]}><WorkflowTemplatesPage /></ProtectedRoute>} />
              <Route path="/notifications" element={<ProtectedRoute requiredFeature="notifications"><NotificationsPage /></ProtectedRoute>} />
              <Route path="/my-projects" element={<ProtectedRoute requiredFeature="projects"><ProjectsPage /></ProtectedRoute>} />
            </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
            </LanguageProvider>
          </WorkSessionProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
