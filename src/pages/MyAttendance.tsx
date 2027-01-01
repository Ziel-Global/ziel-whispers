import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { attendanceApi } from "@/lib/api/attendance";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { useWorkSettings, formatShiftTimeLocal, formatLateness, getPKTISOString, formatPKTTime, isLogSubmissionLate } from "@/hooks/useWorkSettings";
import { isWorkingDay } from "@/lib/workingDays";
import { useServerClock } from "@/hooks/useServerClock";
import {
  formatHourlyLeaveWindow,
  getActiveHourlyLeave,
  getFullDayLeaveForDate,
  isFullDayLeave,
  calculateAttendanceLatenessWithLeaves,
} from "@/lib/hourlyLeave";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import {
  buildTranslationsPayload,
  getLocalizedText,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Clock, Coffee, LogIn, LogOut, ChevronLeft, ChevronRight, AlertTriangle, Loader2, CalendarOff, Play, PlusCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isSameDay, addMonths, subMonths } from "date-fns";
import { AttendanceHeader } from "@/components/employee/attendance/AttendanceHeader";
import { TodayAttendanceCard } from "@/components/employee/attendance/TodayAttendanceCard";
import { AttendanceCalendarCard } from "@/components/employee/attendance/AttendanceCalendarCard";
import { SessionHistoryList } from "@/components/employee/attendance/SessionHistoryList";
import {
  formatTimeInZone12h,
  resolveDeclaredLocalTimeToUtcIso,
} from "@/components/employee/attendance/attendanceFormatting";

