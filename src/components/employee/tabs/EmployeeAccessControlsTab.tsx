/**
 * Admin user-detail — Access Controls tab (ud-* layout from zielAdmin mock).
 *
 * IMPLEMENTED (wired — existing save path):
 *   - Remote Access toggle + From/To dates
 *   - Mark as On Leave toggle + From/To dates
 *   - Save Changes → handleSaveAccessControls
 *   - Security & Password → handleUpdatePassword (admin editing others only)
 *
 * READ-ONLY (display only; edit elsewhere):
 *   - Overtime Logging badge ← Profile → Work Schedule (overtime_enabled)
 *   - Historical Log Editing badge ← Log Edit Days tab (log_edit_days)
 */
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { formatNumber } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export interface EmployeeAccessControlsTabProps {
  employeeRemoteAccess: boolean;
  setEmployeeRemoteAccess: (v: boolean) => void;
  employeeRestrictLogs?: boolean;
  setEmployeeRestrictLogs?: (v: boolean) => void;
  employeeTaskTimerEnabled?: boolean;
  setEmployeeTaskTimerEnabled?: (v: boolean) => void;
  employeeRemoteAccessFrom: string;
  setEmployeeRemoteAccessFrom: (v: string) => void;
  employeeRemoteAccessTo: string;
  setEmployeeRemoteAccessTo: (v: string) => void;
  employeeIsOnLeave: boolean;
  setEmployeeIsOnLeave: (v: boolean) => void;
  employeeIsOnLeaveFrom: string;
  setEmployeeIsOnLeaveFrom: (v: string) => void;
  employeeIsOnLeaveTo: string;
  setEmployeeIsOnLeaveTo: (v: string) => void;
  savingAccessControls: boolean;
  handleSaveAccessControls: () => Promise<void>;
  /** Read-only summary / badges */
  employee?: {
    status?: string | null;
    role?: string | null;
    overtime_enabled?: boolean | null;
  } | null;
  logEditDays?: string;
  /** Password reset — only when showPasswordCard */
  showPasswordCard?: boolean;
  adminNewPassword?: string;
  setAdminNewPassword?: (v: string) => void;
  adminConfirmPassword?: string;
  setAdminConfirmPassword?: (v: string) => void;
  adminPwError?: string;
  settingPassword?: boolean;
  handleUpdatePassword?: () => Promise<void>;
}

function UdToggle({
  on,
  onClick,
  "aria-label": ariaLabel,
}: {
  on: boolean;
  onClick: () => void;
  "aria-label": string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn(
        "relative w-[38px] h-[22px] rounded-[20px] shrink-0 transition-colors",
        on ? "bg-[#EB5A1E]" : "bg-[#E5E5E8]"
      )}
    >
      <span
        className={cn(
          "absolute top-[3px] w-4 h-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.16)] transition-all duration-150",
          on ? "start-[19px]" : "start-[3px]"
        )}
      />
    </button>
  );
}

function roleLabel(r?: string | null) {
  if (!r) return "—";
  if (r === "admin") return "Administrator";
  return r.charAt(0).toUpperCase() + r.slice(1);
}

