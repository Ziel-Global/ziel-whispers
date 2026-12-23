/**
 * Admin user-detail — Profile tab body (ud-* layout from zielAdmin mock).
 *
 * IMPLEMENTED (wired):
 *   - KPI row from employment_type, shift, employeeProjects, monthlyStats
 *   - Profile & Employment + Work Schedule forms (react-hook-form → users upsert)
 *   - Employee Snapshot (status/role/department + employee_skills count)
 *   - Night Shift / Overtime toggles bound to form fields
 *
 * FRONTEND TEMPLATE ONLY:
 *   - Account & Activity (last login / last work log / manager / location)
 *   - Recent Admin Changes timeline
 *
 * DEFERRED:
 *   - Page header ud-* restyle (back / avatar / Oversight / Deactivate)
 *   - Other tab bodies (Skills, Projects, Work Logs, …)
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { UseFormReturn } from "react-hook-form";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { MetricCard } from "@/components/ui/metric-card";
import { Input } from "@/components/ui/input";
import { LocalizedInput } from "@/components/ui/localized-field";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AvatarUpload } from "@/components/employee/AvatarUpload";
import { WorkingDaysSelector } from "@/components/employee/WorkingDaysSelector";
import { formatTime12h } from "@/hooks/useWorkSettings";
import { adminSchema, EMP_TYPES, ROLES, REMINDER_OPTIONS } from "@/hooks/useEmployeeProfileData";
import { useDepartments } from "@/hooks/useDepartments";
import { supabase } from "@/integrations/supabase/client";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { formatDate, formatHours, formatNumber, formatPercent, toArabicDigits } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const inputClass =
  "h-10 rounded-[9px] border-black/10 bg-[#FBFBFA] px-[11px] text-[12.5px] font-medium text-[#3F3F45] focus-visible:bg-white focus-visible:border-[#EB5A1E] focus-visible:ring-[3px] focus-visible:ring-[#EB5A1E]/10";
const selectTriggerClass =
  "h-10 rounded-[9px] border-black/10 bg-[#FBFBFA] px-[11px] text-[12.5px] font-medium text-[#3F3F45] focus:ring-[3px] focus:ring-[#EB5A1E]/10 data-[placeholder]:text-[#3F3F45]";

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-[11.5px] font-bold text-[#39393F] mb-[7px]">{children}</div>;
}

function FieldHelp({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] text-[#9A9AA0] leading-normal mt-1.5">{children}</p>;
}

function UdToggle({
  on,
  disabled,
  onClick,
  "aria-label": ariaLabel,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  "aria-label": string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "relative w-[38px] h-[22px] rounded-[20px] shrink-0 transition-colors disabled:opacity-50",
        on ? "bg-[#17171A]" : "bg-[#E5E5E8]"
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

import { empTypeLabel, roleLabel, statusLabel } from "@/lib/constants";

export interface EmployeeProfileTabProps {
  employee: any;
  avatarUrl: string;
  isOwnProfile: boolean;
  canEdit: boolean;
  saving: boolean;
  setAvatarFile: (file: File | null) => void;
  form: UseFormReturn<z.infer<typeof adminSchema>>;
  onSubmit: (data: z.infer<typeof adminSchema>) => Promise<void>;
  employeeProjects?: any[];
  monthlyStats?: {
    expectedHours: number;
    loggedHours: number;
    unloggedHours: number;
    overtimeHours: number;
    overtimeEnabled: boolean;
  };
  showPasswordCard?: boolean;
  adminNewPassword?: string;
  setAdminNewPassword?: (v: string) => void;
  adminConfirmPassword?: string;
  setAdminConfirmPassword?: (v: string) => void;
  adminPwError?: string;
  settingPassword?: boolean;
  handleUpdatePassword?: () => Promise<void>;
  fullNameTranslated?: string;
  setFullNameTranslated?: (v: string) => void;
}

export function EmployeeProfileTab({
  employee,
  avatarUrl,
  isOwnProfile,
  canEdit,
  saving,
  setAvatarFile,
  form,
  onSubmit,
  employeeProjects = [],
  monthlyStats,
  showPasswordCard = false,
  adminNewPassword = "",
  setAdminNewPassword,
  adminConfirmPassword = "",
  setAdminConfirmPassword,
  adminPwError = "",
  settingPassword = false,
  handleUpdatePassword,
  fullNameTranslated = "",
  setFullNameTranslated,
}: EmployeeProfileTabProps) {
  const { t } = useTranslation(["employees", "common"]);
  const features = useTenantFeatures();
  const { data: globalShiftDefaults } = useQuery({
    queryKey: ["system-settings-global"],
    queryFn: async () => {
      const { data } = await supabase
        .from("system_settings")
        .select("key, value")
        .in("key", ["default_shift_start", "default_shift_end"]);
      const map: Record<string, string> = {};
      (data || []).forEach((s) => {
        map[s.key] = s.value;
      });
      return map;
    },
    staleTime: 30000,
  });
  const defaultShiftStart = globalShiftDefaults?.default_shift_start || "";
  const defaultShiftEnd = globalShiftDefaults?.default_shift_end || "";

  const { data: skillsCount = 0 } = useQuery({
    queryKey: ["employee-skills-count", employee?.id],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("employee_skills" as any)
        .select("id", { count: "exact", head: true })
        .eq("user_id", employee.id);
      if (error) return 0;
      return count || 0;
    },
    enabled: !!employee?.id,
  });

  const watchEmpType = form.watch("employment_type");
  const watchShiftStart = form.watch("shift_start");
  const watchShiftEnd = form.watch("shift_end");
  const watchJoin = form.watch("join_date");
  const watchDept = form.watch("department");
  const watchRole = form.watch("role");

  const { departmentNames, isLoading: loadingDepartments } = useDepartments();

  const activeProjects = useMemo(
    () => employeeProjects.filter((p) => p.status === "active" || !p.status),
    [employeeProjects]
  );

  const loggedPct = useMemo(() => {
    if (!monthlyStats || monthlyStats.expectedHours <= 0) return 0;
    return Math.round((monthlyStats.loggedHours / monthlyStats.expectedHours) * 100);
  }, [monthlyStats]);

  const joinLabel = watchJoin
    ? formatDate(new Date(watchJoin + "T00:00:00"), "dd/MM/yyyy")
    : employee?.join_date
      ? formatDate(new Date(employee.join_date + "T00:00:00"), "dd/MM/yyyy")
      : "—";

  const status = employee?.status || "active";
  const tEmpType = (v: string) => t(`employees:list.empTypes.${v}`, { defaultValue: empTypeLabel(v) });
  const tRole = (v: string) => t(`employees:list.roles.${v}`, { defaultValue: roleLabel(v) });
  const tStatus = (v: string) => t(`employees:list.statuses.${v}`, { defaultValue: statusLabel(v) });

  const statusPillClass =
    status === "active"
      ? "bg-[#DFF6E4] text-[#1B8A46]"
      : status === "pending"
        ? "bg-[#FDF3E3] text-[#A9720B]"
        : "bg-[#F1F1F3] text-[#66666D]";

  return (
    <div className="flex flex-col gap-4 w-full min-w-0">
      {/* KPI row */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${features.isAttendanceOnly ? "xl:grid-cols-2" : "xl:grid-cols-4"} gap-3`}>
        <MetricCard
          className="rounded-[13px] p-[15px]"
          label={t("employees:detail.profileTab.kpiEmployment")}
          value={tEmpType(watchEmpType || employee?.employment_type || "full-time")}
          sub={t("employees:detail.profileTab.employeeSince", { date: joinLabel })}
        />
        <MetricCard
          className="rounded-[13px] p-[15px]"
          label={t("employees:detail.profileTab.kpiCurrentShift")}
          value={toArabicDigits(`${formatTime12h(watchShiftStart)}–${formatTime12h(watchShiftEnd)}`)}
          sub={
            employee?.has_custom_shift
              ? t("employees:detail.profileTab.customShiftOverride")
              : t("employees:detail.profileTab.globalShiftDefaults")
          }
        />
        {features.projects && (
          <MetricCard
            className="rounded-[13px] p-[15px]"
            label={t("employees:detail.profileTab.kpiActiveProjects")}
            value={formatNumber(activeProjects.length)}
            sub={t(
              employeeProjects.length === 1
                ? "employees:detail.profileTab.totalAssignments"
                : "employees:detail.profileTab.totalAssignmentsPlural",
              { count: formatNumber(employeeProjects.length) }
            )}
          />
        )}
        {features.logs && (
          <MetricCard
            className="rounded-[13px] p-[15px]"
            label={t("employees:detail.profileTab.kpiLoggedMonth")}
            value={formatHours(Math.round(monthlyStats?.loggedHours ?? 0))}
            sub={t("employees:detail.profileTab.ofExpected", {
              pct: formatPercent(loggedPct),
              hours: formatHours(Math.round(monthlyStats?.expectedHours ?? 0)),
            })}
          />
        )}
      </div>

      <div className="grid grid-cols-1 min-[1100px]:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start w-full min-w-0">
        {/* Main: forms */}
        <div className="flex flex-col gap-4 min-w-0">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4 min-w-0">
            {isOwnProfile ? (
              <div className="bg-white border border-black/[0.08] rounded-[14px] p-[18px]">
                <AvatarUpload currentUrl={avatarUrl} onFileChange={setAvatarFile} />
              </div>
            ) : null}

            {/* Profile & Employment */}
            <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] min-w-0">
              <div className="flex items-start justify-between gap-3.5 mb-[17px]">
                <div>
                  <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
                    {t("employees:detail.profileTab.sectionTitle")}
                  </div>
                  <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px]">
                    {t("employees:detail.profileTab.sectionSub")}
                  </div>
                </div>
                <span className={cn("text-[11px] font-bold px-[9px] py-[3px] rounded-[20px] whitespace-nowrap", statusPillClass)}>
                  {t("employees:detail.profileTab.statusEmployee", { status: tStatus(status) })}
                </span>
              </div>

              {!isOwnProfile && (
                <div className="flex items-center gap-3 mb-4">
                  <Avatar className="h-11 w-11 rounded-xl">
                    <AvatarImage src={avatarUrl} />
                    <AvatarFallback className="rounded-xl bg-[#DFF6E4] text-[#1B8A46] font-extrabold text-sm">
                      {employee?.full_name?.charAt(0)}
                    </AvatarFallback>
                  </Avatar>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3.5">
                <FormField
                  control={form.control}
                  name="full_name"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.fullName")}</FieldLabel>
                      <FormControl>
                        {setFullNameTranslated ? (
                          <LocalizedInput
                            value={field.value}
                            onChange={field.onChange}
                            translatedValue={fullNameTranslated}
                            onTranslatedChange={setFullNameTranslated}
                            disabled={!canEdit}
                            className={inputClass}
                          />
                        ) : (
                          <Input {...field} disabled={!canEdit} className={inputClass} />
                        )}
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.email")}</FieldLabel>
                      <FormControl>
                        <Input {...field} disabled={!canEdit} className={inputClass} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.phone")}</FieldLabel>
                      <FormControl>
                        <Input {...field} disabled={!canEdit} className={inputClass} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="designation"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.designation")}</FieldLabel>
                      <FormControl>
                        <Input {...field} disabled={!canEdit} className={inputClass} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="department"
                  render={({ field }) => {
                    const hasLegacyValue =
                      Boolean(field.value) &&
                      !departmentNames.includes(field.value);
                    return (
                      <FormItem className="min-w-0 space-y-0">
                        <FieldLabel>{t("employees:detail.profileTab.department")}</FieldLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value}
                          disabled={!canEdit || (loadingDepartments && !hasLegacyValue)}
                        >
                          <FormControl>
                            <SelectTrigger className={selectTriggerClass}>
                              <SelectValue placeholder={t("employees:create.selectDepartment")} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {hasLegacyValue && (
                              <SelectItem value={field.value} disabled>
                                {t("employees:detail.profileTab.legacyReassign", { dept: field.value })}
                              </SelectItem>
                            )}
                            {departmentNames.map((d) => (
                              <SelectItem key={d} value={d}>
                                {d}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {canEdit && !loadingDepartments && departmentNames.length === 0 && (
                          <p className="text-[11px] text-amber-700 mt-1">
                            {t("employees:detail.profileTab.noDeptsConfigured")}
                          </p>
                        )}
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />
                <FormField
                  control={form.control}
                  name="join_date"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.joinDate")}</FieldLabel>
                      <FormControl>
                        <Input {...field} type="date" disabled={!canEdit} className={inputClass} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="employment_type"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.employmentType")}</FieldLabel>
                      <Select onValueChange={field.onChange} value={field.value} disabled={!canEdit}>
                        <FormControl>
                          <SelectTrigger className={selectTriggerClass}>
                            <SelectValue>
                              <span>{tEmpType(field.value)}</span>
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {EMP_TYPES.map((et) => (
                            <SelectItem key={et} value={et}>
                              {tEmpType(et)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="role"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.role")}</FieldLabel>
                      <Select onValueChange={field.onChange} value={field.value} disabled={!canEdit}>
                        <FormControl>
                          <SelectTrigger className={selectTriggerClass}>
                            <SelectValue>
                              <span>{tRole(field.value)}</span>
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {ROLES.map((r) => (
                            <SelectItem key={r} value={r}>
                              {tRole(r)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {canEdit ? (
                <div className="flex justify-end mt-[18px]">
                  <Button
                    type="submit"
                    disabled={saving}
                    className="h-[38px] rounded-[9px] px-3.5 bg-[#EB5A1E] hover:bg-[#C64715] border-[#EB5A1E] text-white text-[12px] font-semibold"
                  >
                    {saving ? t("employees:detail.profileTab.saving") : t("employees:detail.profileTab.saveChanges")}
                  </Button>
                </div>
              ) : !isOwnProfile ? (
                <p className="text-[11.5px] text-[#8B8B92] bg-[#F6F5F3] p-3 rounded-[9px] mt-4">
                  {t("employees:detail.profileTab.contactAdmin")}
                </p>
              ) : null}
            </section>

            {/* Work Schedule */}
            <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] min-w-0">
              <div className="flex items-start justify-between gap-3.5 mb-[17px]">
                <div>
                  <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
                    {t("employees:detail.profileTab.workScheduleTitle")}
                  </div>
                  <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px]">
                    {t("employees:detail.profileTab.workScheduleSub")}
                  </div>
                </div>
                <span className="inline-flex items-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold bg-[#F1F1F3] text-[#66666D] whitespace-nowrap">
                  {employee?.has_custom_shift
                    ? t("employees:detail.profileTab.overridesGlobal")
                    : t("employees:detail.profileTab.globalDefaultsBadge")}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3.5">
                <FormField
                  control={form.control}
                  name="shift_start"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.shiftStart")}</FieldLabel>
                      <FormControl>
                        <Input {...field} type="time" disabled={!canEdit} className={inputClass} />
                      </FormControl>
                      <FieldHelp>
                        {t("employees:detail.profileTab.globalDefault", {
                          time: toArabicDigits(formatTime12h(defaultShiftStart)),
                        })}
                      </FieldHelp>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="shift_end"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.shiftEnd")}</FieldLabel>
                      <FormControl>
                        <Input {...field} type="time" disabled={!canEdit} className={inputClass} />
                      </FormControl>
                      <FieldHelp>
                        {t("employees:detail.profileTab.globalDefault", {
                          time: toArabicDigits(formatTime12h(defaultShiftEnd)),
                        })}
                      </FieldHelp>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="reminder_offset_minutes"
                  render={({ field }) => (
                    <FormItem className="min-w-0 space-y-0">
                      <FieldLabel>{t("employees:detail.profileTab.reminderOffset")}</FieldLabel>
                      <Select
                        onValueChange={(v) => field.onChange(Number(v))}
                        value={String(field.value)}
                        disabled={!canEdit}
                      >
                        <FormControl>
                          <SelectTrigger className={selectTriggerClass}>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {REMINDER_OPTIONS.map((m) => (
                            <SelectItem key={m} value={String(m)}>
                              {t("employees:create.minutes", { count: formatNumber(m) })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="sm:col-span-2">
                  <WorkingDaysSelector
                    variant="profile"
                    workingDaysCount={form.watch("working_days")}
                    selectedDays={form.watch("working_days_of_week") || []}
                    onCountChange={(count) => {
                      form.setValue("working_days", count, { shouldDirty: true, shouldValidate: true });
                      form.trigger("working_days_of_week");
                    }}
                    onSelectedDaysChange={(days) => {
                      form.setValue("working_days_of_week", days, { shouldDirty: true, shouldValidate: true });
                    }}
                    disabled={!canEdit}
                    countError={form.formState.errors.working_days?.message}
                    daysError={form.formState.errors.working_days_of_week?.message}
                  />
                </div>
              </div>

              <div className="mt-2.5">
                <FormField
                  control={form.control}
                  name="is_night_shift"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between gap-3.5 py-[11px] border-b border-black/[0.055] space-y-0">
                      <div>
                        <div className="text-[10px] font-semibold text-[#17171A]">
                          {t("employees:detail.profileTab.nightShift")}
                        </div>
                        <div className="text-[8.3px] text-[#96969D] mt-0.5 leading-snug">
                          {t("employees:detail.profileTab.nightShiftDesc")}
                        </div>
                      </div>
                      <UdToggle
                        on={!!field.value}
                        disabled={!canEdit}
                        aria-label={t("employees:detail.profileTab.nightShift")}
                        onClick={() => canEdit && field.onChange(!field.value)}
                      />
                    </FormItem>
                  )}
                />
                {features.logs && (
                <FormField
                  control={form.control}
                  name="overtime_enabled"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between gap-3.5 py-[11px] space-y-0">
                      <div>
                        <div className="text-[10px] font-semibold text-[#17171A]">
                          {t("employees:detail.profileTab.overtimeEnabled")}
                        </div>
                        <div className="text-[8.3px] text-[#96969D] mt-0.5 leading-snug">
                          {t("employees:detail.profileTab.overtimeDesc")}
                        </div>
                      </div>
                      <UdToggle
                        on={!!field.value}
                        disabled={!canEdit}
                        aria-label={t("employees:detail.profileTab.overtimeEnabled")}
                        onClick={() => canEdit && field.onChange(!field.value)}
                      />
                    </FormItem>
                  )}
                />
                )}
              </div>
            </section>
          </form>
        </Form>

        {features.isAttendanceOnly &&
          showPasswordCard &&
          setAdminNewPassword &&
          setAdminConfirmPassword &&
          handleUpdatePassword && (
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

        {/* Sidebar */}
        <div className="flex flex-col gap-4 min-w-0">
          {/* Employee Snapshot — wired */}
          <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px]">
            <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
              {t("employees:detail.profileTab.snapshotTitle")}
            </div>
            <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px]">
              {t("employees:detail.profileTab.snapshotSub")}
            </div>
            <div className="grid grid-cols-2 gap-2.5 mt-3.5">
              <div className="bg-[#F8F7F6] border border-black/[0.05] rounded-[10px] p-2.5 min-w-0">
                <div className="text-[9px] font-semibold text-[#A0A0A7] uppercase tracking-wide">
                  {t("employees:detail.profileTab.status")}
                </div>
                <div className="text-[12.5px] font-bold text-[#252529] mt-1 truncate">{tStatus(status)}</div>
              </div>
              <div className="bg-[#F8F7F6] border border-black/[0.05] rounded-[10px] p-2.5 min-w-0">
                <div className="text-[9px] font-semibold text-[#A0A0A7] uppercase tracking-wide">
                  {t("employees:detail.profileTab.role")}
                </div>
                <div className="text-[12.5px] font-bold text-[#252529] mt-1 truncate">
                  {tRole(watchRole || employee?.role || "employee")}
                </div>
              </div>
              <div className="bg-[#F8F7F6] border border-black/[0.05] rounded-[10px] p-2.5 min-w-0">
                <div className="text-[9px] font-semibold text-[#A0A0A7] uppercase tracking-wide">
                  {t("employees:detail.profileTab.department")}
                </div>
                <div className="text-[12.5px] font-bold text-[#252529] mt-1 truncate">
                  {watchDept || employee?.department || "—"}
                </div>
              </div>
              {!features.isAttendanceOnly && (
                <div className="bg-[#F8F7F6] border border-black/[0.05] rounded-[10px] p-2.5 min-w-0">
                  <div className="text-[9px] font-semibold text-[#A0A0A7] uppercase tracking-wide">
                    {t("employees:detail.profileTab.skills")}
                  </div>
                  <div className="text-[12.5px] font-bold text-[#252529] mt-1 truncate">
                    {formatNumber(skillsCount)}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/*
            IMPLEMENTED: Account & Activity UI matching mock info list.
            REMAINING: Wire last login (auth/session), last work log (daily_logs),
            manager assignment, and location/onsite status from real data sources.
          */}
          <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px]">
            <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
              {t("employees:detail.profileTab.accountActivityTitle")}
            </div>
            <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px]">
              {t("employees:detail.profileTab.accountActivitySub")}
            </div>
            <div className="mt-3.5 flex flex-col">
              <div className="flex items-center justify-between gap-3 py-2.5 border-b border-black/[0.055]">
                <span className="text-[11px] text-[#8B8B92]">{t("employees:detail.profileTab.lastLogin")}</span>
                <span className="text-[11.5px] font-semibold text-[#3F3F45]">—</span>
              </div>
              {features.logs && (
                <div className="flex items-center justify-between gap-3 py-2.5 border-b border-black/[0.055]">
                  <span className="text-[11px] text-[#8B8B92]">{t("employees:detail.profileTab.lastWorkLog")}</span>
                  <span className="text-[11.5px] font-semibold text-[#3F3F45]">—</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3 py-2.5 border-b border-black/[0.055]">
                <span className="text-[11px] text-[#8B8B92]">{t("employees:detail.profileTab.manager")}</span>
                <span className="text-[11.5px] font-semibold text-[#3F3F45]">—</span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-[11px] text-[#8B8B92]">{t("employees:detail.profileTab.location")}</span>
                <span className="text-[11.5px] font-semibold text-[#3F3F45]">—</span>
              </div>
            </div>
          </section>

          {/*
            IMPLEMENTED: Recent Admin Changes timeline UI matching mock.
            REMAINING: Query audit_logs for this user (shift/project/access changes)
            and render real actor + timestamp rows.
          */}
          {features.audit && (
            <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px]">
              <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
                {t("employees:detail.profileTab.recentChangesTitle")}
              </div>
              <div className="flex flex-col gap-2.5 mt-[13px]">
                <div className="flex gap-[9px]">
                  <span className="w-[7px] h-[7px] rounded-full bg-[#EB5A1E] mt-[5px] shrink-0" />
                  <div>
                    <div className="text-[11.5px] font-semibold text-[#252529]">
                      {t("employees:detail.profileTab.noRecentChanges")}
                    </div>
                    <div className="text-[10px] text-[#9A9AA0] mt-0.5 leading-normal">
                      {t("employees:detail.profileTab.recentChangesSub")}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