export default function MyAttendancePage() {
  const { user, profile } = useAuth();
  const { language, isArabic, isFrench } = useLanguage();
  const { t } = useTranslation("attendance");
  const features = useTenantFeatures();
  const localizeMode = (mode?: string | null) => {
    if (mode === "onsite" || mode === "office") return t("my.onsite");
    if (mode === "remote" || mode === "wfh") return t("my.remote");
    return mode || "—";
  };
  const queryClient = useQueryClient();
  const {
    state: canonicalState,
    serverNowMs: sessionServerNowMs,
    attendanceElapsedSeconds,
    closingCountdownSeconds,
    isOffline,
    inFlightCommands,
    runIdempotentCommand,
    openClockOutFlow,
    openExtendSessionModal,
    refreshState,
  } = useWorkSession();
  const {
    shiftStart,
    shiftEnd,
    workingDays,
    workingDaysOfWeek,
    graceMinutes,
    onsiteLatitude,
    onsiteLongitude,
    geofenceRadiusMeters,
    geofenceEnabled,
    onsiteIp,
    onsiteIpEnabled,
    timezone: workSettingsTimezone,
    resolvedPolicy: settingsResolvedPolicy,
    policyResolution,
    policyConflict,
  } = useWorkSettings();
  const resolvedPolicy = (canonicalState?.policy as any) || settingsResolvedPolicy || null;
  const effectiveTimezone =
    canonicalState?.attendance?.iana_timezone ||
    resolvedPolicy?.iana_timezone ||
    workSettingsTimezone ||
    "Asia/Karachi";

  const verifiedIpRef = useRef<string | null>(null);
  const [workMode, setWorkMode] = useState("");
  const [declaredEndTime, setDeclaredEndTime] = useState("");
  const [notes, setNotes] = useState("");
  const [notesTranslated, setNotesTranslated] = useState("");
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [calMonth, setCalMonth] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [clockOutConfirmOpen, setClockOutConfirmOpen] = useState(false);
  const [lateConfirmOpen, setLateConfirmOpen] = useState(false);
  const [earlyClockOutInfo, setEarlyClockOutInfo] = useState<{ isEarly: boolean; remainingText: string } | null>(null);
  const today = useMemo(() => {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: effectiveTimezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(sessionServerNowMs || Date.now()));
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, [effectiveTimezone, sessionServerNowMs]);

  // Aggregated today attendance status, open session, holiday, leaves, and WFH check
  const { data: todayBundle, isLoading: isLoadingTodayBundle } = useQuery({
    queryKey: ["attendance-today", user?.id, today],
    queryFn: async () => attendanceApi.getMyToday(today),
    enabled: !!user?.id,
    staleTime: 30000,
    refetchInterval: 30000,
  });

  const isLoadingOpen = isLoadingTodayBundle;
  const isLoadingToday = isLoadingTodayBundle;
  const isLoadingTodayLeave = isLoadingTodayBundle;
  const openSession = canonicalState?.attendance ?? todayBundle?.openSession ?? null;
  const activeBreak = canonicalState?.active_break ?? null;
  const todayRecords = todayBundle?.todayRecords ?? [];
  const todayExtensions = todayBundle?.extensions ?? [];
  const todayObligations = todayBundle?.obligations ?? [];
  const todayBreaks = todayBundle?.breaks ?? [];
  const isTodayHoliday = todayBundle?.isTodayHoliday ?? false;
  const todayApprovedLeaves = (todayBundle?.todayApprovedLeaves ?? []) as any[];
  const hasApprovedWfh = todayBundle?.hasApprovedWfh ?? false;

  const todayFirstRecord = todayRecords[0] ?? null;
  const todayRecord = todayRecords[todayRecords.length - 1] ?? null;
  const todayLateRecord = todayRecords.find((r: any) => r.is_late) ?? null;

  // Aggregated monthly attendance, logs, leaves, and WFH
  const monthStart = format(startOfMonth(calMonth), "yyyy-MM-dd");
  const monthEnd = format(endOfMonth(calMonth), "yyyy-MM-dd");
  const { data: monthBundle } = useQuery({
    queryKey: ["attendance-month", user?.id, monthStart, features.logs],
    queryFn: async () => attendanceApi.getMyMonth(monthStart, monthEnd, features.logs),
    enabled: !!user?.id,
    staleTime: 30000,
  });

  const monthRecords = monthBundle?.monthRecords ?? [];
  const monthExtensions = monthBundle?.monthExtensions ?? [];
  const monthObligations = monthBundle?.monthObligations ?? [];
  const monthBreaks = monthBundle?.monthBreaks ?? [];
  const monthLogs = monthBundle?.monthLogs ?? [];
  const monthLeaves = monthBundle?.monthLeaves ?? [];
  const monthWfh = monthBundle?.monthWfh ?? [];

  const { serverNowMs: fallbackClockMs } = useServerClock(todayApprovedLeaves);
  const effectiveNowMs = canonicalState?.server_now ? sessionServerNowMs : fallbackClockMs;
  const activeFullDayLeave = useMemo(
    () => getFullDayLeaveForDate(todayApprovedLeaves, today),
    [todayApprovedLeaves, today]
  );
  const activeHourlyLeave = useMemo(
    () => getActiveHourlyLeave(todayApprovedLeaves, effectiveNowMs),
    [todayApprovedLeaves, effectiveNowMs]
  );
  const todayApprovedLeave = activeFullDayLeave || activeHourlyLeave;

  const getLeaveForDay = (d: Date) => {
    const dateStr = format(d, "yyyy-MM-dd");
    return monthLeaves.find((l: any) => dateStr >= l.start_date && dateStr <= l.end_date);
  };

  const getWfhForDay = (d: Date) => {
    const dateStr = format(d, "yyyy-MM-dd");
    return monthWfh.find((w: any) => dateStr >= w.start_date && dateStr <= w.end_date);
  };

  const hasRemoteAccess = profile?.remote_access ?? false;
  const remoteAccessFrom = profile?.remote_access_from ?? null;
  const remoteAccessTo = profile?.remote_access_to ?? null;
  const remoteAccessInRange = hasRemoteAccess && remoteAccessFrom && remoteAccessTo
    ? today >= remoteAccessFrom && today <= remoteAccessTo
    : false;
  const canClockInRemote = hasApprovedWfh || remoteAccessInRange;

  // Group logs by date
  const logsByDate = useMemo(() => {
    const map: Record<string, { count: number; hasLate: boolean; totalHours: number; lastSubmittedAt: string | null }> = {};
    monthLogs.forEach((l: any) => {
      if (!map[l.log_date]) map[l.log_date] = { count: 0, hasLate: false, totalHours: 0, lastSubmittedAt: null };
      map[l.log_date].count++;
      if (l.submitted_at && isLogSubmissionLate(l.submitted_at, shiftEnd, l.log_date)) map[l.log_date].hasLate = true;
      map[l.log_date].totalHours += Number(l.hours);
      if (!map[l.log_date].lastSubmittedAt || new Date(l.submitted_at) > new Date(map[l.log_date].lastSubmittedAt)) {
        map[l.log_date].lastSubmittedAt = l.submitted_at;
      }
    });
    return map;
  }, [monthLogs, shiftEnd]);

  // Logs for the selected day (detailed)
  const { data: selectedDayLogs = [] } = useQuery({
    queryKey: ["my-day-logs", user?.id, selectedDay],
    queryFn: async () => {
      if (!selectedDay) return [];
      const dateStr = format(selectedDay, "yyyy-MM-dd");
      const res = await attendanceApi.getMyDayLogs(dateStr);
      return res.logs;
    },
    staleTime: 30000,
    enabled: !!user?.id && !!selectedDay,
  });

  // Live timer (prefer monotonic server-anchored & cutoff-clamped elapsed from WorkSessionContext)
  useEffect(() => {
    if (canonicalState?.attendance) {
      setElapsed(attendanceElapsedSeconds);
      return;
    }
    if (!openSession?.clock_in) {
      setElapsed(0);
      return;
    }
    const start = new Date(openSession.clock_in).getTime();
    const tick = () => setElapsed(Math.floor((Date.now() - start) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [canonicalState?.attendance, attendanceElapsedSeconds, openSession]);

  const formatDuration = (secs: number) => {
    const s = Math.max(0, secs);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return toArabicDigits(`${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`);
  };

  const calculateDistanceMeters = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371000;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  const validateGeofence = (): Promise<boolean> => {
    return new Promise((resolve) => {
      // Admins are not restricted
      const role = (profile?.role || "").toLowerCase();
      if (role === "admin") {
        resolve(true);
        return;
      }

      if (!navigator.geolocation) {
        toast.error(t("my.errors.geoUnsupported"));
        resolve(false);
        return;
      }

      const checkPosition = (enableHighAccuracy: boolean) => {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            const { latitude, longitude } = position.coords;
            const distance = calculateDistanceMeters(latitude, longitude, onsiteLatitude, onsiteLongitude);
            if (distance <= geofenceRadiusMeters) {
              resolve(true);
            } else {
              const roundedDistance = Math.round(distance);
              toast.error(
                t("my.errors.geofenceOutside", {
                  radius: formatNumber(geofenceRadiusMeters),
                  distance: formatNumber(roundedDistance),
                })
              );
              resolve(false);
            }
          },
          (error) => {
            // If fast standard-accuracy check failed for non-permission reasons, attempt high-accuracy fallback once
            if (!enableHighAccuracy && error.code !== error.PERMISSION_DENIED) {
              checkPosition(true);
              return;
            }
            let msg = t("my.errors.geoUnable");
            if (error.code === error.PERMISSION_DENIED) {
              msg = t("my.errors.geoDenied");
            } else if (error.code === error.POSITION_UNAVAILABLE) {
              msg = t("my.errors.geoUnavailable");
            } else if (error.code === error.TIMEOUT) {
              msg = t("my.errors.geoTimeout");
            }
            toast.error(msg);
            resolve(false);
          },
          {
            enableHighAccuracy,
            timeout: enableHighAccuracy ? 6000 : 4000,
            maximumAge: 10000,
          }
        );
      };

      checkPosition(false);
    });
  };

  const fetchPublicIP = async (): Promise<string | null> => {
    try {
      const res = await fetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const data = await res.json();
        if (data?.ip) return data.ip.trim();
      }
    } catch {
      // Fallback 1: api64.ipify.org
      try {
        const res = await fetch("https://api64.ipify.org?format=json", { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          const data = await res.json();
          if (data?.ip) return data.ip.trim();
        }
      } catch {
        // Fallback 2: ifconfig.me
        try {
          const res = await fetch("https://ifconfig.me/ip", { signal: AbortSignal.timeout(6000) });
          if (res.ok) {
            const text = await res.text();
            if (text) return text.trim();
          }
        } catch {
          return null;
        }
      }
    }
    return null;
  };

  const validateOnsiteIP = async (): Promise<{ valid: boolean; ip: string | null }> => {
    // Admins are not restricted
    const role = (profile?.role || "").toLowerCase();
    if (role === "admin") {
      return { valid: true, ip: null };
    }

    // If IP enforcement is disabled in settings
    if (!onsiteIpEnabled) {
      return { valid: true, ip: null };
    }

    const currentIp = await fetchPublicIP();
    if (!currentIp) {
      toast.error(t("my.errors.ipUnable"));
      return { valid: false, ip: null };
    }

    // Configured allowed IPs (comma-separated support, default to 110.93.223.225)
    const allowedIps = (onsiteIp || "110.93.223.225")
      .split(",")
      .map((ip) => ip.trim())
      .filter(Boolean);

    if (allowedIps.includes(currentIp)) {
      return { valid: true, ip: currentIp };
    }

    toast.error(t("my.errors.ipOfficeOnly"));
    return { valid: false, ip: currentIp };
  };

  const performClockIn = async () => {
    if (isOnApprovedLeaveToday) {
      toast.error(t("my.errors.cannotClockInLeave"));
      return;
    }
    if (policyConflict) {
      toast.error(
        policyResolution?.message ||
          "Multiple working policies conflict for your department. Contact an administrator."
      );
      return;
    }
    setLoading(true);
    setLateConfirmOpen(false);
    try {
      const notesTranslations = buildTranslationsPayload(null, language, {
        notes: notesTranslated,
      });
      const declaredEndUtc =
        declaredEndTime && (resolvedPolicy?.allow_declared_end ?? true)
          ? resolveDeclaredLocalTimeToUtcIso(declaredEndTime, effectiveNowMs, effectiveTimezone)
          : null;

      const { data: result } = await runIdempotentCommand("clock_in", (idempotencyKey) =>
        attendanceApi.clockIn(
          {
            work_mode: workMode,
            declared_end_at: declaredEndUtc,
            notes: notes || null,
            translations: notesTranslations,
            ip_address: verifiedIpRef.current,
          },
          idempotencyKey
        )
      );
      setNotes("");
      setNotesTranslated("");
      setDeclaredEndTime("");
      if (result?.clamped_to_cap) {
        toast.success(
          `${t("my.toasts.clockedIn")} Expected end was clamped to your policy's maximum continuous cap.`
        );
      } else {
        toast.success(t("my.toasts.clockedIn"));
      }
      queryClient.invalidateQueries({ queryKey: ["attendance-today"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-open-session"] });
      void refreshState();
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleClockIn = async () => {
    if (activeFullDayLeave) {
      toast.error(t("my.errors.cannotClockInFullLeave"));
      return;
    }
    if (activeHourlyLeave) {
      toast.error(t("my.errors.cannotClockInHourlyLeave", { window: toArabicDigits(formatHourlyLeaveWindow(activeHourlyLeave)) }));
      return;
    }
    if (!workMode) { toast.error(t("my.errors.selectWorkMode")); return; }
    const notesCheck = validateLocalizedField(notes, notesTranslated, language, {
      required: false,
    });
    if (!notesCheck.valid) { toast.error(notesCheck.error); return; }

    verifiedIpRef.current = null;
    if (workMode === "onsite") {
      setLoading(true);

      // 1. Static Office IP validation (Admins exempt)
      if (onsiteIpEnabled) {
        const { valid, ip } = await validateOnsiteIP();
        if (!valid) {
          setLoading(false);
          return;
        }
        verifiedIpRef.current = ip;
      }

      // 2. Geolocation (GPS) Geofence validation (Admins exempt)
      if (geofenceEnabled) {
        const isGeofenceValid = await validateGeofence();
        if (!isGeofenceValid) {
          setLoading(false);
          return;
        }
      }

      setLoading(false);
    }

    const { isLate } = calculateAttendanceLatenessWithLeaves({
      clockInIso: new Date(effectiveNowMs).toISOString(),
      attendanceDate: today,
      shiftStart,
      shiftEnd,
      graceMinutes,
      workingDays,
      workingDaysOfWeek,
      approvedLeaves: todayApprovedLeaves,
      isFirstSessionOfDay: todayRecords.length === 0,
      isHoliday: isTodayHoliday,
    });
    if (isLate) {
      setLateConfirmOpen(true);
      return;
    }

    await performClockIn();
  };

  const getEarlyClockOutData = () => {
    if (!shiftEnd) return { isEarly: false, remainingText: "" };
    
    const parts = shiftEnd.split(":");
    if (parts.length < 2) return { isEarly: false, remainingText: "" };
    
    const now = new Date();
    const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
    const pktNow = new Date(utc + (3600000 * 5));
    
    const shiftEndTime = new Date(pktNow);
    shiftEndTime.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
    
    const diffMs = shiftEndTime.getTime() - pktNow.getTime();
    if (diffMs > 0) {
      const totalMinutes = Math.floor(diffMs / 60000);
      const hrs = Math.floor(totalMinutes / 60);
      const mins = totalMinutes % 60;
      
      let text = "";
      if (hrs > 0) text += t(hrs > 1 ? "my.earlyClockOut.hours" : "my.earlyClockOut.hour", { count: formatNumber(hrs) as any }) + " ";
      if (mins > 0) text += t(mins > 1 ? "my.earlyClockOut.minutes" : "my.earlyClockOut.minute", { count: formatNumber(mins) as any });

      return { isEarly: true, remainingText: text.trim() };
    }
    
    return { isEarly: false, remainingText: "" };
  };

  const onClockOutClick = () => {
    openClockOutFlow();
  };

  const breakBusy = inFlightCommands.has("start_break") || inFlightCommands.has("end_break");

  const handleStartBreak = async () => {
    if (!openSession) return;
    try {
      const { data } = await runIdempotentCommand("start_break", (key) =>
        attendanceApi.startBreak(
          { attendance_id: openSession.id, expected_version: openSession.version },
          key
        )
      );
      toast.success(
        data?.frozen_timer?.frozen
          ? "Break started. Your active task timer has been paused."
          : "Break started."
      );
      queryClient.invalidateQueries({ queryKey: ["attendance-today"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
      void refreshState();
    } catch (err: any) {
      toast.error(translateError(err));
    }
  };

  const handleEndBreak = async () => {
    try {
      await runIdempotentCommand("end_break", (key) =>
        attendanceApi.endBreak({ break_id: activeBreak?.id }, key)
      );
      toast.success("Break ended. Welcome back!");
      queryClient.invalidateQueries({ queryKey: ["attendance-today"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
      void refreshState();
    } catch (err: any) {
      toast.error(translateError(err));
    }
  };

  const handleClockOut = async () => {
    if (!openSession) return;
    setLoading(true);
    setClockOutConfirmOpen(false);
    try {
      await attendanceApi.clockOut(openSession.id, {
        clock_out: getPKTISOString(),
        date: today,
      });
      toast.success(t("my.toasts.clockedOut"));
      queryClient.invalidateQueries({ queryKey: ["attendance-today"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-open-session"] });
      void refreshState();
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setLoading(false); }
  };

  const hasOpenSession = Boolean(
    openSession?.clock_in &&
      (openSession?.status === "ACTIVE" ||
        openSession?.status === "CLOSING" ||
        !openSession?.clock_out)
  );
  const isOpenSessionFromDifferentDay = hasOpenSession && openSession?.date !== today;
  const isOnApprovedLeaveToday = !!activeFullDayLeave || !!activeHourlyLeave;
  // Unlock multiple non-overlapping split sessions per day whenever no session is open
  const canClockIn =
    !hasOpenSession &&
    !isOnApprovedLeaveToday &&
    !policyConflict;

  // Calendar
  const days = eachDayOfInterval({ start: startOfMonth(calMonth), end: endOfMonth(calMonth) });
  const getRecordsForDay = (d: Date) => monthRecords.filter((r) => r.date === format(d, "yyyy-MM-dd"));
  const selectedRecords = selectedDay ? getRecordsForDay(selectedDay) : [];

  const getDayColor = (d: Date) => {
    if (!isWorkingDay(d, workingDaysOfWeek, workingDays)) return "bg-muted text-muted-foreground";

    const leave = getLeaveForDay(d);
    const recs = getRecordsForDay(d);

    if (leave) {
      if (isFullDayLeave(leave)) {
        return "bg-purple-100 text-purple-700";
      }
      // Hourly leave must not mark the whole day as full-day leave
      if (recs.length > 0) {
        if (recs.some((r) => r.is_late)) return "bg-yellow-100 text-yellow-700";
        return "bg-blue-100 text-blue-700";
      }
    }

    if (recs.length === 0) {
      const wfh = getWfhForDay(d);
      if (wfh) return "bg-indigo-100 text-indigo-700";

      // Only show as absent (red) if the date is strictly AFTER the account creation date.
      // created_at is the definitive boundary — join_date can be backdated by admins.
      const dateStr = format(d, "yyyy-MM-dd");
      const createdAtDate = profile?.created_at ? profile.created_at.split("T")[0] : null;

      if (d < new Date() && !isSameDay(d, new Date()) && isSameMonth(d, calMonth)) {
        if (createdAtDate && dateStr <= createdAtDate) return ""; // Account didn't exist yet
        return "bg-red-100 text-red-700";
      }
      return "";
    }
    const isLate = recs.some(r => r.is_late);
    if (isLate) return "bg-yellow-100 text-yellow-700";
    if (recs.some(r => !!r.clock_in)) return "bg-green-100 text-green-700";
    return "";
  };

  const getLogIndicator = (d: Date) => {
    if (!isWorkingDay(d, workingDaysOfWeek, workingDays)) return null;
    const dateStr = format(d, "yyyy-MM-dd");
    const logInfo = logsByDate[dateStr];
    const isPast = d < new Date() && !isSameDay(d, new Date());
    const isFuture = d > new Date() && !isSameDay(d, new Date());

    if (isFuture) return null;

    // Account boundary check
    const createdAtDate = profile?.created_at ? profile.created_at.split("T")[0] : null;
    if (createdAtDate && dateStr < createdAtDate) return null;

    const leave = getLeaveForDay(d);
    if (leave) {
      if (!leave.hours) {
        return { label: leave.leave_types?.name || t("my.calendar.onLeave"), color: "text-purple-600" };
      } else {
        const recs = getRecordsForDay(d);
        if (recs.length > 0) {
          const workedSeconds = recs.reduce((acc, s) => {
            if (!s.clock_in) return acc;
            const end = s.clock_out ? new Date(s.clock_out) : new Date();
            const start = new Date(s.clock_in);
            return acc + Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
          }, 0);
          const workedHours = toArabicDigits((workedSeconds / 3600).toFixed(1));
          return {
            label: t("my.calendar.partialDay", { worked: workedHours, leave: toArabicDigits(leave.hours) }),
            color: "text-blue-600",
          };
        }
        return { label: t("my.calendar.hourlyLeaveShort", { hours: toArabicDigits(leave.hours) }), color: "text-purple-600" };
      }
    }

    const recs = getRecordsForDay(d);
    const wfh = getWfhForDay(d);
    if (recs.length === 0 && wfh) {
      return { label: t("my.calendar.wfh"), color: "text-indigo-600" };
    }

    if (!logInfo || logInfo.count === 0) {
      if (isPast) {
        return { label: t("my.calendar.missedAbsent"), color: "text-red-500" };
      }
      return { label: t("my.calendar.missed"), color: "text-red-500" };
    }

    const statusPrefix = logInfo.hasLate ? t("my.calendar.submittedLate") : t("my.calendar.submittedOnTime");
    const timeStr = logInfo.lastSubmittedAt ? toArabicDigits(formatPKTTime(logInfo.lastSubmittedAt)) : "";
    return {
      label: t("my.calendar.submittedAt", { status: statusPrefix, time: timeStr }),
      color: logInfo.hasLate ? "text-amber-600" : "text-green-600",
    };
  };

  const calendarWeekdays = t("my.calendar.weekdays", { returnObjects: true }) as string[];
  const todayFormatted = toArabicDigits(
    new Intl.DateTimeFormat(isArabic ? "ar-EG" : isFrench ? "fr-FR" : "en-US", {
      timeZone: effectiveTimezone,
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(new Date(effectiveNowMs))
  );

  const isEmployeePortal = profile?.role === "employee";

  return (
    <div className="space-y-5">
      {isEmployeePortal ? (
        <>
          <AttendanceHeader
            shiftStart={shiftStart}
            shiftEnd={shiftEnd}
            todayLateRecord={todayLateRecord}
            resolvedPolicy={resolvedPolicy}
            policyTimezone={effectiveTimezone}
          />

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.35fr)] gap-4 items-start">
            <TodayAttendanceCard
              todayFormatted={todayFormatted}
              isLoading={isLoadingOpen || isLoadingToday || isLoadingTodayLeave}
              hasOpenSession={hasOpenSession}
              isOpenSessionFromDifferentDay={isOpenSessionFromDifferentDay}
              openSession={openSession}
              todayRecord={todayRecord}
              todayFirstRecord={todayFirstRecord}
              todayRecords={todayRecords}
              todayExtensions={todayExtensions}
              todayObligations={todayObligations}
              todayBreaks={todayBreaks}
              activeBreak={activeBreak}
              breakBusy={breakBusy}
              isOnApprovedLeaveToday={isOnApprovedLeaveToday}
              activeHourlyLeave={activeHourlyLeave}
              todayApprovedLeave={todayApprovedLeave}
              canClockIn={canClockIn}
              canClockInRemote={canClockInRemote}
              featuresLogs={features.logs}
              featuresLeave={features.leave}
              elapsed={elapsed}
              serverNowMs={effectiveNowMs}
              closingCountdownSeconds={closingCountdownSeconds}
              resolvedPolicy={resolvedPolicy}
              policyConflict={Boolean(policyConflict)}
              policyConflictMessage={policyResolution?.message ?? null}
              policyTimezone={effectiveTimezone}
              workMode={workMode}
              setWorkMode={setWorkMode}
              declaredEndTime={declaredEndTime}
              setDeclaredEndTime={setDeclaredEndTime}
              notes={notes}
              setNotes={setNotes}
              loading={loading}
              isOffline={isOffline}
              formatDuration={formatDuration}
              localizeMode={localizeMode}
              onClockIn={handleClockIn}
              onClockOutClick={onClockOutClick}
              onExtendClick={openExtendSessionModal}
              onStartBreak={handleStartBreak}
              onEndBreak={handleEndBreak}
            />

            <AttendanceCalendarCard
              calMonth={calMonth}
              onPrevMonth={() => setCalMonth(subMonths(calMonth, 1))}
              onNextMonth={() => setCalMonth(addMonths(calMonth, 1))}
              calendarWeekdays={calendarWeekdays}
              days={days}
              selectedDay={selectedDay}
              onSelectDay={setSelectedDay}
              getDayColor={getDayColor}
              getRecordsForDay={getRecordsForDay}
              getLeaveForDay={getLeaveForDay}
              getWfhForDay={getWfhForDay}
              getLogIndicator={getLogIndicator}
              monthExtensions={monthExtensions}
              monthObligations={monthObligations}
              monthBreaks={monthBreaks}
              policyTimezone={effectiveTimezone}
              activeSessionId={openSession?.id ?? null}
              activeElapsedSeconds={elapsed}
              workingDays={workingDays}
              featuresLogs={features.logs}
              featuresLeave={features.leave}
              formatDuration={formatDuration}
              localizeMode={localizeMode}
            />
          </div>
        </>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold tracking-tight">{t("my.title")}</h1>
            <Badge variant="outline" className="text-sm font-normal">
              {t("my.yourShift", {
                start: toArabicDigits(formatShiftTimeLocal(shiftStart)),
                end: toArabicDigits(formatShiftTimeLocal(shiftEnd)),
              })}
            </Badge>
          </div>

          {/* Late clock-in alert for today */}
          {todayLateRecord && (
            <div className="flex items-center gap-2 bg-yellow-50 border border-yellow-200 rounded-md p-3">
              <AlertTriangle className="h-5 w-5 text-yellow-600 shrink-0" />
              <p className="text-sm text-yellow-800">
                {t("my.lateAlert", {
                  lateness: toArabicDigits(formatLateness(todayLateRecord.minutes_late ?? 0)),
                  start: toArabicDigits(formatShiftTimeLocal(shiftStart)),
                })}
              </p>
            </div>
          )}

          {/* Clock In/Out Widget */}
          <Card className="p-6">
        <div className="flex flex-col items-center gap-4">
          {(isLoadingOpen || isLoadingToday || isLoadingTodayLeave) ? (
            <div className="flex flex-col items-center gap-4 w-full py-4">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-12 w-12 rounded-full" />
              <Skeleton className="h-10 w-full max-w-xs" />
            </div>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{todayFormatted}</p>

              {hasOpenSession && (
                <>
                  {isOpenSessionFromDifferentDay && (
                    <div className="flex items-center gap-2 bg-yellow-50 border border-yellow-200 rounded-md p-3 w-full max-w-md">
                      <AlertTriangle className="h-5 w-5 text-yellow-600 shrink-0" />
                      <p className="text-sm text-yellow-800">
                        {t("my.openSessionDifferentDay", {
                          time: toArabicDigits(formatPKTTime(openSession!.clock_in!)),
                          date: formatDate(new Date(openSession!.clock_in!), "MMM d"),
                        })}
                      </p>
                    </div>
                  )}
                  <div className="text-5xl font-mono font-bold text-foreground" dir="ltr">{formatDuration(elapsed)}</div>
                  <Badge className="bg-green-100 text-green-800">
                    {openSession?.status === "CLOSING"
                      ? "Wrap-up logging window"
                      : t("my.activeSession", { mode: localizeMode(openSession?.work_mode) })}
                  </Badge>
                  {openSession?.confirmed_end_at && (
                    <p className="text-xs text-muted-foreground">
                      Expected end: <strong>{formatTimeInZone12h(openSession.confirmed_end_at, effectiveTimezone)}</strong>
                      {openSession.max_end_at && (
                        <> · Safety cap: <strong>{formatTimeInZone12h(openSession.max_end_at, effectiveTimezone)}</strong></>
                      )}
                    </p>
                  )}
                  {activeBreak && openSession?.status !== "CLOSING" && (
                    <div className="w-full max-w-xs rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 flex items-center justify-between gap-2 text-xs text-blue-900">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <Coffee className="h-3.5 w-3.5 text-blue-600" />
                        On Break
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        disabled={breakBusy || isOffline}
                        onClick={handleEndBreak}
                        className="h-7 gap-1 bg-blue-600 hover:bg-blue-700 text-white text-xs"
                      >
                        <Play className="h-3 w-3" />
                        End Break
                      </Button>
                    </div>
                  )}
                  {openSession?.status !== "CLOSING" && (
                    <div className="w-full max-w-xs flex flex-col gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isOffline}
                        onClick={openExtendSessionModal}
                        className="w-full gap-1.5"
                      >
                        <PlusCircle className="h-4 w-4 text-primary" />
                        Continue Working (Extend Session)
                      </Button>
                      {(resolvedPolicy?.breaks_enabled ?? true) && !activeBreak && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={breakBusy || isOffline}
                          onClick={handleStartBreak}
                          className="w-full gap-1.5"
                        >
                          <Coffee className="h-4 w-4 text-blue-600" />
                          Take a Break
                        </Button>
                      )}
                    </div>
                  )}
                  <Button
                    onClick={onClockOutClick}
                    disabled={loading || isOffline}
                    size="lg"
                    variant={openSession?.status === "CLOSING" ? "default" : "destructive"}
                    className="w-full max-w-xs rounded-button mt-1"
                  >
                    {loading ? (
                      <Loader2 className="h-5 w-5 me-2 animate-spin" />
                    ) : (
                      <LogOut className="h-5 w-5 me-2" />
                    )}
                    {openSession?.status === "CLOSING" ? "Complete Wrap-Up / Clock Out" : t("my.clockOut")}
                  </Button>
                </>
              )}

              {!hasOpenSession && todayRecord && (
                <div className="w-full max-w-md text-center space-y-2">
                  <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
                    {t("my.clockedOut")}
                  </Badge>
                  <p className="text-sm text-muted-foreground">
                    {toArabicDigits(formatPKTTime((todayFirstRecord || todayRecord).clock_in!))} — {todayRecord.clock_out ? toArabicDigits(formatPKTTime(todayRecord.clock_out)) : "—"}
                  </p>
                  {todayRecord.clock_in && todayRecord.clock_out && (
                    <p className="text-sm font-medium">
                      {t("my.duration")}{" "}
                      <span dir="ltr">
                        {formatDuration(
                          todayRecords.reduce((sum: number, s: any) => {
                            if (!s.clock_in || !s.clock_out) return sum;
                            return sum + Math.max(0, Math.floor((new Date(s.clock_out).getTime() - new Date(s.clock_in).getTime()) / 1000));
                          }, 0)
                        )}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {!hasOpenSession && isOnApprovedLeaveToday && (
                <div className="w-full max-w-md text-center space-y-3 py-2">
                  <div className="mx-auto w-12 h-12 rounded-full bg-purple-100 text-purple-700 flex items-center justify-center">
                    <CalendarOff className="h-6 w-6" />
                  </div>
                  <Badge className="bg-purple-100 text-purple-800 hover:bg-purple-100 border-none">
                    {activeHourlyLeave
                      ? t("my.hourlyLeaveBadge", { window: toArabicDigits(formatHourlyLeaveWindow(activeHourlyLeave)) })
                      : (todayApprovedLeave as any)?.leave_types?.name || t("my.approvedLeaveFallback")}
                  </Badge>
                  <p className="text-sm font-medium text-foreground">
                    {activeHourlyLeave
                      ? t("my.clockInPausedHourly")
                      : t("my.clockInDisabledLeave")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {activeHourlyLeave ? (
                      t("my.hourlyLeaveDesc", { window: toArabicDigits(formatHourlyLeaveWindow(activeHourlyLeave)) })
                    ) : todayApprovedLeave.start_date === todayApprovedLeave.end_date ? (
                      t("my.fullLeaveDescSingle", {
                        start: formatDate(new Date(todayApprovedLeave.start_date + "T00:00:00"), "MMM d, yyyy"),
                      })
                    ) : (
                      t("my.fullLeaveDescRange", {
                        start: formatDate(new Date(todayApprovedLeave.start_date + "T00:00:00"), "MMM d, yyyy"),
                        end: formatDate(new Date(todayApprovedLeave.end_date + "T00:00:00"), "MMM d, yyyy"),
                      })
                    )}
                  </p>
                  <Button disabled size="lg" className="w-full max-w-xs rounded-button">
                    <LogIn className="h-5 w-5 me-2" />
                    {activeHourlyLeave ? t("my.clockInPausedBtn") : t("my.clockInDisabledBtn")}
                  </Button>
                </div>
              )}

              {canClockIn && (
                <>
                  <Clock className="h-12 w-12 text-muted-foreground" />
                  <div className="w-full max-w-xs space-y-3">
                    <div className="space-y-1">
                      <Label>{t("my.workModeLabel")}</Label>
                      <Select value={workMode} onValueChange={setWorkMode}>
                        <SelectTrigger><SelectValue placeholder={t("my.selectModePlaceholder")} /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="onsite">{t("my.onsite")}</SelectItem>
                          <SelectItem value="remote" disabled={!canClockInRemote}>{t("my.remote")}</SelectItem>
                        </SelectContent>
                      </Select>
                      {!canClockInRemote && (
                        <p className="text-[11px] text-muted-foreground flex items-center mt-1">
                          <AlertTriangle className="h-3 w-3 me-1 text-yellow-500 shrink-0" />
                          {features.leave ? t("my.remoteNotEnabledWithWfh") : t("my.remoteNotEnabled")}
                        </p>
                      )}
                    </div>
                    {(resolvedPolicy?.allow_declared_end ?? true) && (
                      <div className="space-y-1">
                        <Label>Expected End Time (optional)</Label>
                        <Input
                          type="time"
                          value={declaredEndTime}
                          onChange={(e) => setDeclaredEndTime(e.target.value)}
                        />
                      </div>
                    )}
                    <div className="space-y-1">
                      <Label>{t("my.notesLabel")}</Label>
                      <LocalizedTextarea
                        value={notes}
                        onChange={setNotes}
                        translatedValue={notesTranslated}
                        onTranslatedChange={setNotesTranslated}
                        placeholder={t("my.notesPlaceholder")}
                        rows={2}
                      />
                    </div>
                    <Button onClick={handleClockIn} disabled={loading || isOffline || Boolean(policyConflict)} size="lg" className="w-full rounded-button">
                      <LogIn className="h-5 w-5 me-2" />
                      {todayRecords.length > 0 ? "Start Split Session" : t("my.clockIn")}
                    </Button>
                  </div>
                </>
              )}

              {todayRecords.length > 0 && (
                <div className="w-full max-w-lg pt-3 border-t">
                  <SessionHistoryList
                    sessions={todayRecords}
                    extensions={todayExtensions}
                    obligations={todayObligations}
                    breaks={todayBreaks}
                    defaultTimeZone={effectiveTimezone}
                    localizeMode={localizeMode}
                    formatDuration={formatDuration}
                    activeElapsedSeconds={elapsed}
                    activeSessionId={openSession?.id ?? null}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </Card>

      {/* Calendar */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <Button variant="ghost" size="icon" onClick={() => setCalMonth(subMonths(calMonth, 1))}><ChevronLeft className="h-4 w-4 rtl-flip" /></Button>
          <h3 className="font-semibold">{formatDate(calMonth, "MMMM yyyy")}</h3>
          <Button variant="ghost" size="icon" onClick={() => setCalMonth(addMonths(calMonth, 1))}><ChevronRight className="h-4 w-4 rtl-flip" /></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground mb-2">
          {calendarWeekdays.map((d) => <div key={d}>{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: days[0].getDay() }).map((_, i) => <div key={`pad-${i}`} />)}
          {days.map((d) => {
            const indicator = features.logs ? getLogIndicator(d) : null;
            return (
              <button
                key={d.toISOString()}
                onClick={() => setSelectedDay(d)}
                className={`min-h-[60px] p-1 rounded text-sm font-medium transition-colors flex flex-col items-center justify-center gap-0.5 ${getDayColor(d)} ${selectedDay && isSameDay(d, selectedDay) ? "ring-2 ring-primary" : ""} hover:ring-1 hover:ring-border`}
              >
                <span>{formatNumber(d.getDate())}</span>
                {indicator && <span className={`text-[8px] leading-[1.1] font-medium text-center px-0.5 ${indicator.color}`}>{indicator.label}</span>}
              </button>
            );
          })}
        </div>

        {selectedDay && (() => {
          const leave = getLeaveForDay(selectedDay);
          const wfh = getWfhForDay(selectedDay);
          const hasSessions = selectedRecords.length > 0;
          const indicator = features.logs ? getLogIndicator(selectedDay) : null;
          const selectedDayFormatted = formatDate(selectedDay, "MMM d, yyyy");

          if (!leave && !hasSessions && !wfh) {
            return (
              <div className="mt-4 p-3 bg-muted rounded-md text-sm text-muted-foreground">
                {features.leave
                  ? t("my.calendar.noSessionsWithLeave", { date: selectedDayFormatted })
                  : t("my.calendar.noSessions", { date: selectedDayFormatted })}
              </div>
            );
          }

          return (
            <div className="mt-4 space-y-4">
              <p className="text-sm font-semibold">{t("my.calendar.detailsFor", { date: selectedDayFormatted })}</p>

              {leave && (
                <div className="p-3 border border-purple-100 bg-purple-50/30 rounded-md space-y-1 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-purple-700">{t("my.calendar.statusOnLeave")}</span>
                    <Badge className="bg-purple-100 text-purple-700 hover:bg-purple-100 border-none">
                      {leave.leave_types?.name || t("my.calendar.leaveFallback")}
                    </Badge>
                  </div>
                  {leave.hours ? (
                    <p className="text-xs text-purple-600">
                      <strong>{t("my.calendar.hoursTaken")}</strong> {t("my.calendar.hourlyLeaveUnits", { hours: toArabicDigits(leave.hours) })}
                    </p>
                  ) : (
                    <p className="text-xs text-purple-600">{t("my.calendar.fullDayLeave")}</p>
                  )}
                  {leave.reason && (
                    <p className="text-xs text-purple-700 italic">" {getLocalizedText(leave.reason, leave.translations, "reason", language)} "</p>
                  )}
                </div>
              )}

              {wfh && !hasSessions && (
                <div className="p-3 border border-indigo-100 bg-indigo-50/30 rounded-md space-y-1 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-indigo-700">{t("my.calendar.statusApprovedWfh")}</span>
                    <Badge className="bg-indigo-100 text-indigo-700 hover:bg-indigo-100 border-none">
                      {t("my.calendar.remoteWork")}
                    </Badge>
                  </div>
                  {wfh.reason && (
                    <p className="text-xs text-indigo-650 italic mt-1">" {getLocalizedText(wfh.reason, wfh.translations, "reason", language)} "</p>
                  )}
                </div>
              )}

              {hasSessions && (
                <SessionHistoryList
                  sessions={selectedRecords}
                  extensions={monthExtensions}
                  obligations={monthObligations}
                  breaks={monthBreaks}
                  defaultTimeZone={effectiveTimezone}
                  localizeMode={localizeMode}
                  formatDuration={formatDuration}
                  activeSessionId={openSession?.id ?? null}
                  activeElapsedSeconds={elapsed}
                />
              )}

                {features.logs && (() => {
                if (!isWorkingDay(selectedDay, workingDaysOfWeek, workingDays)) {
                  return <p className="text-xs text-muted-foreground italic">{t("my.calendar.weekendNoLog")}</p>;
                }

                if (!indicator) return null;

                return (
                  <div className="pt-2 border-t flex items-center justify-between text-sm">
                    <span className="font-medium text-muted-foreground">{t("my.calendar.dailyLogStatus")}</span>
                    <span className={`${indicator.color} font-medium`}>{indicator.label.split(" — ")[0]}</span>
                  </div>
                );
              })()}
            </div>
          );
        })()}
      </Card>
        </div>
      )}

      {/* Clock Out Confirmation Dialog */}
      <AlertDialog open={clockOutConfirmOpen} onOpenChange={setClockOutConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              {t("my.earlyClockOut.title")}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <p>{t("my.earlyClockOut.subtitle")}</p>
              <div className="p-3 bg-red-50 border border-red-100 rounded text-red-900 font-medium">
                {t("my.earlyClockOut.remaining", { remaining: earlyClockOutInfo?.remainingText || "" })}
              </div>
              <p className="text-xs text-muted-foreground">
                {t("my.earlyClockOut.irreversible")}
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("my.earlyClockOut.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleClockOut} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t("my.earlyClockOut.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Late Clock-in Confirmation */}
      <AlertDialog open={lateConfirmOpen} onOpenChange={setLateConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-yellow-600" />
              {t("my.lateConfirm.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("my.lateConfirm.body", {
                grace: formatNumber(graceMinutes),
                start: toArabicDigits(formatShiftTimeLocal(shiftStart)),
              })}
              <br /><br />
              {t("my.lateConfirm.question")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("my.lateConfirm.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={performClockIn} className="bg-yellow-600 hover:bg-yellow-700">
              {t("my.lateConfirm.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
