import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "sonner";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  getLocalizedText,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/ui/page-header";
import { SearchInput } from "@/components/ui/search-input";
import { EmptyState } from "@/components/ui/empty-state";
import { DataRow, RowPrimary, RowSecondary, RowDataGrid, RowDataItem, RowBadgeItem, RowActions, TableHeader, editButtonClass } from "@/components/ui/data-row";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import { Download, Pencil, AlertTriangle, Search } from "lucide-react";
import { format } from "date-fns";
import { formatLateness, getPKTDateString, formatPKTTime } from "@/hooks/useWorkSettings";
import { msToPKTHHMM, toPKTDateString } from "@/lib/hourlyLeave";
import { sortPresentFirst } from "@/lib/attendance";
import { LateWaiveDialog, LateWaiveTarget } from "@/components/LateWaiveDialog";
import { waiveReasonLabel, fetchLateDeductionPeriods, isDateInLateDeductionPeriods } from "@/lib/lateDeductions";
import { AttendanceView } from "@/components/admin/PeopleViews";
import { tx, useAdminUi } from "@/components/admin/kit";

export default function AttendanceAdminPage() {
  const { user, profile } = useAuth();
  const { language } = useLanguage();
  const { t } = useTranslation(["attendance", "common"]);
  const isAdmin = profile?.role === "admin";
  const adminUi = useAdminUi();
  const isPrivileged = profile?.role === "admin" || profile?.role === "hr_manager";
  const localizeMode = (mode?: string | null) => {
    if (mode === "onsite" || mode === "office") return t("attendance:admin.onsite");
    if (mode === "remote" || mode === "wfh") return t("attendance:admin.remote");
    return mode || "—";
  };
  const queryClient = useQueryClient();
  const [selectedDate, setSelectedDate] = useState(getPKTDateString());
  const [statusFilter, setStatusFilter] = useState("present");
  const [workModeFilter, setWorkModeFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [editRecord, setEditRecord] = useState<any>(null);
  const [editClockIn, setEditClockIn] = useState("");
  const [editClockOut, setEditClockOut] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editNotesTranslated, setEditNotesTranslated] = useState("");
  const [editWorkMode, setEditWorkMode] = useState("");
  const [saving, setSaving] = useState(false);
  const [waiveTarget, setWaiveTarget] = useState<LateWaiveTarget | null>(null);

  const ALLOWED_ATTENDANCE_ROLES = ["employee", "hr_manager", "project_manager"];

  const { data: records = [], isLoading } = useQuery({
    queryKey: ["admin-attendance", selectedDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance")
        .select("*, users!attendance_user_id_fkey(full_name, department, email, role, is_oversight, shift_start, has_custom_shift)")
        .eq("date", selectedDate)
        .order("clock_in", { ascending: true });
      if (error) throw error;
      return (data || []).filter((r: any) => ALLOWED_ATTENDANCE_ROLES.includes(r.users?.role));
    },
  });

  const { data: openSessions = [] } = useQuery({
    queryKey: ["admin-open-sessions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance")
        .select("*, users!attendance_user_id_fkey(full_name, department, role, is_oversight)")
        .is("clock_out", null)
        .not("clock_in", "is", null)
        .order("clock_in", { ascending: true });
      if (error) throw error;
      return (data || []).filter((s: any) => ALLOWED_ATTENDANCE_ROLES.includes(s.users?.role));
    },
  });

  const { data: activeUsers = [] } = useQuery({
    queryKey: ["admin-active-users", selectedDate],
    queryFn: async () => {
      const { data } = await supabase
        .from("users")
        .select("id, full_name, department, role, is_oversight, shift_start, has_custom_shift")
        .eq("status", "active")
        .in("role", ALLOWED_ATTENDANCE_ROLES)
        .lte("join_date", selectedDate);
      return data || [];
    },
  });

  // Active late waivers for this date, keyed by attendance id (empty if the feature isn't installed)
  const { data: waivers = {} as Record<string, any> } = useQuery({
    queryKey: ["admin-late-waivers", profile?.tenant_id, selectedDate],
    queryFn: async () => {
      let q = (supabase.from as any)("late_waivers")
        .select("attendance_id, reason, note, waived_at, waiver:users!late_waivers_waived_by_fkey(full_name)")
        .eq("attendance_date", selectedDate)
        .is("unwaived_at", null);
      if (profile?.tenant_id) q = q.eq("tenant_id", profile.tenant_id);
      const { data, error } = await q;
      if (error) return {};
      return Object.fromEntries((data || []).map((w: any) => [w.attendance_id, w]));
    },
    enabled: isPrivileged,
  });

  // Enabled late-deduction periods for the current tenant (hide Waive on pre-enablement dates)
  const { data: latePeriods = [] } = useQuery({
    queryKey: ["admin-late-deduction-periods", profile?.tenant_id],
    queryFn: () => fetchLateDeductionPeriods(profile?.tenant_id),
    enabled: isPrivileged,
  });

  // Mirrors the DB rule: HR can't act on own lateness or on another HR manager's,
  // and Waive is only available on dates counted inside an enabled late-deduction period.
  const canWaive = (r: any) =>
    isPrivileged &&
    r.clock_in && r.is_late && (r.minutes_late ?? 0) > 0 && !String(r.id).startsWith("absent-") &&
    (!!waivers[r.id] || isDateInLateDeductionPeriods(r.date, latePeriods)) &&
    (isAdmin || (r.user_id !== user?.id && r.users?.role !== "hr_manager"));

  const filtered = useMemo(() => {
    const userIdsWithAttendance = new Set(records.map((r: any) => r.user_id));
    const absentRecords = activeUsers
      .filter((u: any) => !userIdsWithAttendance.has(u.id))
      .map((u: any) => ({
        user_id: u.id,
        users: u,
        clock_in: null,
        clock_out: null,
        work_mode: null,
        notes: null,
        is_late: false,
        minutes_late: 0,
        hours_late: 0,
        date: selectedDate,
        id: "absent-" + u.id,
        auto_clocked_out: false,
        auto_clockout_notes: null,
      }));

    let list: any[] = [];
    if (statusFilter === "all") {
      list = [...records, ...absentRecords];
    } else if (statusFilter === "absent") {
      list = absentRecords;
    } else if (statusFilter === "present") {
      list = records.filter((r: any) => !!r.clock_in);
    } else if (statusFilter === "late") {
      list = records.filter((r: any) => r.clock_in && r.is_late);
    } else {
      list = records;
    }

    return sortPresentFirst(
      list.filter((r: any) => {
        if (workModeFilter !== "all" && (r.work_mode || "").toLowerCase() !== workModeFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          if (!(r.users?.full_name || "").toLowerCase().includes(q)) return false;
        }
        return true;
      })
    );
  }, [records, activeUsers, statusFilter, workModeFilter, searchQuery, selectedDate]);

  const lateCount = useMemo(() => filtered.filter((r: any) => r.clock_in && r.is_late).length, [filtered]);

  const formatDurationDisplay = (clockIn: string, clockOut: string | null) => {
    const end = clockOut ? new Date(clockOut) : new Date();
    const secs = Math.max(0, Math.floor((end.getTime() - new Date(clockIn).getTime()) / 1000));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    return `${toArabicDigits(`${h}h ${m}m`)}${!clockOut ? ` ${t("attendance:my.soFar")}` : ""}`;
  };

  const formatDuration = (clockIn: string, clockOut: string | null) => {
    const end = clockOut ? new Date(clockOut) : new Date();
    const secs = Math.max(0, Math.floor((end.getTime() - new Date(clockIn).getTime()) / 1000));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    return `${h}h ${m}m${!clockOut ? " (so far)" : ""}`;
  };

  // Format time to 12-hour for edit fields
  const to12Hour = (time24: string) => {
    const [h, m] = time24.split(":").map(Number);
    const suffix = h >= 12 ? "PM" : "AM";
    const hour12 = h % 12 || 12;
    return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
  };

  const pktHM = (iso: string | null) => (iso ? msToPKTHHMM(new Date(iso).getTime()) : "");

  const openEdit = (rec: any) => {
    setEditRecord(rec);
    setEditClockIn(pktHM(rec.clock_in));
    setEditClockOut(pktHM(rec.clock_out));
    setEditWorkMode(rec.work_mode || "onsite");
    setEditNotes(rec.notes || "");
    setEditNotesTranslated(getFieldTranslation(rec.translations, "notes", language));
  };

  const handleSaveEdit = async () => {
    if (!editRecord) return;
    const notesCheck = validateLocalizedField(editNotes, editNotesTranslated, language, {
      required: false,
    });
    if (!notesCheck.valid) {
      toast.error(notesCheck.error);
      return;
    }
    setSaving(true);
    try {
      const dateStr = editRecord.date;
      // Edit fields are always in PKT (+05:00). Unchanged fields preserve their stored timestamp,
      // so an auto clock-out at 12:00 AM next day isn't pulled back onto the clock-in day.
      const baseDate = editRecord.clock_in ? toPKTDateString(new Date(editRecord.clock_in).getTime()) : dateStr;
      const clockIn = editClockIn && editClockIn !== pktHM(editRecord.clock_in)
        ? new Date(`${baseDate}T${editClockIn}:00+05:00`).toISOString()
        : editRecord.clock_in;
      let clockOut: string | null = null;
      if (editClockOut && editClockOut === pktHM(editRecord.clock_out)) {
        clockOut = editRecord.clock_out;
      } else if (editClockOut) {
        const out = new Date(`${baseDate}T${editClockOut}:00+05:00`);
        // Auto clock-out is 12:00 AM; editing only the hour keeps "AM" (e.g. 2:00 AM), which lands
        // before clock-in and shows 0h 0m. Block it instead of saving a wrong time.
        if (clockIn && out <= new Date(clockIn)) {
          toast.error(t("attendance:admin.editDialog.clockOutBeforeIn", { time: toArabicDigits(to12Hour(editClockOut)) }));
          setSaving(false);
          return;
        }
        clockOut = out.toISOString();
      }

      const translationsPayload = buildTranslationsPayload(editRecord.translations, language, {
        notes: editNotesTranslated,
      });

      // Database triggers are the single source of truth for is_late, minutes_late, and hours_late.
      const { error } = await supabase.from("attendance").update({
        clock_in: clockIn,
        clock_out: clockOut,
        work_mode: editWorkMode,
        notes: editNotes || null,
        translations: translationsPayload,
        edited_by: user!.id,
      } as any).eq("id", editRecord.id);
      if (error) throw error;

      await supabase.from("audit_logs").insert({
        actor_id: user!.id,
        action: "attendance.edited",
        target_entity: "attendance",
        target_id: editRecord.id,
        metadata: {
          employee: editRecord.users?.full_name || editRecord.user_id,
          date: editRecord.date,
          new_clock_in: clockIn,
          new_clock_out: clockOut || null,
          work_mode: editWorkMode,
          notes: editNotes || null,
        },
      });

      toast.success(t("attendance:admin.editDialog.updated"));
      setEditRecord(null);
      queryClient.invalidateQueries({ queryKey: ["admin-attendance"] });
      queryClient.invalidateQueries({ queryKey: ["admin-open-sessions"] });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setSaving(false); }
  };

  const exportCSV = (list: any[] = filtered) => {
    const header = "Employee,Department,Clock In,Clock Out,Duration,Work Mode,Late,Minutes Late,Late Waived,Notes\n";
    const rows = list.map((r: any) => {
      const name = r.users?.full_name || "";
      const dept = r.users?.department || "";
      const ci = r.clock_in ? formatPKTTime(r.clock_in) : "";
      const co = r.clock_out ? formatPKTTime(r.clock_out) : "";
      const dur = r.clock_in ? formatDuration(r.clock_in, r.clock_out) : "";
      const localizedNotes = getLocalizedText(r.notes, r.translations, "notes", language);
      return `"${name}","${dept}","${ci}","${co}","${dur}","${r.work_mode || ""}","${r.is_late ? "Yes" : "No"}","${r.minutes_late ?? 0}","${waivers[r.id] ? "Yes" : "No"}","${localizedNotes}"`;
    }).join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `attendance_${selectedDate}.csv`;
    a.click();
  };

  const today = getPKTDateString();
  const staleOpenSessions = openSessions.filter((s: any) => s.date < today);

  return (
    <div data-fixed-header={adminUi ? undefined : true} className={adminUi ? "flex flex-col font-sans" : "flex flex-col flex-1 h-full min-h-0 gap-4 font-sans overflow-hidden"}>
      {adminUi ? (
        <AttendanceView
          users={activeUsers}
          records={records}
          loading={isLoading}
          date={selectedDate}
          setDate={setSelectedDate}
          onExport={exportCSV}
          onEdit={openEdit}
          canWaive={canWaive}
          waivers={waivers}
          stale={staleOpenSessions}
          onWaive={(r) =>
            setWaiveTarget({
              attendanceId: r.id,
              employeeName: r.users?.full_name || t("attendance:admin.employeeFallback"),
              date: r.date,
              minutesLate: r.minutes_late ?? 0,
              mode: waivers[r.id] ? "unwaive" : "waive",
            })
          }
        />
      ) : (<>
      <PageHeader
        title={t("attendance:admin.title")}
        actions={
          <button
            type="button"
            onClick={() => exportCSV()}
            className="flex items-center gap-2 bg-white border border-black/[0.08] rounded-[10px] px-4 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] transition-colors shadow-sm"
          >
            <Download className="h-3.5 w-3.5 text-[#4B4B52]" />
            {t("attendance:admin.exportCsv")}
          </button>
        }
      />

      {staleOpenSessions.length > 0 && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-[14px] p-4 shadow-sm shrink-0">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle className="h-4 w-4 text-[#D97706]" />
            <h3 className="text-sm font-bold text-[#92400E]">{t("attendance:admin.openSessionsTitle")}</h3>
          </div>
          <div className="divide-y divide-black/10 max-h-24 overflow-y-auto">
            {staleOpenSessions.map((s: any) => (
              <p key={s.id} className="text-xs text-[#B45309] py-2 first:pt-0 last:pb-0">
                <strong>{s.users?.full_name}</strong> — {t("attendance:admin.openSessionSince", {
                  time: toArabicDigits(formatPKTTime(s.clock_in)),
                  date: formatDate(new Date(s.clock_in), "MMM d"),
                })}
              </p>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-2.5 items-center flex-wrap shrink-0">
        <SearchInput
          placeholder={t("attendance:admin.searchPlaceholder")}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        <input
          type="date"
          dir="ltr"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="w-[160px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm focus:outline-none"
        />

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[140px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
            <SelectValue placeholder={t("attendance:admin.statusPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("attendance:admin.allStatus")}</SelectItem>
            <SelectItem value="present">{t("attendance:admin.present")}</SelectItem>
            <SelectItem value="absent">{t("attendance:admin.absent")}</SelectItem>
            <SelectItem value="late">{t("attendance:admin.late")}</SelectItem>
          </SelectContent>
        </Select>

        <Select value={workModeFilter} onValueChange={setWorkModeFilter}>
          <SelectTrigger className="w-[140px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
            <SelectValue placeholder={t("attendance:admin.workModePlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("attendance:admin.allModes")}</SelectItem>
            <SelectItem value="remote">{t("attendance:admin.remote")}</SelectItem>
            <SelectItem value="onsite">{t("attendance:admin.onsite")}</SelectItem>
          </SelectContent>
        </Select>

        {lateCount > 0 && (
          <span className="inline-block bg-[#FDF3E3] text-[#A9720B] text-[12.5px] font-bold px-3.5 py-1.5 rounded-full whitespace-nowrap">
            {t("attendance:admin.lateTodayBadge", { count: formatNumber(lateCount) as any })}
          </span>
        )}
      </div>

      <div className="flex-1 min-h-0 bg-white border border-black/[0.08] rounded-[14px] overflow-hidden shadow-sm flex flex-col">
        {isLoading ? (
          <EmptyState variant="inline" isLoading message={t("common:loading")} />
        ) : filtered.length === 0 ? (
          <EmptyState variant="inline" message={t("attendance:admin.noRecords")} />
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <TableHeader gridCols="1.6fr 0.8fr 0.8fr 0.9fr 0.8fr 0.8fr 0.6fr" className="sticky top-0 z-10 bg-white px-5 py-3 border-b border-black/[0.06] text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em]">
              <span>{t("attendance:admin.columns.employee")}</span>
              <span>{t("attendance:admin.columns.clockIn")}</span>
              <span>{t("attendance:admin.columns.clockOut")}</span>
              <span>{t("attendance:admin.columns.hours")}</span>
              <span>{t("attendance:admin.columns.workMode")}</span>
              <span>{t("attendance:admin.columns.status")}</span>
              <span className="text-end">{t("attendance:admin.columns.actions")}</span>
            </TableHeader>
            {filtered.map((r: any) => {
            const isOversight = r.users?.is_oversight === true;
            return (
              <DataRow
                key={r.id}
                className={`px-5 py-3.5 border-b border-black/[0.05] transition-colors ${isOversight ? "bg-[#fef3c7] hover:bg-[#fef3c7]" : "hover:bg-[#F6F5F3]/50"}`}
                gridCols="1.6fr 0.8fr 0.8fr 0.9fr 0.8fr 0.8fr 0.6fr"
              >
                <div className="min-w-0">
                  <RowPrimary className="font-bold text-[13.5px] text-[#17171A] truncate">{r.users?.full_name || t("attendance:admin.unknown")}</RowPrimary>
                  <RowSecondary className="text-[12px] text-[#8B8B92] truncate">{r.users?.department || ""}</RowSecondary>
                  {r.notes && (
                    <p
                      className="text-[11.5px] text-[#6B6B73] truncate mt-0.5 italic"
                      title={getLocalizedText(r.notes, r.translations, "notes", language)}
                    >
                      {getLocalizedText(r.notes, r.translations, "notes", language)}
                    </p>
                  )}
                </div>
                <RowDataItem label={t("attendance:admin.columns.clockIn")} className="text-[13px] text-[#4B4B52]">{r.clock_in ? toArabicDigits(formatPKTTime(r.clock_in)) : "—"}</RowDataItem>
                <RowDataItem label={t("attendance:admin.columns.clockOut")} className="text-[13px] text-[#4B4B52]">{r.clock_out ? toArabicDigits(formatPKTTime(r.clock_out)) : "—"}</RowDataItem>
                <RowDataItem label={t("attendance:admin.columns.hours")} className="text-[13px] text-[#4B4B52] whitespace-nowrap">{r.clock_in ? formatDurationDisplay(r.clock_in, r.clock_out) : "—"}</RowDataItem>
                <RowBadgeItem label={t("attendance:admin.columns.workMode")}>
                  <span className="inline-block border border-black/10 text-[#4B4B52] text-[11.5px] font-semibold px-2.5 py-0.5 rounded-full capitalize">
                    {localizeMode(r.work_mode)}
                  </span>
                </RowBadgeItem>
                <RowBadgeItem label={t("attendance:admin.columns.status")}>
                  {!r.clock_in ? (
                    <Badge className="bg-[#F6F5F3] text-[#8B8B92] font-semibold text-[11.5px] px-2.5 py-0.5 rounded-full border-0 shadow-none">{t("attendance:admin.badges.absent")}</Badge>
                  ) : !r.clock_out ? (
                    <Badge className="bg-[#DFF6E4] text-[#1B8A46] font-bold text-[11.5px] px-2.5 py-0.5 rounded-full border-0 shadow-none">{t("attendance:admin.badges.active")}</Badge>
                  ) : r.is_late ? (
                    <Badge className="bg-[#FDF3E3] text-[#A9720B] font-bold text-[11.5px] px-2.5 py-0.5 rounded-full border-0 shadow-none">
                      {t("attendance:admin.badges.lateMinutes", { mins: formatNumber(r.minutes_late ?? 0) })}
                    </Badge>
                  ) : (
                    <Badge className="bg-[#DFF6E4] text-[#1B8A46] font-bold text-[11.5px] px-2.5 py-0.5 rounded-full border-0 shadow-none">{t("attendance:admin.badges.onTime")}</Badge>
                  )}
                  {waivers[r.id] && (
                    <Badge
                      className="ms-1 bg-[#E8F0FE] text-[#1A56DB] font-bold text-[11px] px-2 py-0.5 rounded-full border-0 shadow-none"
                      title={`${t("attendance:admin.badges.waivedTooltip", {
                        name: waivers[r.id].waiver?.full_name || "—",
                        reason: t(`attendance:waive.reasons.${waivers[r.id].reason}` as any, { defaultValue: waiveReasonLabel(waivers[r.id].reason) }),
                      })}${waivers[r.id].note ? ` — ${waivers[r.id].note}` : ""}`}
                    >
                      {t("attendance:admin.badges.waived")}
                    </Badge>
                  )}
                </RowBadgeItem>
                <RowActions className="justify-self-end flex items-center justify-end gap-1.5">
                  {canWaive(r) && (
                    <button
                      type="button"
                      onClick={() =>
                        setWaiveTarget({
                          attendanceId: r.id,
                          employeeName: r.users?.full_name || t("attendance:admin.employeeFallback"),
                          date: r.date,
                          minutesLate: r.minutes_late ?? 0,
                          mode: waivers[r.id] ? "unwaive" : "waive",
                        })
                      }
                      className="h-7 px-2.5 rounded-[8px] bg-[#F6F5F3] hover:bg-[#ECEAE6] text-[#4B4B52] text-[11.5px] font-semibold transition-colors"
                      title={waivers[r.id] ? t("attendance:admin.actions.unwaiveTitle") : t("attendance:admin.actions.waiveTitle")}
                    >
                      {waivers[r.id] ? t("attendance:admin.actions.unwaive") : t("attendance:admin.actions.waive")}
                    </button>
                  )}
                  {isPrivileged && (
                    <button
                      type="button"
                      onClick={() => openEdit(r)}
                      className="w-7 h-7 rounded-[8px] bg-[#FDECE3] hover:bg-[#FCD8C5] text-[#EB5A1E] flex items-center justify-center transition-colors"
                      title={t("attendance:admin.actions.editTitle")}
                    >
                      <Pencil className="h-3.5 w-3.5 text-[#EB5A1E]" />
                    </button>
                  )}
                </RowActions>
              </DataRow>
            );
          })}
          </div>
        )}
      </div>
      </>)}

      <Dialog open={!!editRecord} onOpenChange={(o) => !o && setEditRecord(null)}>
        <DialogContent className="z1-drawer">
          <DialogHeader><DialogTitle>{adminUi ? tx("Attendance correction") : t("attendance:admin.editDialog.title")}</DialogTitle></DialogHeader>
          <div className="z1-grid space-y-3">
            {adminUi && (
              <>
                <div className="space-y-1">
                  <Label>{tx("Employee")}</Label>
                  <Select value={editRecord?.id} onValueChange={(v) => openEdit(records.find((r: any) => r.id === v))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {records.filter((r: any) => r.clock_in).map((r: any) => (
                        <SelectItem key={r.id} value={r.id}>{r.users?.full_name} · {toArabicDigits(to12Hour(pktHM(r.clock_in)))}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{tx("Date")}</Label>
                  <Input type="date" value={editRecord?.date || ""} disabled />
                </div>
              </>
            )}
            <div className="space-y-1">
              <Label>{t("attendance:admin.editDialog.clockIn")}</Label>
              <Input type="time" value={editClockIn} onChange={(e) => setEditClockIn(e.target.value)} />
              {editClockIn && <p className="text-xs text-muted-foreground">{toArabicDigits(to12Hour(editClockIn))}</p>}
            </div>
            <div className="space-y-1">
              <Label>{t("attendance:admin.editDialog.clockOut")}</Label>
              <Input type="time" value={editClockOut} onChange={(e) => setEditClockOut(e.target.value)} />
              {editClockOut && <p className="text-xs text-muted-foreground">{toArabicDigits(to12Hour(editClockOut))}</p>}
            </div>
            <div className="space-y-1">
              <Label>{t("attendance:admin.editDialog.workMode")}</Label>
              <Select value={editWorkMode} onValueChange={setEditWorkMode}>
                <SelectTrigger>
                  <SelectValue placeholder={t("attendance:admin.editDialog.workModePlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="onsite">{t("attendance:admin.onsite")}</SelectItem>
                  <SelectItem value="remote">{t("attendance:admin.remote")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="z1-full space-y-1">
              <Label>{t("attendance:admin.editDialog.notes")}</Label>
              <LocalizedTextarea
                value={editNotes}
                onChange={setEditNotes}
                translatedValue={editNotesTranslated}
                onTranslatedChange={setEditNotesTranslated}
                placeholder={t("attendance:admin.editDialog.notesPlaceholder")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditRecord(null)}>{t("attendance:admin.editDialog.cancel")}</Button>
            <Button onClick={handleSaveEdit} disabled={saving}>{saving ? t("attendance:admin.editDialog.saving") : adminUi ? tx("Save correction") : t("attendance:admin.editDialog.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LateWaiveDialog
        target={waiveTarget}
        onClose={() => setWaiveTarget(null)}
        onDone={() => {
          queryClient.invalidateQueries({ queryKey: ["admin-late-waivers"] });
          queryClient.invalidateQueries({ queryKey: ["late-deduction-report"] });
          queryClient.invalidateQueries({ queryKey: ["late-deduction-summary"] });
          queryClient.invalidateQueries({ queryKey: ["admin-employee-usage"] });
        }}
      />
    </div>
  );
}
