import { useState, useMemo, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { employeesApi } from "@/lib/api/employees";
import { settingsApi } from "@/lib/api/settings";
import { storageApi } from "@/lib/api/storage";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { useWorkSettings, getPKTDateString, formatPKTTime } from "@/hooks/useWorkSettings";
import { addDaysToDateStr, getActiveHourlyLeave, getFullDayLeaveForDate } from "@/lib/hourlyLeave";
import { useServerClock } from "@/hooks/useServerClock";
import { toast } from "sonner";
import { format } from "date-fns";
import i18n from "@/i18n";
import { fetchCapacityFullDates, formatFullDates } from "@/lib/leaveCapacity";
import { formatHours, getAvatarUrl, MISC_PROJECT_ID } from "@/lib/utils";
import {
  countWorkingDaysInRange,
  DEFAULT_WORKING_DAYS_COUNT,
  DEFAULT_WORKING_DAYS_OF_WEEK,
  isWorkingDay,
  normalizeWorkingDaysOfWeek,
} from "@/lib/workingDays";

import { EMP_TYPES, ROLES, REMINDER_OPTIONS } from "@/lib/constants";
export { EMP_TYPES, ROLES, REMINDER_OPTIONS };

export const adminSchema = z.object({
  full_name: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().optional().refine((v) => !v || /^03\d{9}$/.test(v), "Please enter a valid Pakistani phone number (03XXXXXXXXX)"),
  designation: z.string().min(1).max(100),
  department: z.string().min(1),
  join_date: z.string().min(1),
  employment_type: z.string().min(1),
  role: z.string().min(1),
  shift_start: z.string(),
  shift_end: z.string(),
  reminder_offset_minutes: z.number(),
  is_night_shift: z.boolean(),
  working_days: z.number().int().min(1, "Min 1 day").max(7, "Max 7 days"),
  working_days_of_week: z.array(z.number().int().min(0).max(6)).min(1, "Select at least 1 working day"),
  overtime_enabled: z.boolean(),
}).refine((data) => new Set(data.working_days_of_week).size === data.working_days, {
  message: "Number of selected working days must match the chosen working days count",
  path: ["working_days_of_week"],
});

export const clientEditSchema = z.object({
  full_name: z.string().min(3, "Name must be between 3 and 60 characters").max(60).regex(/^[a-zA-Z\s.'-]+$/, "Name must contain only letters"),
  email: z.string().email("Please enter a valid email address").refine((v) => !/\s/.test(v), "No spaces allowed"),
  phone: z.string().optional().refine((v) => !v || /^03\d{9}$/.test(v), "Please enter a valid Pakistani phone number (03XXXXXXXXX)"),
  join_date: z.string().min(1, "Join date is required"),
  role: z.string().min(1, "Role is required"),
  project_ids: z.array(z.string()).optional(),
});

export function useEmployeeProfileData(id: string | undefined, onSaved?: () => void) {
  const { profile: myProfile } = useAuth();
  const { language } = useLanguage();
  const [fullNameTranslated, setFullNameTranslated] = useState("");
  const queryClient = useQueryClient();
  const { expectedDailyHours } = useWorkSettings();

  const [saving, setSaving] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [togglingOversight, setTogglingOversight] = useState(false);
  const [emailWarningOpen, setEmailWarningOpen] = useState(false);
  const [pendingEmail, setPendingEmail] = useState("");
  const [deleteLogId, setDeleteLogId] = useState<string | null>(null);
  const [selectedLogIds, setSelectedLogIds] = useState<Set<string>>(new Set());
  const [bulkDeleteLogOpen, setBulkDeleteLogOpen] = useState(false);
  const [adminNewPassword, setAdminNewPassword] = useState("");
  const [adminConfirmPassword, setAdminConfirmPassword] = useState("");
  const [adminPwError, setAdminPwError] = useState("");
  const [settingPassword, setSettingPassword] = useState(false);

  // Work Logs filters
  const [logDateFilter, setLogDateFilter] = useState("");
  const [logProjectFilter, setLogProjectFilter] = useState("all");
  const [logActivityFilter, setLogActivityFilter] = useState("all");

  // Logged Hours tab state
  const [loggedHoursMonth, setLoggedHoursMonth] = useState(() => getPKTDateString().slice(0, 7));

  // Feature 1 — Log Edit Days
  const [logEditDays, setLogEditDays] = useState<string>("");
  const [savingLogEditDays, setSavingLogEditDays] = useState(false);

  // Feature 2 — Access Controls
  const [employeeRemoteAccess, setEmployeeRemoteAccess] = useState(false);
  const [employeeRestrictLogs, setEmployeeRestrictLogs] = useState(true);
  const [employeeTaskTimerEnabled, setEmployeeTaskTimerEnabled] = useState(true);
  const [employeeRemoteAccessFrom, setEmployeeRemoteAccessFrom] = useState("");
  const [employeeRemoteAccessTo, setEmployeeRemoteAccessTo] = useState("");
  const [employeeIsOnLeave, setEmployeeIsOnLeave] = useState(false);
  const [employeeIsOnLeaveFrom, setEmployeeIsOnLeaveFrom] = useState("");
  const [employeeIsOnLeaveTo, setEmployeeIsOnLeaveTo] = useState("");
  const [savingAccessControls, setSavingAccessControls] = useState(false);

  const isAdmin = myProfile?.role === "admin";
  const isOwnProfile = myProfile?.id === id;

  const { data: employeeDetail, isLoading, error: employeeError, isFetched: clientProjectsLoaded } = useQuery({
    queryKey: ["employee", id],
    queryFn: async () => employeesApi.getById(id!),
    enabled: !!id,
  });

  const employee = employeeDetail?.employee;
  const clientProjectIds = employeeDetail?.clientProjectIds || [];

  // Work Logs for this employee
  const { data: workLogs = [] } = useQuery({
    queryKey: ["employee-work-logs", id, logDateFilter, logProjectFilter, logActivityFilter],
    queryFn: async () => {
      const res = await employeesApi.getWorkLogs(id!, {
        date: logDateFilter || undefined,
        projectId: logProjectFilter === MISC_PROJECT_ID ? "__misc__" : logProjectFilter,
        activity: logActivityFilter,
      });
      return res.logs || [];
    },
    enabled: !!id && isAdmin,
  });

  // Projects for display and filter
  const { data: employeeProjects = [] } = useQuery({
    queryKey: ["employee-projects-tab", id],
    queryFn: async () => {
      const res = await employeesApi.getProjects(id!);
      return res.projects || [];
    },
    enabled: !!id && isAdmin,
  });

  const totalLoggedHours = useMemo(() => workLogs.reduce((s: number, l: any) => s + Number(l.hours), 0), [workLogs]);

  // Global settings for shift comparison
  const { data: globalSettings } = useQuery({
    queryKey: ["system-settings-global"],
    queryFn: async () => {
      const res = await settingsApi.getSystemSettings([
        "default_shift_start",
        "default_shift_end",
      ]);
      return res.settings || {};
    },
  });

  // Client Member edit: available projects
  const { data: clientProjects = [] } = useQuery({
    queryKey: ["projects-list-for-client-member"],
    queryFn: async () => {
      const res = await employeesApi.getClientAssignableProjects();
      return res.projects || [];
    },
    enabled: !!employee && (employee.role === "client member" || employee.role === "client"),
  });

  const isClientMember = employee?.role === "client member" || employee?.role === "client";

  const clientEditForm = useForm<z.infer<typeof clientEditSchema>>({
    resolver: zodResolver(clientEditSchema),
    defaultValues: {
      full_name: "",
      email: "",
      phone: "",
      join_date: "",
      role: "client member",
      project_ids: [],
    },
  });

  useEffect(() => {
    if (employee && isClientMember) {
      clientEditForm.reset({
        full_name: employee.full_name || "",
        email: employee.email || "",
        phone: employee.phone || "",
        join_date: employee.join_date || new Date().toISOString().split("T")[0],
        role: employee.role || "client member",
        project_ids: clientProjectIds || [],
      });
      setFullNameTranslated(getFieldTranslation((employee as any).translations, "full_name", language));
    }
  }, [employee, clientProjectIds, isClientMember, clientEditForm, language]);

  // Logged Hours tab — month boundaries
  const [lhYear, lhMonth] = loggedHoursMonth.split("-").map(Number);
  const monthStart = `${loggedHoursMonth}-01`;
  const monthEnd = `${loggedHoursMonth}-${String(new Date(lhYear, lhMonth, 0).getDate()).padStart(2, "0")}`;

  const { data: monthlySummary } = useQuery({
    queryKey: ["employee-monthly-logs", id, monthStart, monthEnd],
    queryFn: async () => employeesApi.getMonthlySummary(id!, monthStart, monthEnd),
    enabled: !!id && isAdmin,
  });

  const monthlyLogs = monthlySummary?.monthlyLogs || [];
  const monthlyLeaves = monthlySummary?.monthlyLeaves || [];
  const monthlyAttendance = monthlySummary?.monthlyAttendance || [];

  const todayPKT = getPKTDateString();
  const { data: todayLeave = [] } = useQuery({
    queryKey: ["employee-today-leave", id, todayPKT],
    queryFn: async () => {
      const res = await employeesApi.getTodayLeave(id!, todayPKT);
      return (res.leaves || []) as any[];
    },
    enabled: !!id,
  });
  const { serverNowMs } = useServerClock(todayLeave);
  const hasAdminLeave = !!(
    employee?.is_on_leave &&
    (!employee.is_on_leave_from || employee.is_on_leave_from <= todayPKT) &&
    (!employee.is_on_leave_to || employee.is_on_leave_to >= todayPKT)
  );
  const isOnLeaveToday =
    !!getFullDayLeaveForDate(todayLeave, todayPKT) ||
    !!getActiveHourlyLeave(todayLeave, serverNowMs) ||
    hasAdminLeave;

  const monthlyStats = useMemo(() => {
    const wd = employee?.working_days || 5;
    const otEnabled = employee?.overtime_enabled ?? false;

    const rangeStart = new Date(monthStart + "T00:00:00");
    const rangeEnd = new Date(monthEnd + "T00:00:00");

    const leaveDates = new Set<string>();
    for (const leave of monthlyLeaves) {
      const ls = new Date(leave.start_date + "T00:00:00");
      const le = new Date(leave.end_date + "T00:00:00");
      const d = new Date(Math.max(ls.getTime(), rangeStart.getTime()));
      const dEnd = new Date(Math.min(le.getTime(), rangeEnd.getTime()));
      while (d <= dEnd) {
        leaveDates.add(format(d, "yyyy-MM-dd"));
        d.setDate(d.getDate() + 1);
      }
    }

    const hoursByDate: Record<string, number> = {};
    let logged = 0;
    let overtime = 0;
    let overtimeEntryCount = 0;
    for (const log of monthlyLogs) {
      const h = Number(log.hours);
      logged += h;
      if (log.is_overtime) {
        overtime += h;
        overtimeEntryCount += 1;
      }
      const dateKey = log.log_date as string;
      if (dateKey) hoursByDate[dateKey] = (hoursByDate[dateKey] || 0) + h;
    }

    // First clock-in / last clock-out per day (rows ordered by clock_in asc)
    const attByDate: Record<string, { clockIn: string | null; clockOut: string | null }> = {};
    for (const a of monthlyAttendance) {
      const prev = attByDate[a.date];
      attByDate[a.date] = {
        clockIn: prev?.clockIn ?? a.clock_in,
        clockOut: a.clock_out ?? prev?.clockOut ?? null,
      };
    }

    const workingDaysOfWeek = normalizeWorkingDaysOfWeek(
      (employee as any)?.working_days_of_week,
      employee?.working_days || 5
    );
    const workingDates: string[] = [];
    const weekdayDates: string[] = []; // working days incl. leave — every one gets a bar
    const cur = new Date(rangeStart);
    while (cur <= rangeEnd) {
      const dateKey = format(cur, "yyyy-MM-dd");
      if (isWorkingDay(dateKey, workingDaysOfWeek)) {
        weekdayDates.push(dateKey);
        if (!leaveDates.has(dateKey)) workingDates.push(dateKey);
      }
      cur.setDate(cur.getDate() + 1);
    }

    const workingDayCount = workingDates.length;
    const expected = workingDayCount * expectedDailyHours;
    const unloggedHours = Math.max(0, expected - logged);
    const coveragePct = expected > 0 ? Math.round((logged / expected) * 100) : 0;

    const peakDay = Math.max(expectedDailyHours, ...workingDates.map((d) => hoursByDate[d] || 0), 0);
    const scale = peakDay > 0 ? peakDay : expectedDailyHours || 8;

    const dailyBars = weekdayDates.map((dateKey) => {
      const hours = hoursByDate[dateKey] || 0;
      const att = attByDate[dateKey];
      const status: "present" | "absent" | "leave" | "upcoming" =
        att?.clockIn ? "present"
          : leaveDates.has(dateKey) ? "leave"
            : dateKey < todayPKT ? "absent"
              : "upcoming";
      const tooltip =
        status === "present" ? `${formatPKTTime(att!.clockIn)} – ${att!.clockOut ? formatPKTTime(att!.clockOut) : "Now"}`
          : status === "leave" ? "On Leave"
            : status === "absent" ? "Absent"
              : "";
      const fullBar = status === "absent" || status === "leave";
      return {
        date: dateKey,
        dayLabel: format(new Date(dateKey + "T00:00:00"), "d"),
        hours,
        heightPct: fullBar ? 100 : hours === 0 ? 2 : Math.max(2, Math.round((hours / scale) * 100)),
        isZero: hours === 0,
        status,
        tooltip,
      };
    });

    return {
      expectedHours: expected,
      loggedHours: logged,
      unloggedHours,
      overtimeHours: overtime,
      overtimeEnabled: otEnabled,
      workingDayCount,
      coveragePct,
      overtimeEntryCount,
      expectedDailyHours,
      dailyBars,
    };
  }, [monthStart, monthEnd, monthlyLogs, monthlyLeaves, monthlyAttendance, todayPKT, employee, expectedDailyHours]);

  const form = useForm<z.infer<typeof adminSchema>>({
    resolver: zodResolver(adminSchema),
    defaultValues: {
      full_name: employee?.full_name || "",
      email: employee?.email || "",
      phone: employee?.phone || "",
      designation: employee?.designation || "",
      department: employee?.department || "",
      join_date: employee?.join_date || "",
      employment_type: employee?.employment_type || "",
      role: employee?.role || "",
      shift_start: employee?.shift_start || "09:00",
      shift_end: employee?.shift_end || "17:00",
      reminder_offset_minutes: employee?.reminder_offset_minutes || 15,
      is_night_shift: employee?.is_night_shift ?? false,
      working_days: employee?.working_days || DEFAULT_WORKING_DAYS_COUNT,
      working_days_of_week: normalizeWorkingDaysOfWeek(
        (employee as any)?.working_days_of_week,
        employee?.working_days || DEFAULT_WORKING_DAYS_COUNT
      ),
      overtime_enabled: employee?.overtime_enabled ?? false,
    },
  });

  useEffect(() => {
    if (employee) {
      form.reset({
        full_name: employee.full_name || "",
        email: employee.email || "",
        phone: employee.phone || "",
        designation: employee.designation || "",
        department: employee.department || "",
        join_date: employee.join_date || "",
        employment_type: employee.employment_type || "",
        role: employee.role || "",
        shift_start: employee.shift_start || "09:00",
        shift_end: employee.shift_end || "17:00",
        reminder_offset_minutes: employee.reminder_offset_minutes || 15,
        is_night_shift: employee.is_night_shift ?? false,
        working_days: employee.working_days || DEFAULT_WORKING_DAYS_COUNT,
        working_days_of_week: normalizeWorkingDaysOfWeek(
          (employee as any).working_days_of_week,
          employee.working_days || DEFAULT_WORKING_DAYS_COUNT
        ),
        overtime_enabled: employee.overtime_enabled ?? false,
      });
      setLogEditDays(employee.log_edit_days?.toString() ?? "");
      setEmployeeRemoteAccess(employee.remote_access ?? false);
      setEmployeeRestrictLogs((employee as any).restrict_logs ?? true);
      setEmployeeTaskTimerEnabled((employee as any).task_timer_enabled ?? true);
      setEmployeeRemoteAccessFrom(getPKTDateString());
      setEmployeeRemoteAccessTo(getPKTDateString());
      setEmployeeIsOnLeave(employee.is_on_leave ?? isOnLeaveToday);
      setEmployeeIsOnLeaveFrom(employee.is_on_leave_from ?? "");
      setEmployeeIsOnLeaveTo(employee.is_on_leave_to ?? "");
      setFullNameTranslated(getFieldTranslation((employee as any).translations, "full_name", language));
    }
  }, [employee, form, isOnLeaveToday, language]);

  const avatarUrl = getAvatarUrl(employee?.avatar_url);
  const canEdit = isAdmin;

  const saveProfile = async (data: z.infer<typeof adminSchema>) => {
    if (!employee) return;
    setSaving(true);
    try {
      const globalShiftStart = globalSettings?.default_shift_start;
      const globalShiftEnd = globalSettings?.default_shift_end;
      if (!globalShiftStart || !globalShiftEnd) {
        toast.error("Default shift times are not configured. Please set them in Settings first.");
        setSaving(false);
        return;
      }
      const hasCustomShift = data.shift_start !== globalShiftStart || data.shift_end !== globalShiftEnd;

      const fullNameCheck = validateLocalizedField(data.full_name, fullNameTranslated, language, {
        required: true,
      });
      if (!fullNameCheck.valid) {
        toast.error(fullNameCheck.error);
        setSaving(false);
        return;
      }
      const nextTranslations = buildTranslationsPayload((employee as any).translations, language, {
        full_name: fullNameTranslated,
      });

      let avatarPath: string | undefined;
      if (avatarFile && isOwnProfile) {
        const uploaded = await storageApi.upload(avatarFile, "avatar", {
          targetUserId: employee.id,
        });
        avatarPath = uploaded.path;
      }

      await employeesApi.update(employee.id, {
        full_name: data.full_name,
        translations: nextTranslations,
        phone: data.phone || null,
        designation: data.designation,
        department: data.department,
        join_date: data.join_date,
        employment_type: data.employment_type,
        role: data.role,
        shift_start: data.shift_start,
        shift_end: data.shift_end,
        reminder_offset_minutes: data.reminder_offset_minutes,
        is_night_shift: data.is_night_shift,
        working_days: data.working_days,
        working_days_of_week: [...new Set(data.working_days_of_week)].sort((a, b) => a - b),
        overtime_enabled: data.overtime_enabled,
        has_custom_shift: hasCustomShift,
        ...(avatarPath ? { avatar_url: avatarPath } : {}),
      });

      toast.success("Profile updated");
      onSaved?.();
      queryClient.invalidateQueries({ queryKey: ["employee", id] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["all-employees"] });
      queryClient.invalidateQueries({ queryKey: ["project-members"] });
      queryClient.invalidateQueries({ queryKey: ["employee-projects"] });
      queryClient.invalidateQueries({ queryKey: ["employee-projects-tab", id] });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = async (data: z.infer<typeof adminSchema>) => {
    if (!employee) return;
    if (data.email !== employee.email) {
      setPendingEmail(data.email);
      setEmailWarningOpen(true);
      return;
    }
    await saveProfile(data);
  };

  const saveClientMemberProfile = async (data: z.infer<typeof clientEditSchema>) => {
    if (!employee) return;
    const fullNameCheck = validateLocalizedField(data.full_name, fullNameTranslated, language, {
      required: true,
    });
    if (!fullNameCheck.valid) {
      toast.error(fullNameCheck.error);
      return;
    }
    const nextTranslations = buildTranslationsPayload((employee as any).translations, language, {
      full_name: fullNameTranslated,
    });
    setSaving(true);
    try {
      let avatarPath: string | undefined;
      if (avatarFile && isOwnProfile) {
        const uploaded = await storageApi.upload(avatarFile, "avatar", {
          targetUserId: employee.id,
        });
        avatarPath = uploaded.path;
      }

      await employeesApi.update(employee.id, {
        full_name: data.full_name,
        translations: nextTranslations,
        email: data.email,
        phone: data.phone || null,
        join_date: data.join_date,
        role: data.role,
        ...(data.role === "client"
          ? { designation: "Client" }
          : data.role === "client member"
            ? { designation: "Client Member" }
            : {}),
        ...(avatarPath ? { avatar_url: avatarPath } : {}),
        ...(clientProjectsLoaded
          ? { sync_client_projects: true, project_ids: data.project_ids || [] }
          : {}),
      });

      toast.success("Client Member profile updated");
      onSaved?.();
      queryClient.invalidateQueries({ queryKey: ["employee", id] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["all-employees"] });
      queryClient.invalidateQueries({ queryKey: ["project-members"] });
      queryClient.invalidateQueries({ queryKey: ["employee-projects"] });
      queryClient.invalidateQueries({ queryKey: ["employee-projects-tab", id] });
      queryClient.invalidateQueries({ queryKey: ["client-member-projects", id] });
      queryClient.invalidateQueries({ queryKey: ["client-members-project-map"] });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const clientEditOnSubmit = async (data: z.infer<typeof clientEditSchema>) => {
    if (!employee) return;
    if (data.email !== employee.email) {
      setPendingEmail(data.email);
      setEmailWarningOpen(true);
      return;
    }
    await saveClientMemberProfile(data);
  };

  const confirmEmailChange = async () => {
    setEmailWarningOpen(false);
    setSaving(true);
    try {
      await employeesApi.updateEmail(employee!.id, pendingEmail);

      if (isClientMember) {
        const clientFormData = clientEditForm.getValues();
        clientFormData.email = pendingEmail;
        await saveClientMemberProfile(clientFormData);
      } else {
        const formData = form.getValues();
        formData.email = pendingEmail;
        await saveProfile(formData);
      }
    } catch (err: any) {
      toast.error(err.message);
      setSaving(false);
    }
  };

  const handleDeactivate = async () => {
    if (!employee) return;
    setDeactivating(true);
    try {
      await employeesApi.setStatus(employee.id, "deactivate");
      toast.success("Employee deactivated");
      queryClient.invalidateQueries({ queryKey: ["employee", id] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeactivating(false);
    }
  };

  const handleReactivate = async () => {
    if (!employee) return;
    setDeactivating(true);
    try {
      await employeesApi.setStatus(employee.id, "reactivate");
      toast.success("Employee reactivated");
      queryClient.invalidateQueries({ queryKey: ["employee", id] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeactivating(false);
    }
  };

  const handleOversightToggle = async () => {
    if (!employee) return;
    const newValue = !employee.is_oversight;
    setTogglingOversight(true);
    try {
      await employeesApi.setOversight(employee.id, newValue);
      toast.success(newValue ? "Employee marked as oversight" : "Oversight removed");
      queryClient.invalidateQueries({ queryKey: ["employee", id] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setTogglingOversight(false);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    try {
      await employeesApi.deleteWorkLog(logId);
      toast.success("Log entry deleted.");
      setDeleteLogId(null);
      queryClient.invalidateQueries({ queryKey: ["employee-work-logs"] });
      queryClient.invalidateQueries({ queryKey: ["employee-monthly-logs"] });
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  const handleBulkDeleteLogs = async () => {
    const ids = Array.from(selectedLogIds);
    if (!ids.length) return;
    try {
      await employeesApi.bulkDeleteWorkLogs(ids);
      toast.success(`${ids.length} log${ids.length > 1 ? "s" : ""} deleted`);
      setSelectedLogIds(new Set());
      setBulkDeleteLogOpen(false);
      queryClient.invalidateQueries({ queryKey: ["employee-work-logs"] });
      queryClient.invalidateQueries({ queryKey: ["employee-monthly-logs"] });
    } catch (error: any) {
      toast.error(error.message);
    }
  };

  const handleSaveLogEditDays = async () => {
    if (!employee) return;
    setSavingLogEditDays(true);
    try {
      await employeesApi.updateLogEditDays(
        employee.id,
        logEditDays === "" ? null : parseInt(logEditDays, 10)
      );
      toast.success("Log edit days updated");
      queryClient.invalidateQueries({ queryKey: ["employee", id] });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingLogEditDays(false);
    }
  };

  const handleSaveAccessControls = async () => {
    if (!employee) return;

    if (employeeRemoteAccess && (!employeeRemoteAccessFrom || !employeeRemoteAccessTo)) {
      toast.error("Please select both From and To dates for Remote Access.");
      return;
    }
    if (employeeIsOnLeave && (!employeeIsOnLeaveFrom || !employeeIsOnLeaveTo)) {
      toast.error("Please select both From and To dates for Mark as On Leave.");
      return;
    }

    setSavingAccessControls(true);
    try {
      await employeesApi.updateAccessControls(employee.id, {
        remote_access: employeeRemoteAccess,
        restrict_logs: employeeRestrictLogs,
        task_timer_enabled: employeeTaskTimerEnabled,
        remote_access_from: employeeRemoteAccess ? employeeRemoteAccessFrom : null,
        remote_access_to: employeeRemoteAccess ? employeeRemoteAccessTo : null,
        is_on_leave: employeeIsOnLeave,
        is_on_leave_from: employeeIsOnLeave ? employeeIsOnLeaveFrom : null,
        is_on_leave_to: employeeIsOnLeave ? employeeIsOnLeaveTo : null,
      });

      toast.success("Access controls updated and leave synced");

      // Admin grant overrides the daily leave limit; warn if the dates were already full
      if (employeeIsOnLeave && employeeIsOnLeaveFrom && employeeIsOnLeaveTo) {
        const full = await fetchCapacityFullDates("leave", employeeIsOnLeaveFrom, employeeIsOnLeaveTo, employee.id);
        if (full.length) toast.warning(i18n.t("leave:capacity.adminOverride", { dates: formatFullDates(full) }));
      }
      queryClient.invalidateQueries({ queryKey: ["employee", id] });
      queryClient.invalidateQueries({ queryKey: ["my-leave-requests"] });
      queryClient.invalidateQueries({ queryKey: ["my-used-leave-days"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-team-today"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingAccessControls(false);
    }
  };

  const exportWorkLogs = () => {
    const header = "Date,Project,Category,Hours,Description,Submitted At\n";
    const rows = workLogs.map((l: any) =>
      `"${l.log_date}","${l.projects?.name || ""}","${l.category}","${formatHours(Number(l.hours || 0))}","${l.description?.replace(/"/g, '""')}","${format(new Date(l.submitted_at), "h:mm a")}"`
    ).join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `work-logs-${employee?.full_name?.replace(/\s+/g, "-")}.csv`;
    a.click();
  };

  const handleUpdatePassword = async () => {
    setAdminPwError("");
    if (adminNewPassword.length < 8) { setAdminPwError("Password must be at least 8 characters"); return; }
    if (!/[0-9]/.test(adminNewPassword)) { setAdminPwError("Password must contain a number"); return; }
    if (!/[^a-zA-Z0-9]/.test(adminNewPassword)) { setAdminPwError("Password must contain a special character"); return; }
    if (adminNewPassword !== adminConfirmPassword) { setAdminPwError("Passwords do not match"); return; }
    setSettingPassword(true);
    try {
      await employeesApi.setPassword(id!, adminNewPassword);
      toast.success("Password updated successfully");
      setAdminNewPassword("");
      setAdminConfirmPassword("");
    } catch (err: any) {
      toast.error(err.message || "Failed to set password");
    } finally {
      setSettingPassword(false);
    }
  };

  return {
    id,
    myProfile,
    isAdmin,
    isOwnProfile,
    isClientMember,
    employee,
    isLoading,
    employeeError,
    workLogs,
    employeeProjects,
    totalLoggedHours,
    clientProjects,
    clientProjectIds,
    clientEditForm,
    clientEditOnSubmit,
    saving,
    avatarUrl,
    setAvatarFile,
    deactivating,
    togglingOversight,
    emailWarningOpen,
    setEmailWarningOpen,
    pendingEmail,
    confirmEmailChange,
    handleDeactivate,
    handleReactivate,
    handleOversightToggle,
    logDateFilter,
    setLogDateFilter,
    logProjectFilter,
    setLogProjectFilter,
    logActivityFilter,
    setLogActivityFilter,
    exportWorkLogs,
    deleteLogId,
    setDeleteLogId,
    handleDeleteLog,
    selectedLogIds,
    setSelectedLogIds,
    bulkDeleteLogOpen,
    setBulkDeleteLogOpen,
    handleBulkDeleteLogs,
    loggedHoursMonth,
    setLoggedHoursMonth,
    monthStart,
    monthlyStats,
    logEditDays,
    setLogEditDays,
    savingLogEditDays,
    handleSaveLogEditDays,
    employeeRemoteAccess,
    setEmployeeRemoteAccess,
    employeeRestrictLogs,
    setEmployeeRestrictLogs,
    employeeTaskTimerEnabled,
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
    form,
    onSubmit,
    fullNameTranslated,
    setFullNameTranslated,
    canEdit,
    adminNewPassword,
    setAdminNewPassword,
    adminConfirmPassword,
    setAdminConfirmPassword,
    adminPwError,
    settingPassword,
    handleUpdatePassword,
  };
}
