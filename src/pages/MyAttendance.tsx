import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { useWorkSettings, formatShiftTime, formatShiftTimeLocal, formatLateness, getPKTDateString, getPKTISOString, formatPKTTime, getLatenessInfo, isAttendanceLate, isLogSubmissionLate } from "@/hooks/useWorkSettings";
import { isWorkingDay } from "@/lib/workingDays";
import { useServerClock } from "@/hooks/useServerClock";
import {
  addDaysToDateStr,
  formatHourlyLeaveWindow,
  getActiveHourlyLeave,
  getFullDayLeaveForDate,
  isFullDayLeave,
  isTimedHourlyLeave,
  calculateAttendanceLatenessWithLeaves,
} from "@/lib/hourlyLeave";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import {
  buildTranslationsPayload,
  getLocalizedText,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Clock, LogIn, LogOut, ChevronLeft, ChevronRight, AlertTriangle, Loader2, CalendarOff } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isWeekend, isSameDay, addMonths, subMonths } from "date-fns";
import { AttendanceHeader } from "@/components/employee/attendance/AttendanceHeader";
import { TodayAttendanceCard } from "@/components/employee/attendance/TodayAttendanceCard";
import { AttendanceCalendarCard } from "@/components/employee/attendance/AttendanceCalendarCard";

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
  const { shiftStart, shiftEnd, workingDays, workingDaysOfWeek, graceMinutes, onsiteLatitude, onsiteLongitude, geofenceRadiusMeters, geofenceEnabled, onsiteIp, onsiteIpEnabled } = useWorkSettings();
  const verifiedIpRef = useRef<string | null>(null);
  const [workMode, setWorkMode] = useState("");
  const [notes, setNotes] = useState("");
  const [notesTranslated, setNotesTranslated] = useState("");
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [calMonth, setCalMonth] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [clockOutConfirmOpen, setClockOutConfirmOpen] = useState(false);
  const [lateConfirmOpen, setLateConfirmOpen] = useState(false);
  const [earlyClockOutInfo, setEarlyClockOutInfo] = useState<{ isEarly: boolean; remainingText: string } | null>(null);
  const today = getPKTDateString();

  // Check for any open (unclosed) attendance session
  const { data: openSession, isLoading: isLoadingOpen } = useQuery({
    queryKey: ["attendance-open-session", user?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("attendance")
        .select("*")
        .eq("user_id", user!.id)
        .is("clock_out", null)
        .not("clock_in", "is", null)
        .order("clock_in", { ascending: false })
        .limit(1)
        .maybeSingle();
      return data;
    },
    enabled: !!user?.id,
    staleTime: 30000,
    refetchInterval: 30000,
  });

  // Today's attendance sessions (ordered earliest-first; supports multiple sessions per day)
  const { data: todayRecords = [], isLoading: isLoadingToday } = useQuery({
    queryKey: ["attendance-today", user?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("attendance")
        .select("*")
        .eq("user_id", user!.id)
        .eq("date", today)
        .order("clock_in", { ascending: true });
      return data || [];
    },
    enabled: !!user?.id,
    staleTime: 30000,
  });

  const todayFirstRecord = todayRecords[0] ?? null;
  const todayRecord = todayRecords[todayRecords.length - 1] ?? null;
  const todayLateRecord = todayRecords.find((r: any) => r.is_late) ?? null;

  // Check if today is a tenant holiday (for pre-clock-in late warning consistency)
  const { data: isTodayHoliday = false } = useQuery({
    queryKey: ["today-holiday", today],
    queryFn: async () => {
      const { data } = await supabase
        .from("holidays")
        .select("id")
        .eq("date", today)
        .limit(1);
      return (data?.length ?? 0) > 0;
    },
    enabled: !!user?.id,
    staleTime: 300000,
  });

  // Monthly attendance
  const monthStart = format(startOfMonth(calMonth), "yyyy-MM-dd");
  const monthEnd = format(endOfMonth(calMonth), "yyyy-MM-dd");
  const { data: monthRecords = [] } = useQuery({
    queryKey: ["attendance-month", user?.id, monthStart],
    queryFn: async () => {
      const { data } = await supabase
        .from("attendance")
        .select("*")
        .eq("user_id", user!.id)
        .gte("date", monthStart)
        .lte("date", monthEnd);
      return data || [];
    },
    enabled: !!user?.id,
  });

  // Monthly logs for log status indicators
  const { data: monthLogs = [] } = useQuery({
    queryKey: ["my-month-logs", user?.id, monthStart],
    queryFn: async () => {
      const { data } = await supabase
        .from("daily_logs")
        .select("log_date, is_late, hours, submitted_at")
        .eq("user_id", user!.id)
        .eq("status", "submitted")
        .gte("log_date", monthStart)
        .lte("log_date", monthEnd);
      return data || [];
    },
    staleTime: 30000,
    enabled: !!user?.id && features.logs,
  });

  // Today's approved leaves check (includes +/-1 day for overnight hourly leave windows)
  const { data: todayApprovedLeaves = [], isLoading: isLoadingTodayLeave } = useQuery({
    queryKey: ["my-approved-leave-today", user?.id, today],
    queryFn: async () => {
      const minD = addDaysToDateStr(today, -1);
      const maxD = addDaysToDateStr(today, 1);
      const { data } = await supabase
        .from("leave_requests")
        .select("id, start_date, end_date, days_count, hours, start_time, end_time, status, leave_types(name)")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .lte("start_date", maxD)
        .gte("end_date", minD);
      return (data || []) as any[];
    },
    enabled: !!user?.id,
    staleTime: 30000,
    refetchInterval: 30000,
  });

  const { serverNowMs } = useServerClock(todayApprovedLeaves);
  const activeFullDayLeave = useMemo(
    () => getFullDayLeaveForDate(todayApprovedLeaves, today),
    [todayApprovedLeaves, today]
  );
  const activeHourlyLeave = useMemo(
    () => getActiveHourlyLeave(todayApprovedLeaves, serverNowMs),
    [todayApprovedLeaves, serverNowMs]
  );
  const todayApprovedLeave = activeFullDayLeave || activeHourlyLeave;
  const hasTimedHourlyLeaveToday = useMemo(
    () => todayApprovedLeaves.some((l) => isTimedHourlyLeave(l) && l.start_date === today),
    [todayApprovedLeaves, today]
  );

  // Monthly approved leave requests
  const { data: monthLeaves = [] } = useQuery({
    queryKey: ["my-month-leaves", user?.id, monthStart],
    queryFn: async () => {
      const { data } = await supabase
        .from("leave_requests")
        .select("*, leave_types(name)")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .or(`start_date.lte.${monthEnd},end_date.gte.${monthStart}`);
      return data || [];
    },
    enabled: !!user?.id,
  });

  const getLeaveForDay = (d: Date) => {
    const dateStr = format(d, "yyyy-MM-dd");
    return monthLeaves.find((l: any) => dateStr >= l.start_date && dateStr <= l.end_date);
  };

  // Monthly approved remote work requests
  const { data: monthWfh = [] } = useQuery({
    queryKey: ["my-wfh-requests", user?.id, "month", monthStart],
    queryFn: async () => {
      const { data } = await supabase
        .from("remote_work_requests")
        .select("*")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .lte("start_date", monthEnd)
        .gte("end_date", monthStart);
      return data || [];
    },
    enabled: !!user?.id,
  });

  const getWfhForDay = (d: Date) => {
    const dateStr = format(d, "yyyy-MM-dd");
    return monthWfh.find((w: any) => dateStr >= w.start_date && dateStr <= w.end_date);
  };

  // Check if there is an approved WFH request for today
  const { data: todayWfh } = useQuery({
    queryKey: ["my-wfh-today", user?.id, today],
    queryFn: async () => {
      const { data } = await supabase
        .from("remote_work_requests")
        .select("id")
        .eq("user_id", user!.id)
        .eq("status", "approved")
        .lte("start_date", today)
        .gte("end_date", today)
        .maybeSingle();
      return data;
    },
    enabled: !!user?.id,
  });

  const hasApprovedWfh = !!todayWfh;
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
      const { data } = await supabase
        .from("daily_logs")
        .select("*, projects(name)")
        .eq("user_id", user!.id)
        .eq("log_date", dateStr)
        .eq("status", "submitted");
      return data || [];
    },
    staleTime: 30000,
    enabled: !!user?.id && !!selectedDay,
  });

  // Live timer
  useEffect(() => {
    if (!openSession?.clock_in) return;
    const start = new Date(openSession.clock_in).getTime();
    const tick = () => setElapsed(Math.floor((new Date().getTime() - start) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [openSession]);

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
    setLoading(true);
    setLateConfirmOpen(false);
    try {
      // Calculate reminder time = shift end - 15 minutes (PKT)
      let reminderTime: string | null = null;
      if (shiftEnd) {
        const [endHour, endMin] = shiftEnd.split(":").map(Number);
        if (!isNaN(endHour) && !isNaN(endMin)) {
          const shiftEndTrimmed = shiftEnd.substring(0, 5);
          const reminderDate = new Date(`${today}T${shiftEndTrimmed}:00+05:00`);
          if (shiftStart && shiftEnd < shiftStart) {
            reminderDate.setDate(reminderDate.getDate() + 1);
          }
          reminderDate.setMinutes(reminderDate.getMinutes() - 15);
          reminderTime = reminderDate.toISOString();
        }
      }

      const notesTranslations = buildTranslationsPayload(null, language, {
        notes: notesTranslated,
      });
      const { error } = await supabase.from("attendance").insert({
        user_id: user!.id,
        date: today,
        clock_in: getPKTISOString(),
        work_mode: workMode,
        notes: notes || null,
        translations: notesTranslations,
        log_reminder_time: reminderTime,
      } as any);
      if (error) throw error;
      setNotes("");
      setNotesTranslated("");
      await supabase.from("audit_logs").insert({
        actor_id: user!.id,
        action: "attendance.clocked_in",
        target_entity: "attendance",
        metadata: {
          clock_in: getPKTISOString(),
          work_mode: workMode,
          notes: notes || null,
          date: today,
          ...(verifiedIpRef.current ? { ip_address: verifiedIpRef.current } : {}),
        },
      });
      toast.success(t("my.toasts.clockedIn"));
      queryClient.invalidateQueries({ queryKey: ["attendance-today"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-open-session"] });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setLoading(false); }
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
      clockInIso: new Date(serverNowMs).toISOString(),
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

  const onClockOutClick = async () => {
    const info = getEarlyClockOutData();
    if (info.isEarly) {
      setEarlyClockOutInfo(info);
      setClockOutConfirmOpen(true);
    } else {
      handleClockOut();
    }
  };

  const handleClockOut = async () => {
    if (!openSession) return;
    setLoading(true);
    setClockOutConfirmOpen(false);
    try {
      const { error } = await supabase.from("attendance")
        .update({ clock_out: getPKTISOString() })
        .eq("id", openSession.id);
      if (error) throw error;
      await supabase.from("audit_logs").insert({
        actor_id: user!.id,
        action: "attendance.clocked_out",
        target_entity: "attendance",
        target_id: openSession.id,
        metadata: {
          clock_out: getPKTISOString(),
          date: today,
        },
      });
      toast.success(t("my.toasts.clockedOut"));
      queryClient.invalidateQueries({ queryKey: ["attendance-today"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-open-session"] });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setLoading(false); }
  };

  const hasOpenSession = !!openSession?.clock_in && !openSession?.clock_out;
  const isOpenSessionFromDifferentDay = hasOpenSession && openSession?.date !== today;
  const isOnApprovedLeaveToday = !!activeFullDayLeave || !!activeHourlyLeave;
  const canClockIn =
    !hasOpenSession &&
    !isOnApprovedLeaveToday &&
    (!todayRecord || hasTimedHourlyLeaveToday || (todayRecord as any)?.clockout_reason === "hourly_leave");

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
      timeZone: "Asia/Karachi",
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(new Date())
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
              isOnApprovedLeaveToday={isOnApprovedLeaveToday}
              activeHourlyLeave={activeHourlyLeave}
              todayApprovedLeave={todayApprovedLeave}
              canClockIn={canClockIn}
              canClockInRemote={canClockInRemote}
              featuresLogs={features.logs}
              featuresLeave={features.leave}
              elapsed={elapsed}
              workMode={workMode}
              setWorkMode={setWorkMode}
              notes={notes}
              setNotes={setNotes}
              loading={loading}
              formatDuration={formatDuration}
              localizeMode={localizeMode}
              onClockIn={handleClockIn}
              onClockOutClick={onClockOutClick}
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
                    {t("my.activeSession", { mode: localizeMode(openSession?.work_mode) })}
                  </Badge>
                  {!features.logs && (
                    <Button
                      onClick={onClockOutClick}
                      disabled={loading}
                      size="lg"
                      variant="destructive"
                      className="w-full max-w-xs rounded-button mt-2"
                    >
                      {loading ? (
                        <Loader2 className="h-5 w-5 me-2 animate-spin" />
                      ) : (
                        <LogOut className="h-5 w-5 me-2" />
                      )}
                      {t("my.clockOut")}
                    </Button>
                  )}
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
                    <Button onClick={handleClockIn} disabled={loading} size="lg" className="w-full rounded-button">
                      <LogIn className="h-5 w-5 me-2" />
                      {t("my.clockIn")}
                    </Button>
                  </div>
                </>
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
                <div className="space-y-3">
                  {selectedRecords.map((rec) => (
                    <div key={rec.id} className="p-3 bg-muted rounded-md space-y-1 text-sm relative">
                      <Badge variant="outline" className="absolute top-3 end-3 text-[10px] capitalize">{localizeMode(rec.work_mode)}</Badge>
                      <p><strong>{t("my.calendar.clockInLabel")}</strong> {toArabicDigits(formatPKTTime(rec.clock_in!))}</p>
                      <p><strong>{t("my.calendar.clockOutLabel")}</strong> {rec.clock_out ? toArabicDigits(formatPKTTime(rec.clock_out)) : t("my.calendar.active")}</p>
                      {rec.clock_in && (
                        <p>
                          <strong>{t("my.duration")}</strong>{" "}
                          <span dir="ltr">
                            {formatDuration(
                              Math.floor(
                                ((rec.clock_out ? new Date(rec.clock_out) : new Date()).getTime() -
                                  new Date(rec.clock_in).getTime()) /
                                  1000
                              )
                            )}
                          </span>
                          {!rec.clock_out && ` ${t("my.soFar")}`}
                        </p>
                      )}
                      {rec.is_late && (
                        <p className="text-amber-600 font-medium flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" /> {t("my.calendar.lateBy", { lateness: toArabicDigits(formatLateness(rec.minutes_late ?? 0)) })}
                        </p>
                      )}
                      {rec.notes && (
                        <p>
                          <strong>{t("my.calendar.notesLabel")}</strong>{" "}
                          {getLocalizedText(rec.notes, (rec as any).translations, "notes", language)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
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
