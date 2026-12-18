import { useState, useMemo, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { MetricCard } from "@/components/ui/metric-card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Camera, Search, TrendingUp, Check, AlertCircle, Clock } from "lucide-react";
import {
  format,
  eachDayOfInterval,
  startOfMonth,
  endOfMonth,
  subDays,
  parseISO,
  startOfWeek,
  endOfWeek,
  addDays,
  max as maxDate,
  min as minDate,
} from "date-fns";
import { getPKTDateString, formatPKTTime, formatTime12h } from "@/hooks/useWorkSettings";
import { CATEGORIES } from "@/utils/logDateUtils";
import html2canvas from "html2canvas";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import { useFilterDepartments } from "@/hooks/useDepartments";
import { isWorkingDay } from "@/lib/workingDays";
import {
  humanizeCategory,
  utilStatusFromPct,
  utilStatusBadgeClass,
  initialsFromName,
  exportCSV,
  exportPNG,
  getWorkingDays,
  smoothPath,
  type UtilStatus,
} from "./legacyReportHelpers";

export function MissedLogsReport() {
  const { t } = useTranslation(["reports", "common"]);
  const [startDate, setStartDate] = useState(format(startOfMonth(new Date(getPKTDateString())), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(getPKTDateString());
  const [dept, setDept] = useState("all");
  const { filterDepartments } = useFilterDepartments();
  const [repeatFilter, setRepeatFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [remindingId, setRemindingId] = useState<string | null>(null);

  const todayStr = getPKTDateString();

  const { data: missed } = useQuery({
    queryKey: ["missed-report", startDate, endDate],
    queryFn: async () => {
      const { data } = await supabase
        .from("missed_logs")
        .select("*, users(full_name, department, role, status, designation, join_date, created_at, working_days, working_days_of_week)")
        .gte("log_date", startDate)
        .lte("log_date", endDate)
        .order("log_date", { ascending: false });
      return data || [];
    },
  });

  const { data: activeWorkforce = [] } = useQuery({
    queryKey: ["missed-report-workforce"],
    queryFn: async () => {
      const { data } = await supabase
        .from("users")
        .select("id, full_name, department, role, designation, join_date, created_at, working_days")
        .eq("status", "active")
        .in("role", [...WORKFORCE_ROLES]);
      return (data || []).filter((u: any) => isWorkforceMember(u));
    },
  });

  const { data: leaves = [] } = useQuery({
    queryKey: ["missed-report-leaves", startDate, endDate],
    queryFn: async () => {
      const { data } = await supabase
        .from("leave_requests")
        .select("user_id, start_date, end_date, hours")
        .eq("status", "approved")
        .lte("start_date", endDate)
        .gte("end_date", startDate);
      return data || [];
    },
  });

  const { data: dailyLogs = [] } = useQuery({
    queryKey: ["missed-report-logs", startDate, endDate],
    queryFn: async () => {
      const { data } = await supabase
        .from("daily_logs")
        .select("user_id, log_date, hours")
        .gte("log_date", startDate)
        .lte("log_date", endDate)
        .in("status", ["submitted", "approved"]);
      return data || [];
    },
  });

  const { data: cutoffSetting } = useQuery({
    queryKey: ["missed-report-cutoff"],
    queryFn: async () => {
      const { data } = await supabase
        .from("system_settings")
        .select("value")
        .eq("key", "default_shift_end")
        .maybeSingle();
      return data?.value || "19:00";
    },
  });

  const baseMissed = useMemo(() => {
    if (!missed) return [];
    return missed.filter((m) => {
      const u = m.users as any;
      if (!u || !u.full_name) return false;
      if (u.status !== "active") return false;
      if (!WORKFORCE_ROLES.includes(u.role) || !isWorkforceMember(u)) return false;

      const userWd = u.working_days ?? 5;
      if (!isWorkingDay(m.log_date, u.working_days_of_week, userWd)) return false;

      const joinDate = u.join_date || (u.created_at ? u.created_at.split("T")[0] : null);
      if (joinDate && m.log_date < joinDate) return false;

      const dayLeave = leaves.find(
        (l: any) =>
          l.user_id === m.user_id && l.start_date <= m.log_date && l.end_date >= m.log_date
      );
      if (dayLeave) {
        if (!dayLeave.hours) return false;
        const userLogsToday = dailyLogs.filter(
          (l: any) => l.user_id === m.user_id && l.log_date === m.log_date
        );
        const loggedHoursToday = userLogsToday.reduce((sum, l: any) => sum + Number(l.hours), 0);
        if (loggedHoursToday + (dayLeave.hours || 0) >= 8) return false;
      }

      return true;
    });
  }, [missed, leaves, dailyLogs]);

  const missCountByUser = useMemo(() => {
    const map: Record<string, number> = {};
    baseMissed.forEach((m) => {
      if (!m.user_id) return;
      map[m.user_id] = (map[m.user_id] || 0) + 1;
    });
    return map;
  }, [baseMissed]);

  const filteredMissed = useMemo(() => {
    const q = search.trim().toLowerCase();
    return baseMissed.filter((m) => {
      const userDept = (m.users as any)?.department || "Other";
      if (dept !== "all" && userDept !== dept) return false;
      const name = ((m.users as any)?.full_name || "").toLowerCase();
      if (q && !name.includes(q)) return false;
      const count = m.user_id ? missCountByUser[m.user_id] || 0 : 0;
      if (repeatFilter === "1" && count !== 1) return false;
      if (repeatFilter === "2+" && count < 2) return false;
      if (repeatFilter === "3+" && count < 3) return false;
      return true;
    });
  }, [baseMissed, dept, search, repeatFilter, missCountByUser]);

  const kpis = useMemo(() => {
    const detectedTodayCount = filteredMissed.filter((m) => m.log_date === todayStr).length;
    const todayDow = parseISO(todayStr).getDay();
    const loggedTodayUserIds = new Set(
      dailyLogs.filter((l: any) => l.log_date === todayStr && l.user_id).map((l: any) => l.user_id)
    );
    const liveUnloggedToday = activeWorkforce.filter((u: any) => {
      const uDept = u.department || "Other";
      if (dept !== "all" && uDept !== dept) return false;
      const uWd = u.working_days ?? 5;
      if (todayDow === 0 || (todayDow === 6 && uWd === 5)) return false;
      const joinDate = u.join_date || (u.created_at ? u.created_at.split("T")[0] : null);
      if (joinDate && joinDate > todayStr) return false;
      const onFullLeaveToday = leaves.some(
        (l: any) => l.user_id === u.id && !l.hours && l.start_date <= todayStr && l.end_date >= todayStr
      );
      if (onFullLeaveToday) return false;
      return !loggedTodayUserIds.has(u.id);
    }).length;
    const todayCount = detectedTodayCount > 0 ? detectedTodayCount : liveUnloggedToday;
    const todaySub =
      detectedTodayCount > 0
        ? t("reports:missedLogs.kpis.detectedAfterCutoff")
        : "Not yet logged today (live)";
    const monthStart = format(startOfMonth(parseISO(todayStr)), "yyyy-MM-dd");
    const monthMisses = baseMissed.filter((m) => m.log_date >= monthStart && m.log_date <= todayStr);
    const monthByUser: Record<string, number> = {};
    monthMisses.forEach((m) => {
      if (!m.user_id) return;
      monthByUser[m.user_id] = (monthByUser[m.user_id] || 0) + 1;
    });
    const repeatMisses = Object.values(monthByUser).filter((c) => c > 1).length;

    const deptMap: Record<string, number> = {};
    filteredMissed.forEach((m) => {
      const d = (m.users as any)?.department || "Other";
      deptMap[d] = (deptMap[d] || 0) + 1;
    });
    const topDept = Object.entries(deptMap).sort((a, b) => b[1] - a[1])[0];

    const cutoffRaw = (cutoffSetting || "19:00").substring(0, 5);
    const [ch, cm] = cutoffRaw.split(":").map(Number);
    const cutoffDisplay =
      !Number.isNaN(ch)
        ? `${ch % 12 || 12}:${String(cm || 0).padStart(2, "0")}`
        : formatTime12h(cutoffRaw);

    return {
      todayCount,
      todaySub,
      repeatMisses,
      topDeptName: topDept?.[0] || "—",
      topDeptCount: topDept?.[1] || 0,
      cutoffDisplay: toArabicDigits(cutoffDisplay),
    };
  }, [filteredMissed, baseMissed, todayStr, cutoffSetting, activeWorkforce, dailyLogs, leaves, dept, t]);

  const deptRows = useMemo(() => {
    const map: Record<string, number> = {};
    filteredMissed.forEach((m) => {
      const d = (m.users as any)?.department || "Other";
      map[d] = (map[d] || 0) + 1;
    });
    const max = Math.max(1, ...Object.values(map));
    return Object.entries(map)
      .map(([name, value]) => ({
        name,
        value,
        pct: Math.round((value / max) * 100),
      }))
      .sort((a, b) => b.value - a.value);
  }, [filteredMissed]);

  const trend7 = useMemo(() => {
    const end = parseISO(endDate);
    const start = subDays(end, 6);
    const days = eachDayOfInterval({ start, end });
    const counts: Record<string, number> = {};
    // Use baseMissed for trend so dept filter doesn't empty the week chart oddly — actually use filtered for consistency with filters
    filteredMissed.forEach((m) => {
      counts[m.log_date] = (counts[m.log_date] || 0) + 1;
    });
    return days.map((d) => {
      const dateStr = format(d, "yyyy-MM-dd");
      return { date: d, dateStr, label: formatDate(d, "MMM d"), count: counts[dateStr] || 0 };
    });
  }, [filteredMissed, endDate]);

  const trendYMax = useMemo(() => {
    const m = Math.max(0, ...trend7.map((d) => d.count));
    if (m <= 3) return 3;
    if (m <= 6) return 6;
    if (m <= 9) return 9;
    return Math.ceil(m / 3) * 3;
  }, [trend7]);

  const sendReminder = async (m: (typeof filteredMissed)[0]) => {
    if (!m.user_id) return;
    setRemindingId(m.id);
    try {
      const { error } = await supabase.from("notifications").insert({
        user_id: m.user_id,
        type: "missed_log_reminder",
        channel: "in_app",
        metadata: {
          title: "Missed daily log reminder",
          message: `Please submit your daily log for ${format(parseISO(m.log_date), "MMM d, yyyy")}.`,
          log_date: m.log_date,
        },
        read: false,
      });
      if (error) throw error;
      toast.success(t("reports:missedLogs.reminderQueued"));
    } catch (e: any) {
      toast.error(translateError(e) || t("reports:missedLogs.reminderFailed"));
    } finally {
      setRemindingId(null);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
        {[
          { label: t("reports:missedLogs.kpis.missedToday"), value: formatNumber(kpis.todayCount), sub: kpis.todaySub },
          { label: t("reports:missedLogs.kpis.repeatMisses"), value: formatNumber(kpis.repeatMisses), sub: t("reports:missedLogs.kpis.moreThanOnce") },
          {
            label: kpis.topDeptName === "—" ? t("reports:missedLogs.kpis.topDepartment") : kpis.topDeptName,
            value: formatNumber(kpis.topDeptCount),
            sub: t("reports:missedLogs.kpis.largestAffected"),
          },
          { label: t("reports:missedLogs.kpis.cutoff"), value: kpis.cutoffDisplay, sub: t("reports:missedLogs.kpis.defaultCutoff") },
        ].map((k) => (
          <MetricCard key={k.label} label={k.label} value={k.value} sub={k.sub} />
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2.5 min-w-0">
          <div>
            <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("reports:missedLogs.filters.start")}</div>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-9 w-[180px] min-w-[180px] text-[12px]"
            />
          </div>
          <div>
            <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("reports:missedLogs.filters.end")}</div>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-9 w-[180px] min-w-[180px] text-[12px]"
            />
          </div>
          <div>
            <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("reports:missedLogs.filters.department")}</div>
            <Select value={dept} onValueChange={setDept}>
              <SelectTrigger className="h-9 w-[180px] min-w-[180px] text-[12px]">
                <SelectValue placeholder={t("reports:missedLogs.filters.allDepartments")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("reports:missedLogs.filters.allDepartments")}</SelectItem>
                {filterDepartments.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("reports:missedLogs.filters.repeatMisses")}</div>
            <Select value={repeatFilter} onValueChange={setRepeatFilter}>
              <SelectTrigger className="h-9 w-[160px] min-w-[160px] text-[12px]">
                <SelectValue placeholder={t("reports:missedLogs.filters.allEmployees")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("reports:missedLogs.filters.allEmployees")}</SelectItem>
                <SelectItem value="1">{t("reports:missedLogs.filters.oneMiss")}</SelectItem>
                <SelectItem value="2+">{t("reports:missedLogs.filters.twoPlusMisses")}</SelectItem>
                <SelectItem value="3+">{t("reports:missedLogs.filters.threePlusMisses")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">{t("reports:missedLogs.filters.searchEmployee")}</div>
            <div className="relative">
              <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8B8B92]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("reports:missedLogs.filters.searchPlaceholder")}
                className="h-9 w-[220px] min-w-[220px] ps-8 text-[12px]"
              />
            </div>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-9 text-[12px] shrink-0"
          onClick={() =>
            exportCSV(
              filteredMissed.map((m) => ({
                Employee: (m.users as any)?.full_name,
                Department: (m.users as any)?.department || "",
                Date: m.log_date,
                Detected: m.detected_at,
                Misses: m.user_id ? missCountByUser[m.user_id] || 1 : 1,
              })),
              "missed-logs.csv"
            )
          }
        >
          <Download className="h-3.5 w-3.5 me-1.5" />
          {t("reports:missedLogs.csvExport")}
        </Button>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <div className="bg-white border border-black/[0.075] rounded-xl p-4 min-w-0">
          <div className="mb-3">
            <div className="text-[13px] font-bold text-[#17171A]">{t("reports:missedLogs.byDeptTitle")}</div>
            <div className="text-[10px] text-[#96969D] mt-0.5">{t("reports:missedLogs.byDeptSub")}</div>
          </div>
          <div className="text-[8px] text-[#9A9AA0] mb-2 ps-[120px]">
            {t("reports:missedLogs.byDeptAxis")} <span className="rtl:inline-block rtl:rotate-180">→</span>
          </div>
          {deptRows.length === 0 ? (
            <p className="text-[12px] text-[#8B8B92] py-8 text-center">{t("reports:missedLogs.noDeptData")}</p>
          ) : (
            <div className="space-y-2.5">
              {deptRows.map((row) => (
                <div key={row.name} className="flex items-center gap-2.5">
                  <div className="w-[110px] shrink-0 text-[11px] font-medium text-[#55555C] truncate" title={row.name}>
                    {row.name}
                  </div>
                  <div className="flex-1 h-2 rounded-full bg-[#F0F0F2] overflow-hidden min-w-0">
                    <div
                      className="h-full rounded-full bg-[#EB5A1E]"
                      style={{ width: `${Math.min(100, row.pct)}%` }}
                    />
                  </div>
                  <div className="w-10 text-end text-[11px] font-semibold text-[#333338]">{formatNumber(row.value)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-black/[0.075] rounded-xl p-4 min-w-0">
          <div className="mb-3">
            <div className="text-[13px] font-bold text-[#17171A]">{t("reports:missedLogs.trendTitle")}</div>
            <div className="text-[10px] text-[#96969D] mt-0.5">{t("reports:missedLogs.trendSub")}</div>
          </div>
          <div className="h-[180px]">
            <svg viewBox="0 0 700 180" preserveAspectRatio="none" className="w-full h-full overflow-visible">
              <g stroke="#E8E8EB" strokeWidth="1">
                <line x1="48" y1="25" x2="680" y2="25" />
                <line x1="48" y1="62" x2="680" y2="62" />
                <line x1="48" y1="99" x2="680" y2="99" />
                <line x1="48" y1="136" x2="680" y2="136" />
              </g>
              <line x1="48" y1="20" x2="48" y2="145" stroke="#CFCFD5" strokeWidth="1" />
              <line x1="48" y1="145" x2="680" y2="145" stroke="#CFCFD5" strokeWidth="1" />
              <g fill="#A0A0A7" fontSize="9">
                <text x="40" y="139" textAnchor="end">{formatNumber(0)}</text>
                <text x="40" y="102" textAnchor="end">{formatNumber(Math.round(trendYMax / 3))}</text>
                <text x="40" y="65" textAnchor="end">{formatNumber(Math.round((trendYMax * 2) / 3))}</text>
                <text x="40" y="28" textAnchor="end">{formatNumber(trendYMax)}</text>
              </g>
              <text
                x="14"
                y="88"
                fill="#A0A0A7"
                fontSize="9"
                transform="rotate(-90 14 88)"
                textAnchor="middle"
              >
                {t("reports:missedLogs.trendAxis")}
              </text>
              {(() => {
                const n = trend7.length;
                const x0 = 55;
                const x1 = 625;
                const y0 = 145;
                const yTop = 25;
                const span = Math.max(1, n - 1);
                const yFor = (v: number) =>
                  y0 - (Math.min(trendYMax, Math.max(0, v)) / trendYMax) * (y0 - yTop);
                const pts = trend7.map((d, i) => ({
                  x: x0 + ((x1 - x0) * i) / span,
                  y: yFor(d.count),
                  label: d.label,
                }));
                const path = pts
                  .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                  .join(" ");
                return (
                  <>
                    {pts.map((p) => (
                      <text key={p.label} x={p.x} y={162} textAnchor="middle" fill="#A0A0A7" fontSize="9">
                        {p.label}
                      </text>
                    ))}
                    {path && (
                      <path d={path} fill="none" stroke="#EB5A1E" strokeWidth="2.5" strokeLinejoin="round" />
                    )}
                    <g fill="#EB5A1E">
                      {pts.map((p) => (
                        <circle key={"c" + p.label} cx={p.x} cy={p.y} r={4} />
                      ))}
                    </g>
                  </>
                );
              })()}
            </svg>
          </div>
        </div>
      </div>

      {/* Data table */}
      <div className="bg-white border border-black/[0.075] rounded-[13px] overflow-hidden min-w-0">
        <div className="overflow-x-auto">
          <div className="min-w-[900px]">
            <div
              className={cn(filteredMissed.length > 8 && "max-h-[470px] overflow-y-auto")}
              style={{ scrollbarGutter: "stable" }}
            >
              <div
                className="sticky top-0 z-10 grid items-center gap-3 bg-[#F8F7F6] border-b border-black/[0.07] min-h-[38px] px-[13px] text-[9px] font-bold text-[#A0A0A7] tracking-[0.055em]"
                style={{ gridTemplateColumns: "minmax(180px,1fr) 140px 125px 110px 120px 120px" }}
              >
                <div>{t("reports:missedLogs.columns.employee")}</div>
                <div>{t("reports:missedLogs.columns.department")}</div>
                <div>{t("reports:missedLogs.columns.date")}</div>
                <div>{t("reports:missedLogs.columns.detected")}</div>
                <div className="text-center">{t("reports:missedLogs.columns.misses")}</div>
                <div className="text-center">{t("reports:missedLogs.columns.action")}</div>
              </div>
              {filteredMissed.length === 0 ? (
                <div className="text-center text-[12px] text-[#8B8B92] py-8">{t("reports:missedLogs.empty")}</div>
              ) : (
                filteredMissed.map((m) => {
                  const missCount = m.user_id ? missCountByUser[m.user_id] || 1 : 1;
                  return (
                    <div
                      key={m.id}
                      className="grid items-center gap-3 min-h-[48px] px-[13px] py-2 border-b border-black/[0.05] last:border-b-0 text-[10.5px] text-[#4B4B52] hover:bg-[#FCFBFA]"
                      style={{ gridTemplateColumns: "minmax(180px,1fr) 140px 125px 110px 120px 120px" }}
                    >
                      <div className="font-bold text-[#303035] whitespace-nowrap overflow-hidden text-ellipsis">
                        {(m.users as any)?.full_name || "—"}
                      </div>
                      <div className="min-w-0 whitespace-nowrap overflow-hidden text-ellipsis">
                        {(m.users as any)?.department || "—"}
                      </div>
                      <div>{formatDate(parseISO(m.log_date), "MMM d, yyyy")}</div>
                      <div className="text-[#8B8B92]">{toArabicDigits(formatPKTTime(m.detected_at))}</div>
                      <div className="flex justify-center">
                        <span className="inline-flex items-center justify-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold bg-[#FDF3E3] text-[#A9720B] whitespace-nowrap">
                          {missCount === 1
                            ? t("reports:missedLogs.missSingular", { count: formatNumber(missCount) })
                            : t("reports:missedLogs.missPlural", { count: formatNumber(missCount) })}
                        </span>
                      </div>
                      <div className="flex justify-center">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-[30px] px-2.5 text-[9px] font-semibold"
                          disabled={!m.user_id || remindingId === m.id}
                          onClick={() => sendReminder(m)}
                        >
                          {remindingId === m.id ? "…" : t("reports:missedLogs.remind")}
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
