import { useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Tabs, TabsContent } from "@/components/ui/tabs";

import { useEmployeeProfileData } from "@/hooks/useEmployeeProfileData";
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
import { ProfileTabs, ProfileTop, isProfileTab } from "@/components/admin/ProfileViews";
import { AccessTab, LogEditDaysTab, LoggedHoursTab, ProjectsTab, WorkLogsTab } from "@/components/admin/ProfileTabViews";
import { useAdminUi, useForms } from "@/components/admin/kit";

export default function EmployeeProfilePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const features = useTenantFeatures();
  const { t } = useTranslation(["employees", "common"]);
  const data = useEmployeeProfileData(id);
  const [params] = useSearchParams();
  const asked = params.get("tab");
  const [tab, setTab] = useState(isProfileTab(asked) && !features.isAttendanceOnly ? asked! : "profile");
  const forms = useForms();
  const adminUi = useAdminUi();
  const editProfile = () => forms.open("user", id);

  if (data.isLoading) return <div className="flex flex-1 items-center justify-center py-12 text-muted-foreground">{t("common:loading")}</div>;
  if (data.employeeError) return <div className="flex flex-1 items-center justify-center text-center py-12 text-muted-foreground">{t("employees:detail.failedToLoad")} {translateError(data.employeeError)}</div>;
  if (!data.employee) return <div className="flex flex-1 items-center justify-center text-center py-12 text-muted-foreground">{t("employees:detail.notFound")}</div>;

  const tabBodyClass =
    "mt-0 data-[state=inactive]:hidden focus-visible:outline-none";

  return (
    <div className="flex flex-col w-full">
      <ProfileTop d={data} onEdit={editProfile} onBack={() => { if (window.history.length > 1) navigate(-1); else navigate("/employees"); }} />

      {data.isClientMember ? (
        <div>
          <ClientMemberProfileCard
            employee={data.employee}
            clientProjects={data.clientProjects}
            clientEditForm={data.clientEditForm}
            showPasswordCard={data.isAdmin && !data.isOwnProfile}
            adminNewPassword={data.adminNewPassword}
            setAdminNewPassword={data.setAdminNewPassword}
            adminConfirmPassword={data.adminConfirmPassword}
            setAdminConfirmPassword={data.setAdminConfirmPassword}
            adminPwError={data.adminPwError}
            settingPassword={data.settingPassword}
            handleUpdatePassword={data.handleUpdatePassword}
          />
        </div>
      ) : (
        <Tabs value={tab} onValueChange={setTab} className="w-full min-w-0">
          {!features.isAttendanceOnly && (
          <ProfileTabs cur={tab} on={setTab} />
          )}

          <TabsContent value="profile" className={tabBodyClass}>
            <EmployeeProfileTab
              employee={data.employee}
              employeeProjects={data.employeeProjects}
              monthlyStats={data.monthlyStats}
              onEdit={editProfile}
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

          <TabsContent value="skills" className={tabBodyClass}>
            <EmployeeSkillsTab
              userId={data.employee.id}
              isAdmin={data.isAdmin}
              isOwnProfile={data.isOwnProfile}
            />
          </TabsContent>

          {data.isAdmin && (
            <TabsContent value="projects" className={tabBodyClass}>
              {adminUi ? <ProjectsTab d={data} /> : (
              <EmployeeProjectsTab employeeProjects={data.employeeProjects} />
              )}
            </TabsContent>
          )}

          {data.isAdmin && (
            <TabsContent value="logs" className={tabBodyClass}>
              {adminUi ? <WorkLogsTab d={data} /> : (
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
              )}
            </TabsContent>
          )}

          {data.isAdmin && (
            <TabsContent value="logged-hours" className={tabBodyClass}>
              {adminUi ? <LoggedHoursTab d={data} /> : (
              <EmployeeLoggedHoursTab
                loggedHoursMonth={data.loggedHoursMonth}
                setLoggedHoursMonth={data.setLoggedHoursMonth}
                monthStart={data.monthStart}
                monthlyStats={data.monthlyStats}
              />
              )}
            </TabsContent>
          )}

          {data.isAdmin && (
            <TabsContent value="log-edit-days" className={tabBodyClass}>
              {adminUi ? <LogEditDaysTab d={data} /> : (
              <EmployeeLogEditDaysTab
                logEditDays={data.logEditDays}
                setLogEditDays={data.setLogEditDays}
                savingLogEditDays={data.savingLogEditDays}
                handleSaveLogEditDays={data.handleSaveLogEditDays}
              />
              )}
            </TabsContent>
          )}

          {data.isAdmin && (
            <TabsContent value="access-controls" className={tabBodyClass}>
              {adminUi ? <AccessTab d={data} /> : (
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
              )}
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  );
}