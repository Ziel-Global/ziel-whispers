import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { attendanceApi } from "@/lib/api/attendance";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/ui/page-header";
import { SearchInput } from "@/components/ui/search-input";
import { EmptyState } from "@/components/ui/empty-state";
import { DataRow, RowPrimary, RowSecondary, RowDataGrid, RowDataItem, RowBadgeItem, RowActions, TableHeader } from "@/components/ui/data-row";
import { Download, Pencil, AlertTriangle } from "lucide-react";
import { getPKTDateString, useWorkSettings } from "@/hooks/useWorkSettings";
import { sortPresentFirst } from "@/lib/attendance";
import { LateWaiveDialog, LateWaiveTarget } from "@/components/LateWaiveDialog";
import { waiveReasonLabel, fetchLateDeductionPeriods, isDateInLateDeductionPeriods } from "@/lib/lateDeductions";
import { AttendanceView } from "@/components/admin/PeopleViews";
import { AttendanceSessionDetailDrawer } from "@/components/admin/AttendanceSessionDetailDrawer";
import { AttendanceCorrectionDrawer } from "@/components/admin/AttendanceCorrectionDrawer";
import { formatTimeInZone12h } from "@/components/employee/attendance/attendanceFormatting";
import { useAdminUi } from "@/components/admin/kit";

export default function AttendanceAdminPage() {
  const { user, profile } = useAuth();
  const { language } = useLanguage();
  const { t } = useTranslation(["attendance", "common"]);
  const { timezone: policyTz } = useWorkSettings();
  const isAdmin = profile?.role === "admin";
  const adminUi = useAdminUi();
  const isPrivileged = profile?.role === "admin" || profile?.role === "hr_manager";
  const localizeMode = (mode?: string | null) => {
    if (mode === "onsite" || mode === "office") return t("attendance:admin.onsite");
    if (mode === "remote" || mode === "wfh") return t("attendance:admin.remote");
    return mode || "—";
  };
  const queryClient = useQueryClient();
  const initialDate = getPKTDateString();
  const [fromDate, setFromDate] = useState(initialDate);
  const [toDate, setToDate] = useState(initialDate);
  const selectedDate = fromDate;
  const [statusFilter, setStatusFilter] = useState("present");
  const [workModeFilter, setWorkModeFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [inspectSessionId, setInspectSessionId] = useState<string | null>(null);
  const [editRecord, setEditRecord] = useState<any>(null);
  const [waiveTarget, setWaiveTarget] = useState<LateWaiveTarget | null>(null);

  const { data: dayBundle, isLoading } = useQuery({
    queryKey: ["admin-attendance", fromDate, toDate],
    queryFn: async () =>
      fromDate === toDate
        ? attendanceApi.getAdminDay(fromDate)
        : attendanceApi.getAdminRange(fromDate, toDate),
  });

  const records = dayBundle?.records ?? [];
  const openSessions = dayBundle?.openSessions ?? [];
  const activeUsers = dayBundle?.activeUsers ?? [];
  const waivers: Record<string, any> = dayBundle?.waivers ?? {};
  const fullDayLeaveUserIds = dayBundle?.fullDayLeaveUserIds ?? [];
  const extensions = dayBundle?.extensions ?? [];
  const breaks = dayBundle?.breaks ?? [];
  const obligations = dayBundle?.obligations ?? [];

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

  const openEdit = (rec: any) => {
    setEditRecord(rec);
  };

  const exportCSV = (list: any[] = filtered) => {
    if (!list || list.length === 0) {
      toast.info(
        t("attendance:admin.noRecordsToExport", {
          defaultValue: "No attendance records to export for the selected range.",
        })
      );
      return;
    }
    const header =
      "Date,Session ID,Employee,Department,Time Zone,Work Mode,Clock In,Effective End,Duration,Status,Closure Reason,Late,Minutes Late,Late Waived,Corrected,Correction Reason,Notes\n";
    const rows = list
      .map((r: any) => {
        const tz = r.iana_timezone || "Asia/Karachi";
        const name = r.users?.full_name || "";
        const dept = r.users?.department || "";
        const ci = r.clock_in ? formatTimeInZone12h(r.clock_in, tz) : "";
        const endIso = r.effective_end_at || r.clock_out;
        const co = endIso ? formatTimeInZone12h(endIso, tz) : "";
        const dur = r.clock_in ? formatDuration(r.clock_in, endIso) : "";
        const localizedNotes = (getLocalizedText(r.notes, r.translations, "notes", language) || "").replace(/"/g, '""');
        const corrReason = (r.correction_reason || "").replace(/"/g, '""');
        const isCorrected = Boolean(r.original_clock_in || r.original_clock_out || r.correction_reason);
        return `"${r.date || selectedDate}","${r.id || ""}","${name}","${dept}","${tz}","${r.work_mode || ""}","${ci}","${co}","${dur}","${r.status || ""}","${r.closure_reason || ""}","${r.is_late ? "Yes" : "No"}","${r.minutes_late ?? 0}","${waivers[r.id] ? "Yes" : "No"}","${isCorrected ? "Yes" : "No"}","${corrReason}","${localizedNotes}"`;
      })
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fromDate === toDate ? `attendance_${fromDate}.csv` : `attendance_${fromDate}_to_${toDate}.csv`;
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
          extensions={extensions}
          breaks={breaks}
          obligations={obligations}
          loading={isLoading}
          fromDate={fromDate}
          toDate={toDate}
          setDateRange={(f, to) => {
            setFromDate(f);
            setToDate(to);
          }}
          fullDayLeaveUserIds={fullDayLeaveUserIds}
          onExport={exportCSV}
          onInspect={(id) => setInspectSessionId(id)}
          onEdit={openEdit}
          canManage={isPrivileged}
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
                  time: toArabicDigits(formatTimeInZone12h(s.clock_in, s.iana_timezone || policyTz)),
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
          value={fromDate}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return;
            setFromDate(v);
            if (v > toDate) setToDate(v);
          }}
          className="w-[150px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm focus:outline-none"
        />
        <span className="text-xs text-muted-foreground">to</span>
        <input
          type="date"
          dir="ltr"
          value={toDate}
          min={fromDate}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return;
            setToDate(v);
            if (v < fromDate) setFromDate(v);
          }}
          className="w-[150px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm focus:outline-none"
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
                <RowDataItem label={t("attendance:admin.columns.clockIn")} className="text-[13px] text-[#4B4B52]">{r.clock_in ? toArabicDigits(formatTimeInZone12h(r.clock_in, r.iana_timezone || policyTz)) : "—"}</RowDataItem>
                <RowDataItem label={t("attendance:admin.columns.clockOut")} className="text-[13px] text-[#4B4B52]">{(r.effective_end_at || r.clock_out) ? toArabicDigits(formatTimeInZone12h(r.effective_end_at || r.clock_out, r.iana_timezone || policyTz)) : "—"}</RowDataItem>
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

      <AttendanceSessionDetailDrawer
        attendanceId={inspectSessionId}
        onClose={() => setInspectSessionId(null)}
        canManage={isPrivileged}
        onOpenCorrection={(rec) => setEditRecord(rec)}
      />

      <AttendanceCorrectionDrawer
        record={editRecord}
        onClose={() => setEditRecord(null)}
      />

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
