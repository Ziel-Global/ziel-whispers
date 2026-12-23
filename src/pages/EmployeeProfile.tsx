import { useParams, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowLeft, Shield, ShieldOff } from "lucide-react";

import { useEmployeeProfileData } from "@/hooks/useEmployeeProfileData";
import { useDepartments } from "@/hooks/useDepartments";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { translateError } from "@/lib/errorTranslator";
import { ClientMemberProfileCard } from "@/components/employee/ClientMemberProfileCard";
import { EmployeeProfileTab } from "@/components/employee/tabs/EmployeeProfileTab";
import { EmployeeWorkLogsTab } from "@/components/employee/tabs/EmployeeWorkLogsTab";
import { EmployeeProjectsTab } from "@/components/employee/tabs/EmployeeProjectsTab";
import { EmployeeLoggedHoursTab } from "@/components/employee/tabs/EmployeeLoggedHoursTab";
import { EmployeeLogEditDaysTab } from "@/components/employee/tabs/EmployeeLogEditDaysTab";
import { EmployeeAccessControlsTab } from "@/components/employee/tabs/EmployeeAccessControlsTab";
import { EmployeeSkillsTab } from "@/components/employee/tabs/EmployeeSkillsTab";

export default function EmployeeProfilePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const features = useTenantFeatures();
  const { t } = useTranslation(["employees", "common"]);
  const { language } = useLanguage();
  const { getDepartmentLabel } = useDepartments();
  const data = useEmployeeProfileData(id);

  if (data.isLoading) return <div className="flex flex-1 items-center justify-center py-12 text-muted-foreground">{t("common:loading")}</div>;
  if (data.employeeError) return <div className="flex flex-1 items-center justify-center text-center py-12 text-muted-foreground">{t("employees:detail.failedToLoad")} {translateError(data.employeeError)}</div>;
  if (!data.employee) return <div className="flex flex-1 items-center justify-center text-center py-12 text-muted-foreground">{t("employees:detail.notFound")}</div>;

  const localizedFullName = getLocalizedText(
    data.employee.full_name,
    (data.employee as any).translations,
    "full_name",
    language
  );
  const localizedDesignation = getLocalizedText(
    data.employee.designation,
    (data.employee as any).translations,
    "designation",
    language
  );
  const localizedDepartment = getDepartmentLabel(data.employee.department, language);

  const tabBodyClass =
    "mt-0 flex-1 min-h-0 overflow-y-auto data-[state=inactive]:hidden focus-visible:outline-none";

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 w-full gap-4 overflow-hidden">
      {/* Header chrome left as-is (ud-* header restyle deferred). */}
      <div className="flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => { if (window.history.length > 1) navigate(-1); else navigate("/employees"); }}>
            <ArrowLeft className="h-4 w-4 rtl-flip" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{localizedFullName}</h1>
            <div className="flex items-center gap-2 mt-1">
              <StatusBadge status={data.employee.status} />
              <span className="text-muted-foreground text-sm">{localizedDesignation} · {localizedDepartment}</span>
            </div>
          </div>
        </div>
        {data.isAdmin && !data.isOwnProfile && (
          <div className="flex gap-2">
            {!data.isClientMember && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className={data.employee.is_oversight ? "border-amber-500 text-amber-700 bg-amber-50 hover:bg-amber-100" : "border-amber-300 text-amber-700 hover:bg-amber-50"}
                    disabled={data.togglingOversight}
                  >
                    {data.employee.is_oversight ? t("employees:detail.removeOversight") : t("employees:detail.markAsOversight")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{data.employee.is_oversight ? t("employees:detail.removeOversightTitle") : t("employees:detail.markOversightTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {data.employee.is_oversight
                        ? t("employees:detail.removeOversightDesc")
                        : t("employees:detail.markOversightDesc")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
                    <AlertDialogAction onClick={data.handleOversightToggle} className="bg-amber-500 text-white hover:bg-amber-600">
                      {data.employee.is_oversight ? t("employees:detail.removeOversight") : t("employees:detail.markAsOversight")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {data.employee.status === "active" || data.employee.status === "pending" ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" size="sm" disabled={data.deactivating}>
                    <ShieldOff className="h-4 w-4 me-2" />
                    {t("employees:detail.deactivate")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{data.isClientMember ? t("employees:detail.deactivateClientTitle") : t("employees:detail.deactivateEmployeeTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("employees:detail.deactivateDesc")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("common:cancel")}</AlertDialogCancel>
                    <AlertDialogAction onClick={data.handleDeactivate} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                      {t("employees:detail.deactivate")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : (
              <Button variant="outline" size="sm" onClick={data.handleReactivate} disabled={data.deactivating}>
                <Shield className="h-4 w-4 me-2" />
                {t("employees:detail.reactivate")}
              </Button>
            )}
          </div>
        )}
      </div>

      {data.isClientMember ? (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <ClientMemberProfileCard
            employee={data.employee}
            avatarUrl={data.avatarUrl}
            clientProjects={data.clientProjects}
            clientEditForm={data.clientEditForm}
            clientEditOnSubmit={data.clientEditOnSubmit}
            saving={data.saving}
            canEdit={data.canEdit}
            showPasswordCard={data.isAdmin && !data.isOwnProfile}
            adminNewPassword={data.adminNewPassword}
            setAdminNewPassword={data.setAdminNewPassword}
            adminConfirmPassword={data.adminConfirmPassword}
            setAdminConfirmPassword={data.setAdminConfirmPassword}
            adminPwError={data.adminPwError}
            settingPassword={data.settingPassword}
            handleUpdatePassword={data.handleUpdatePassword}
            fullNameTranslated={data.fullNameTranslated}
            setFullNameTranslated={data.setFullNameTranslated}
          />
        </div>
      ) : (
        <Tabs defaultValue="profile" className="flex flex-col flex-1 min-h-0 w-full min-w-0 gap-4 overflow-hidden">
          {/* ud-tabs strip — matches zielAdmin user-detail tab row */}
          {!features.isAttendanceOnly && (
          <TabsList className="flex h-auto w-full min-h-[46px] items-center justify-start gap-1 bg-[#F6F5F3] border border-black/[0.06] rounded-[11px] p-[5px] overflow-x-auto scrollbar-none shrink-0 shadow-none">
            <TabsTrigger
              value="profile"
              className="h-[34px] px-2.5 rounded-lg flex-1 min-w-[108px] text-[12px] font-medium text-[#7D7D84] data-[state=active]:bg-[#17171A] data-[state=active]:text-white data-[state=active]:font-bold data-[state=active]:shadow-none hover:text-[#3F3F45] hover:bg-white/55"
            >
              {t("employees:detail.tabs.profile")}
            </TabsTrigger>
            <TabsTrigger
              value="skills"
              className="h-[34px] px-2.5 rounded-lg flex-1 min-w-[108px] text-[12px] font-medium text-[#7D7D84] data-[state=active]:bg-[#17171A] data-[state=active]:text-white data-[state=active]:font-bold data-[state=active]:shadow-none hover:text-[#3F3F45] hover:bg-white/55"
            >
              {t("employees:detail.tabs.skills")}
            </TabsTrigger>
            {data.isAdmin && (
              <TabsTrigger
                value="projects"
                className="h-[34px] px-2.5 rounded-lg flex-1 min-w-[108px] text-[12px] font-medium text-[#7D7D84] data-[state=active]:bg-[#17171A] data-[state=active]:text-white data-[state=active]:font-bold data-[state=active]:shadow-none hover:text-[#3F3F45] hover:bg-white/55"
              >
                {t("employees:detail.tabs.projects")}
              </TabsTrigger>
            )}
            {data.isAdmin && (
              <TabsTrigger
                value="logs"
                className="h-[34px] px-2.5 rounded-lg flex-1 min-w-[108px] text-[12px] font-medium text-[#7D7D84] data-[state=active]:bg-[#17171A] data-[state=active]:text-white data-[state=active]:font-bold data-[state=active]:shadow-none hover:text-[#3F3F45] hover:bg-white/55"
              >
                {t("employees:detail.tabs.workLogs")}
              </TabsTrigger>
            )}
            {data.isAdmin && (
              <TabsTrigger
                value="logged-hours"
                className="h-[34px] px-2.5 rounded-lg flex-1 min-w-[108px] text-[12px] font-medium text-[#7D7D84] data-[state=active]:bg-[#17171A] data-[state=active]:text-white data-[state=active]:font-bold data-[state=active]:shadow-none hover:text-[#3F3F45] hover:bg-white/55"
              >
                {t("employees:detail.tabs.loggedHours")}
              </TabsTrigger>
            )}
            {data.isAdmin && (
              <TabsTrigger
                value="log-edit-days"
                className="h-[34px] px-2.5 rounded-lg flex-1 min-w-[108px] text-[12px] font-medium text-[#7D7D84] data-[state=active]:bg-[#17171A] data-[state=active]:text-white data-[state=active]:font-bold data-[state=active]:shadow-none hover:text-[#3F3F45] hover:bg-white/55"
              >
                {t("employees:detail.tabs.logEditDays")}
              </TabsTrigger>
            )}
            {data.isAdmin && (
              <TabsTrigger
                value="access-controls"
                className="h-[34px] px-2.5 rounded-lg flex-1 min-w-[108px] text-[12px] font-medium text-[#7D7D84] data-[state=active]:bg-[#17171A] data-[state=active]:text-white data-[state=active]:font-bold data-[state=active]:shadow-none hover:text-[#3F3F45] hover:bg-white/55"
              >
                {t("employees:detail.tabs.accessControls")}
              </TabsTrigger>
            )}
          </TabsList>
          )}

          <TabsContent value="profile" className={tabBodyClass}>
            <EmployeeProfileTab
              employee={data.employee}
              avatarUrl={data.avatarUrl}
              isOwnProfile={data.isOwnProfile}
              canEdit={data.canEdit}
              saving={data.saving}
              setAvatarFile={data.setAvatarFile}
              form={data.form}
              onSubmit={data.onSubmit}
              employeeProjects={data.employeeProjects}
              monthlyStats={data.monthlyStats}
              showPasswordCard={data.isAdmin && !data.isOwnProfile}
              adminNewPassword={data.adminNewPassword}
              setAdminNewPassword={data.setAdminNewPassword}
              adminConfirmPassword={data.adminConfirmPassword}
              setAdminConfirmPassword={data.setAdminConfirmPassword}
              adminPwError={data.adminPwError}
              settingPassword={data.settingPassword}
              handleUpdatePassword={data.handleUpdatePassword}
              fullNameTranslated={data.fullNameTranslated}
              setFullNameTranslated={data.setFullNameTranslated}
            />
          </TabsContent>

          <TabsContent value="skills" className={tabBodyClass}>
            <EmployeeSkillsTab
              userId={data.employee.id}
              isAdmin={data.isAdmin}
              isOwnProfile={data.isOwnProfile}
            />
          </TabsContent>

          {data.isAdmin && (
            <TabsContent value="projects" className={tabBodyClass}>
              <EmployeeProjectsTab employeeProjects={data.employeeProjects} />
            </TabsContent>
          )}

          {data.isAdmin && (
            <TabsContent value="logs" className={tabBodyClass}>
              <EmployeeWorkLogsTab
                totalLoggedHours={data.totalLoggedHours}
                logDateFilter={data.logDateFilter}
                setLogDateFilter={data.setLogDateFilter}
                logProjectFilter={data.logProjectFilter}
                setLogProjectFilter={data.setLogProjectFilter}
                logActivityFilter={data.logActivityFilter}
                setLogActivityFilter={data.setLogActivityFilter}
                employeeProjects={data.employeeProjects}
                exportWorkLogs={data.exportWorkLogs}
                workLogs={data.workLogs}
                selectedLogIds={data.selectedLogIds}
                setSelectedLogIds={data.setSelectedLogIds}
                setBulkDeleteLogOpen={data.setBulkDeleteLogOpen}
                setDeleteLogId={data.setDeleteLogId}
                deleteLogId={data.deleteLogId}
                handleDeleteLog={data.handleDeleteLog}
                bulkDeleteLogOpen={data.bulkDeleteLogOpen}
                handleBulkDeleteLogs={data.handleBulkDeleteLogs}
              />
            </TabsContent>
          )}

          {data.isAdmin && (
            <TabsContent value="logged-hours" className={tabBodyClass}>
              <EmployeeLoggedHoursTab
                loggedHoursMonth={data.loggedHoursMonth}
                setLoggedHoursMonth={data.setLoggedHoursMonth}
                monthStart={data.monthStart}
                monthlyStats={data.monthlyStats}
              />
            </TabsContent>
          )}

          {data.isAdmin && (
            <TabsContent value="log-edit-days" className={tabBodyClass}>
              <EmployeeLogEditDaysTab
                logEditDays={data.logEditDays}
                setLogEditDays={data.setLogEditDays}
                savingLogEditDays={data.savingLogEditDays}
                handleSaveLogEditDays={data.handleSaveLogEditDays}
              />
            </TabsContent>
          )}

          {data.isAdmin && (
            <TabsContent value="access-controls" className={tabBodyClass}>
              <EmployeeAccessControlsTab
                employeeRemoteAccess={data.employeeRemoteAccess}
                setEmployeeRemoteAccess={data.setEmployeeRemoteAccess}
                employeeRestrictLogs={data.employeeRestrictLogs}
                setEmployeeRestrictLogs={data.setEmployeeRestrictLogs}
                employeeTaskTimerEnabled={data.employeeTaskTimerEnabled}
                setEmployeeTaskTimerEnabled={data.setEmployeeTaskTimerEnabled}
                employeeRemoteAccessFrom={data.employeeRemoteAccessFrom}
                setEmployeeRemoteAccessFrom={data.setEmployeeRemoteAccessFrom}
                employeeRemoteAccessTo={data.employeeRemoteAccessTo}
                setEmployeeRemoteAccessTo={data.setEmployeeRemoteAccessTo}
                employeeIsOnLeave={data.employeeIsOnLeave}
                setEmployeeIsOnLeave={data.setEmployeeIsOnLeave}
                employeeIsOnLeaveFrom={data.employeeIsOnLeaveFrom}
                setEmployeeIsOnLeaveFrom={data.setEmployeeIsOnLeaveFrom}
                employeeIsOnLeaveTo={data.employeeIsOnLeaveTo}
                setEmployeeIsOnLeaveTo={data.setEmployeeIsOnLeaveTo}
                savingAccessControls={data.savingAccessControls}
                handleSaveAccessControls={data.handleSaveAccessControls}
                employee={data.employee}
                logEditDays={data.logEditDays}
                showPasswordCard={data.isAdmin && !data.isOwnProfile}
                adminNewPassword={data.adminNewPassword}
                setAdminNewPassword={data.setAdminNewPassword}
                adminConfirmPassword={data.adminConfirmPassword}
                setAdminConfirmPassword={data.setAdminConfirmPassword}
                adminPwError={data.adminPwError}
                settingPassword={data.settingPassword}
                handleUpdatePassword={data.handleUpdatePassword}
              />
            </TabsContent>
          )}
        </Tabs>
      )}

      <Dialog open={data.emailWarningOpen} onOpenChange={data.setEmailWarningOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("employees:detail.emailWarning.title")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t("employees:detail.emailWarning.body", { from: data.employee.email, to: data.pendingEmail || "" })}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => data.setEmailWarningOpen(false)}>{t("common:cancel")}</Button>
            <Button onClick={data.confirmEmailChange} disabled={data.saving}>{t("employees:detail.emailWarning.confirm")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}