function statusLabel(s?: string | null) {
  if (!s) return "—";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function EmployeeAccessControlsTab({
  employeeRemoteAccess,
  setEmployeeRemoteAccess,
  employeeRestrictLogs = true,
  setEmployeeRestrictLogs,
  employeeTaskTimerEnabled = true,
  setEmployeeTaskTimerEnabled,
  employeeRemoteAccessFrom,
  setEmployeeRemoteAccessFrom,
  employeeRemoteAccessTo,
  setEmployeeRemoteAccessTo,
  employeeIsOnLeave,
  setEmployeeIsOnLeave,
  employeeIsOnLeaveFrom,
  setEmployeeIsOnLeaveFrom,
  employeeIsOnLeaveTo,
  setEmployeeIsOnLeaveTo,
  savingAccessControls,
  handleSaveAccessControls,
  employee,
  logEditDays = "",
  showPasswordCard = false,
  adminNewPassword = "",
  setAdminNewPassword,
  adminConfirmPassword = "",
  setAdminConfirmPassword,
  adminPwError = "",
  settingPassword = false,
  handleUpdatePassword,
}: EmployeeAccessControlsTabProps) {
  const { t } = useTranslation(["employees", "common"]);
  const otAllowed = !!employee?.overtime_enabled;
  const effectiveEditDays = logEditDays === "" ? 1 : Number(logEditDays) || 0;
  const tRole = (r?: string | null) =>
    r ? t(`employees:list.roles.${r}`, { defaultValue: roleLabel(r) }) : "—";
  const tStatus = (s?: string | null) =>
    s ? t(`employees:list.statuses.${s}`, { defaultValue: statusLabel(s) }) : "—";

  return (
    <div className="grid grid-cols-1 min-[1100px]:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start w-full min-w-0">
      <div className="flex flex-col gap-4 min-w-0">
        <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] min-w-0">
          <div className="flex items-start justify-between gap-3.5 mb-[17px] flex-wrap">
            <div className="min-w-0">
              <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
                {t("employees:detail.accessControlsTab.title")}
              </div>
              <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px]">
                {t("employees:detail.accessControlsTab.subtitle")}
              </div>
            </div>
            <Button
              type="button"
              onClick={handleSaveAccessControls}
              disabled={savingAccessControls}
              className="h-[38px] rounded-[9px] px-3.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white text-[12px] font-semibold shrink-0"
            >
              {savingAccessControls ? t("common:saving") : t("employees:detail.profileTab.saveChanges")}
            </Button>
          </div>

          <div className="border border-black/[0.08] rounded-xl overflow-hidden">
            {/* Remote Access — wired */}
            <div className="px-[15px] py-3.5 border-b border-black/[0.055] bg-white">
              <div className="flex items-center justify-between gap-3.5">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-[#252529]">
                    {t("employees:detail.accessControlsTab.remoteAccess")}
                  </div>
                  <div className="text-[10.5px] text-[#8B8B92] mt-0.5 leading-snug">
                    {t("employees:detail.accessControlsTab.remoteAccessDesc")}
                  </div>
                </div>
                <UdToggle
                  on={employeeRemoteAccess}
                  aria-label={t("employees:detail.accessControlsTab.remoteAccess")}
                  onClick={() => setEmployeeRemoteAccess(!employeeRemoteAccess)}
                />
              </div>
              {employeeRemoteAccess && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                      {t("employees:detail.accessControlsTab.from")}
                    </div>
                    <Input
                      type="date"
                      value={employeeRemoteAccessFrom}
                      onChange={(e) => setEmployeeRemoteAccessFrom(e.target.value)}
                      className="h-9 text-[12px] rounded-[9px] border-black/10 bg-[#FBFBFA]"
                    />
                  </div>
                  <div>
                    <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                      {t("employees:detail.accessControlsTab.to")}
                    </div>
                    <Input
                      type="date"
                      value={employeeRemoteAccessTo}
                      onChange={(e) => setEmployeeRemoteAccessTo(e.target.value)}
                      className="h-9 text-[12px] rounded-[9px] border-black/10 bg-[#FBFBFA]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* On Leave — wired */}
            <div className="px-[15px] py-3.5 border-b border-black/[0.055] bg-white">
              <div className="flex items-center justify-between gap-3.5">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-[#252529]">
                    {t("employees:detail.accessControlsTab.markOnLeave")}
                  </div>
                  <div className="text-[10.5px] text-[#8B8B92] mt-0.5 leading-snug">
                    {t("employees:detail.accessControlsTab.markOnLeaveDesc")}
                  </div>
                </div>
                <UdToggle
                  on={employeeIsOnLeave}
                  aria-label={t("employees:detail.accessControlsTab.markOnLeave")}
                  onClick={() => setEmployeeIsOnLeave(!employeeIsOnLeave)}
                />
              </div>
              {employeeIsOnLeave && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                      {t("employees:detail.accessControlsTab.from")}
                    </div>
                    <Input
                      type="date"
                      value={employeeIsOnLeaveFrom}
                      onChange={(e) => setEmployeeIsOnLeaveFrom(e.target.value)}
                      className="h-9 text-[12px] rounded-[9px] border-black/10 bg-[#FBFBFA]"
                    />
                  </div>
                  <div>
                    <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                      {t("employees:detail.accessControlsTab.to")}
                    </div>
                    <Input
                      type="date"
                      value={employeeIsOnLeaveTo}
                      onChange={(e) => setEmployeeIsOnLeaveTo(e.target.value)}
                      className="h-9 text-[12px] rounded-[9px] border-black/10 bg-[#FBFBFA]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Task Based Logs & Manual Logged Hours (mutually exclusive) — employees, project managers & HR managers only */}
            {["employee", "project_manager", "hr_manager"].includes(employee?.role ?? "") && setEmployeeTaskTimerEnabled && (
              <>
                <div className="px-[15px] py-3.5 border-b border-black/[0.055] bg-white flex items-center justify-between gap-3.5">
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold text-[#252529]">
                      {t("employees:detail.accessControlsTab.taskTimer", { defaultValue: "Task Based Logs" })}
                    </div>
                    <div className="text-[10.5px] text-[#8B8B92] mt-0.5 leading-snug">
                      {t("employees:detail.accessControlsTab.taskTimerDesc", {
                        defaultValue:
                          "Track work with live task timers on assigned projects and tasks. Recorded time is locked and cannot be edited.",
                      })}
                    </div>
                  </div>
                  <UdToggle
                    on={employeeTaskTimerEnabled}
                    aria-label={t("employees:detail.accessControlsTab.taskTimer", { defaultValue: "Task Based Logs" })}
                    onClick={() => setEmployeeTaskTimerEnabled(!employeeTaskTimerEnabled)}
                  />
                </div>

                <div className="px-[15px] py-3.5 border-b border-black/[0.055] bg-white flex items-center justify-between gap-3.5">
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold text-[#252529]">
                      {t("employees:detail.accessControlsTab.manualLoggedHours", { defaultValue: "Manual Logged Hours" })}
                    </div>
                    <div className="text-[10.5px] text-[#8B8B92] mt-0.5 leading-snug">
                      {t("employees:detail.accessControlsTab.manualLoggedHoursDesc", {
                        defaultValue:
                          "Use the manual daily log workflow without task timers. The user can enter and edit logged hours directly.",
                      })}
                    </div>
                  </div>
                  <UdToggle
                    on={!employeeTaskTimerEnabled}
                    aria-label={t("employees:detail.accessControlsTab.manualLoggedHours", { defaultValue: "Manual Logged Hours" })}
                    onClick={() => setEmployeeTaskTimerEnabled(!employeeTaskTimerEnabled)}
                  />
                </div>
              </>
            )}

            {/* Require Assigned Tasks — shown only in Manual Logged Hours mode (or legacy manager role) */}
            {["employee", "project_manager", "hr_manager", "manager"].includes(employee?.role ?? "") &&
              (!["employee", "project_manager", "hr_manager"].includes(employee?.role ?? "") || !employeeTaskTimerEnabled) &&
              setEmployeeRestrictLogs && (
                <div className="px-[15px] py-3.5 border-b border-black/[0.055] bg-white flex items-center justify-between gap-3.5">
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold text-[#252529]">
                      {t("employees:detail.accessControlsTab.requireAssignedTasks")}
                    </div>
                    <div className="text-[10.5px] text-[#8B8B92] mt-0.5 leading-snug">
                      {t("employees:detail.accessControlsTab.requireAssignedTasksDesc")}
                    </div>
                  </div>
                  <UdToggle
                    on={employeeRestrictLogs}
                    aria-label={t("employees:detail.accessControlsTab.requireAssignedTasks")}
                    onClick={() => setEmployeeRestrictLogs(!employeeRestrictLogs)}
                  />
                </div>
              )}

            {/* Overtime — read-only */}
            <div className="px-[15px] py-3.5 border-b border-black/[0.055] bg-white flex items-center justify-between gap-3.5">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-[#252529]">
                  {t("employees:detail.accessControlsTab.overtimeLogging")}
                </div>
                <div className="text-[10.5px] text-[#8B8B92] mt-0.5 leading-snug">
                  {t("employees:detail.accessControlsTab.overtimeLoggingDesc")}
                </div>
              </div>
              <span
                className={cn(
                  "inline-flex items-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold whitespace-nowrap shrink-0",
                  otAllowed ? "bg-[#DFF6E4] text-[#1B8A46]" : "bg-[#F1F1F3] text-[#66666D]"
                )}
              >
                {otAllowed
                  ? t("employees:detail.accessControlsTab.allowed")
                  : t("employees:detail.accessControlsTab.disabled")}
              </span>
            </div>

            {/* Historical log editing — read-only */}
            <div className="px-[15px] py-3.5 bg-white flex items-center justify-between gap-3.5">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-[#252529]">
                  {t("employees:detail.accessControlsTab.historicalLogEditing")}
                </div>
                <div className="text-[10.5px] text-[#8B8B92] mt-0.5 leading-snug">
                  {t("employees:detail.accessControlsTab.historicalLogEditingDesc", {
                    days: formatNumber(effectiveEditDays),
                  })}
                </div>
              </div>
              <span className="inline-flex items-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold bg-[#F1F1F3] text-[#66666D] whitespace-nowrap shrink-0">
                {t("employees:detail.accessControlsTab.configured")}
              </span>
            </div>
          </div>
        </section>

        {showPasswordCard && setAdminNewPassword && setAdminConfirmPassword && handleUpdatePassword && (
          <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] min-w-0">
            <div className="mb-[17px]">
              <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
                {t("employees:detail.profileTab.securityTitle")}
              </div>
              <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px]">
                {t("employees:detail.profileTab.securitySub")}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                  {t("employees:detail.profileTab.newPassword")}
                </div>
                <PasswordInput
                  value={adminNewPassword}
                  onChange={(e) => setAdminNewPassword(e.target.value)}
                  placeholder={t("employees:detail.profileTab.newPasswordPlaceholder")}
                  showStrength
                  className="h-9 rounded-[9px] border-black/10 bg-[#FBFBFA] text-[12.5px]"
                />
              </div>
              <div>
                <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                  {t("employees:detail.profileTab.confirmPassword")}
                </div>
                <PasswordInput
                  value={adminConfirmPassword}
                  onChange={(e) => setAdminConfirmPassword(e.target.value)}
                  placeholder={t("employees:detail.profileTab.confirmPasswordPlaceholder")}
                  className="h-9 rounded-[9px] border-black/10 bg-[#FBFBFA] text-[12.5px]"
                />
              </div>
            </div>
            {adminPwError ? (
              <p className="text-[11px] text-[#C23A3A] mt-2.5">{adminPwError}</p>
            ) : null}
            <div className="flex justify-end mt-3.5">
              <Button
                type="button"
                onClick={handleUpdatePassword}
                disabled={settingPassword}
                className="h-[38px] rounded-[9px] px-3.5 bg-[#17171A] hover:bg-[#2C2C31] text-white text-[12px] font-semibold"
              >
                {settingPassword
                  ? t("employees:detail.profileTab.updating")
                  : t("employees:detail.profileTab.updatePassword")}
              </Button>
            </div>
          </section>
        )}
      </div>

      <div className="flex flex-col gap-4 min-w-0">
        <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px]">
          <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
            {t("employees:detail.accessControlsTab.summaryTitle")}
          </div>
          <div className="mt-3.5 flex flex-col">
            <div className="flex items-center justify-between gap-3 py-2.5 border-b border-black/[0.055]">
              <span className="text-[11px] text-[#8B8B92]">
                {t("employees:detail.accessControlsTab.accountStatus")}
              </span>
              <span className="text-[11.5px] font-semibold text-[#4B4B52]">{tStatus(employee?.status)}</span>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5 border-b border-black/[0.055]">
              <span className="text-[11px] text-[#8B8B92]">
                {t("employees:detail.accessControlsTab.appRole")}
              </span>
              <span className="text-[11.5px] font-semibold text-[#4B4B52]">{tRole(employee?.role)}</span>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5 border-b border-black/[0.055]">
              <span className="text-[11px] text-[#8B8B92]">
                {t("employees:detail.accessControlsTab.remote")}
              </span>
              <span className="text-[11.5px] font-semibold text-[#4B4B52]">
                {employeeRemoteAccess
                  ? t("employees:detail.accessControlsTab.enabled")
                  : t("employees:detail.accessControlsTab.disabled")}
              </span>
            </div>
            {["employee", "project_manager", "hr_manager"].includes(employee?.role ?? "") && (
              <div className="flex items-center justify-between gap-3 py-2.5 border-b border-black/[0.055]">
                <span className="text-[11px] text-[#8B8B92]">
                  {t("employees:detail.accessControlsTab.loggingMode", { defaultValue: "Logging mode" })}
                </span>
                <span className="text-[11.5px] font-semibold text-[#4B4B52]">
                  {employeeTaskTimerEnabled
                    ? t("employees:detail.accessControlsTab.taskTimer", { defaultValue: "Task Based Logs" })
                    : t("employees:detail.accessControlsTab.manualLoggedHours", { defaultValue: "Manual Logged Hours" })}
                </span>
              </div>
            )}
            {["employee", "project_manager", "hr_manager", "manager"].includes(employee?.role ?? "") &&
              (!["employee", "project_manager", "hr_manager"].includes(employee?.role ?? "") || !employeeTaskTimerEnabled) && (
                <div className="flex items-center justify-between gap-3 py-2.5 border-b border-black/[0.055]">
                  <span className="text-[11px] text-[#8B8B92]">
                    {t("employees:detail.accessControlsTab.requireAssignedTasks")}
                  </span>
                  <span className="text-[11.5px] font-semibold text-[#4B4B52]">
                    {employeeRestrictLogs
                      ? t("employees:detail.accessControlsTab.enabled")
                      : t("employees:detail.accessControlsTab.disabled")}
                  </span>
                </div>
              )}
            <div className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-[11px] text-[#8B8B92]">
                {t("employees:detail.accessControlsTab.leaveOverride")}
              </span>
              <span className="text-[11.5px] font-semibold text-[#4B4B52]">
                {employeeIsOnLeave
                  ? t("employees:detail.accessControlsTab.onLeave")
                  : t("employees:detail.accessControlsTab.working")}
              </span>
            </div>
          </div>
        </section>

        <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px]">
          <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
            {t("employees:detail.accessControlsTab.governanceTitle")}
          </div>
          <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px]">
            {t("employees:detail.accessControlsTab.governanceSub")}
          </div>
          <div className="mt-[13px] rounded-[11px] border border-[#F2C9B7] bg-[#FFF9F6] px-3.5 py-3 text-[11px] text-[#9C7768] leading-snug">
            {t("employees:detail.accessControlsTab.governanceNotice")}
          </div>
        </section>
      </div>
    </div>
  );
}
