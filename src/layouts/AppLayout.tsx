import { Outlet, useLocation } from "react-router-dom";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { TopBar } from "@/components/TopBar";
import { EmployeePortalTopBar } from "@/components/portal/EmployeePortalTopBar";
import { AutoClockoutAlert } from "@/components/AutoClockoutAlert";
import { MissingLogAlert } from "@/components/MissingLogAlert";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";

export default function AppLayout() {
  const { profile, isSSA } = useAuth();
  const features = useTenantFeatures();
  const { pathname } = useLocation();
  const showMissingLog =
    features.logs &&
    (profile?.role === "employee" || profile?.role === "hr_manager" || profile?.role === "project_manager");
  const isClient = profile?.role === "client" || profile?.role === "client member"
    || profile?.designation === "Client" || profile?.designation === "Client Member";
  const isEmployeePortal = !isSSA && !isClient && profile?.role === "employee";
  const isFullBleedProjectPage = pathname.startsWith("/projects/");
  const isDashboardPage = pathname === "/" || pathname === "/dashboard";

  if (isEmployeePortal) {
    return (
      <div className="h-full flex flex-col w-full overflow-hidden bg-white dark:bg-background">
        <EmployeePortalTopBar />
        <main className="flex-1 min-h-0 flex flex-col overflow-y-auto bg-white dark:bg-background">
          {isFullBleedProjectPage ? (
            <div className="flex-1 flex flex-col min-h-full p-3 md:p-6">
              <AutoClockoutAlert />
              {showMissingLog && <MissingLogAlert />}
              <div className="flex-1 flex flex-col min-w-0 [&:has(>[data-fixed-header])]:min-h-0 [&:has([data-kanban-board])]:min-h-0">
                <Outlet />
              </div>
            </div>
          ) : (
            <div
              className={`flex-1 flex flex-col m-3 sm:m-4 md:m-5 rounded-[18px] md:rounded-[22px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card shadow-[0_1px_3px_rgba(0,0,0,0.04)] px-4 sm:px-6 md:px-8 pb-6 md:pb-8 ${
                isDashboardPage ? "" : "pt-5 sm:pt-6 md:pt-7"
              }`}
            >
              <div className="pt-3 empty:hidden">
                <AutoClockoutAlert />
                {showMissingLog && <MissingLogAlert />}
              </div>
              <div className="flex-1 flex flex-col min-w-0 [&:has(>[data-fixed-header])]:min-h-0 [&:has([data-kanban-board])]:min-h-0">
                <Outlet />
              </div>
            </div>
          )}
        </main>
      </div>
    );
  }

  return (
    <SidebarProvider className="h-full overflow-hidden">
      <div className="h-full flex w-full overflow-hidden">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <TopBar />
          <main className={`flex-1 min-h-0 flex flex-col overflow-y-auto ${isClient ? "bg-[#F7F8FA]" : "bg-background"}`}>
            <div className={`flex-1 flex flex-col min-h-full ${isClient ? "p-4 md:p-[26px_22px_52px]" : "p-3 md:p-6"}`}>
              <AutoClockoutAlert />
              {showMissingLog && <MissingLogAlert />}
              {/* Pages marked data-fixed-header are capped to the viewport: their header stays put and only their list scrolls.
                  Same while a Kanban board is on screen, so each column scrolls on its own. */}
              <div className="flex-1 flex flex-col min-w-0 [&:has(>[data-fixed-header])]:min-h-0 [&:has([data-kanban-board])]:min-h-0">
                <Outlet />
              </div>
            </div>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
