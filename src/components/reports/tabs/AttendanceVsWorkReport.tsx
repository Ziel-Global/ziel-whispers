import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { analyticsApi } from "@/lib/api/analytics";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import { exportToCSV, exportToPDF, exportToXLSX } from "@/lib/exportEngine";
import { formatCompactDuration } from "@/components/employee/attendance/attendanceFormatting";

export function AttendanceVsWorkReport() {
  const { filters, resolvedRange } = useAnalyticsFilters();
  const { startDate, endDate } = resolvedRange;
  const [search, setSearch] = useState("");
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["report-attendance-vs-work", startDate, endDate, filters.department, filters.userId],
    queryFn: () =>
      analyticsApi.getAttendanceVsWorkReport({
        from: startDate,
        to: endDate,
        department: filters.department || undefined,
        userId: filters.userId || undefined,
      }),
    enabled: Boolean(startDate && endDate),
  });

  const report = data?.report;
  const allRows = report?.rows ?? [];
  const totals = report?.totals;

  const rows = allRows.filter((r) => {
    if (onlyAnomalies && !r.unallocated_integrity_flag) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        r.full_name.toLowerCase().includes(q) ||
        (r.department || "").toLowerCase().includes(q) ||
        r.local_date.includes(q)
      );
    }
    return true;
  });

  const buildExportRows = () =>
    rows.map((r) => ({
      Date: r.local_date,
      Employee: r.full_name,
      Department: r.department || "",
      "Time Zone": r.iana_timezone,
      Sessions: r.session_count,
      Extensions: r.extension_count,
      "Gross Attendance": formatCompactDuration(r.gross_attendance_seconds),
      "Gross (sec)": r.gross_attendance_seconds,
      Breaks: formatCompactDuration(r.break_seconds),
      "Net Attendance": formatCompactDuration(r.net_attendance_seconds),
      "Net (sec)": r.net_attendance_seconds,
      "Confirmed Work": formatCompactDuration(r.confirmed_work_seconds),
      "Confirmed (sec)": r.confirmed_work_seconds,
      "Reconciled (sec)": r.reconciled_seconds,
      "Drafts (sec)": r.draft_seconds,
      "Pending Unverified (sec)": r.pending_unverified_seconds,
      "Missed Unverified (sec)": r.missed_unverified_seconds,
      "Unallocated Net (sec)": r.unallocated_net_seconds,
      "Integrity Flag": r.unallocated_integrity_flag ? "NEGATIVE_UNALLOCATED" : "OK",
      Units: "exact_seconds",
    }));

  const handleCSV = () => {
    const out = buildExportRows();
    if (!out.length) return toast.info("No rows to export.");
    exportToCSV(out, `attendance_vs_work_${startDate}_to_${endDate}.csv`);
    toast.success("Exported CSV.");
  };

  const handleXLSX = () => {
    const out = buildExportRows();
    if (!out.length) return toast.info("No rows to export.");
    const cols = Object.keys(out[0]);
    exportToXLSX(
      [{ sheetName: "Attendance vs Work", columns: cols, rows: out.map((o) => cols.map((c) => (o as any)[c])) }],
      `attendance_vs_work_${startDate}_to_${endDate}.xls`
    );
    toast.success("Exported Excel spreadsheet.");
  };

  const handlePDF = () => {
    if (!rows.length) return toast.info("No rows to export.");
    exportToPDF({
      title: "Attendance vs. Work Report (Exact Seconds)",
      subtitle: `${startDate} to ${endDate} · Units: exact integer seconds`,
      orientation: "landscape",
      columns: ["Date", "Employee", "TZ", "Net Att.", "Confirmed", "Drafts", "Pending/Missed", "Unallocated", "Flag"],
      rows: rows.map((r) => [
        r.local_date,
        r.full_name,
        r.iana_timezone,
        formatCompactDuration(r.net_attendance_seconds),
        formatCompactDuration(r.confirmed_work_seconds),
        formatCompactDuration(r.draft_seconds),
        formatCompactDuration(r.pending_unverified_seconds + r.missed_unverified_seconds),
        r.unallocated_net_seconds < 0
          ? `-${formatCompactDuration(Math.abs(r.unallocated_net_seconds))}`
          : formatCompactDuration(r.unallocated_net_seconds),
        r.unallocated_integrity_flag ? "Anomaly" : "OK",
      ]),
      filename: `attendance_vs_work_${startDate}_to_${endDate}.pdf`,
    });
    toast.success("Exported PDF.");
  };

  return (
    <div className="space-y-4">
      {totals && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#737579]">Net Attendance</div>
            <div className="text-lg font-bold mt-0.5 tabular-nums">{formatCompactDuration(totals.net_attendance_seconds)}</div>
            <div className="text-[10.5px] text-[#737579]">Breaks: {formatCompactDuration(totals.break_seconds)}</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#065f46]">Confirmed Work</div>
            <div className="text-lg font-bold mt-0.5 text-[#047857] tabular-nums">{formatCompactDuration(totals.confirmed_work_seconds)}</div>
            <div className="text-[10.5px] text-[#737579]">Reconciled: {formatCompactDuration(totals.reconciled_seconds)}</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#1e40af]">Saved Drafts</div>
            <div className="text-lg font-bold mt-0.5 text-[#1d4ed8] tabular-nums">{formatCompactDuration(totals.draft_seconds)}</div>
            <div className="text-[10.5px] text-[#737579]">Unsubmitted</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#92400e]">Pending / Missed</div>
            <div className="text-lg font-bold mt-0.5 text-[#b45309] tabular-nums">
              {formatCompactDuration(totals.pending_unverified_seconds + totals.missed_unverified_seconds)}
            </div>
            <div className="text-[10.5px] text-[#737579]">Unverified capture</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#737579]">Unallocated Net</div>
            <div className="text-lg font-bold mt-0.5 tabular-nums">
              {totals.unallocated_net_seconds < 0
                ? `-${formatCompactDuration(Math.abs(totals.unallocated_net_seconds))}`
                : formatCompactDuration(totals.unallocated_net_seconds)}
            </div>
            <div className="text-[10.5px] text-[#737579]">{totals.row_count} employee-days</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#991b1b]">Integrity Flags</div>
            <div className="text-lg font-bold mt-0.5 text-[#b91c1c] tabular-nums">{totals.integrity_anomaly_rows}</div>
            <div className="text-[10.5px] text-[#737579]">Negative unallocated</div>
          </div>
        </div>
      )}

      <div className="zr-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee, department, or date..."
              className="zr-select"
              style={{ minWidth: 230 }}
            />
            <label className="inline-flex items-center gap-1.5 text-xs text-[#5c5f66] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyAnomalies}
                onChange={(e) => setOnlyAnomalies(e.target.checked)}
              />
              <span>Only integrity anomalies</span>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="zr-btn" onClick={handleCSV}>
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
            <button type="button" className="zr-btn" onClick={handleXLSX}>
              <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
            </button>
            <button type="button" className="zr-btn" onClick={handlePDF}>
              <FileText className="h-3.5 w-3.5" /> PDF
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#737579]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading exact-second attendance vs. work data…
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            Failed to load Attendance vs. Work report.
          </div>
        ) : rows.length === 0 ? (
          <p className="text-xs text-[#737579] py-8 text-center">
            No attendance or work records found for {startDate} to {endDate}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#e9e8e5] text-left text-[11px] text-[#737579]">
                  <th className="py-2 pr-3 font-semibold">Date</th>
                  <th className="py-2 pr-3 font-semibold">Employee</th>
                  <th className="py-2 pr-3 font-semibold">Sessions</th>
                  <th className="py-2 pr-3 font-semibold">Gross / Breaks</th>
                  <th className="py-2 pr-3 font-semibold">Net Att.</th>
                  <th className="py-2 pr-3 font-semibold">Confirmed</th>
                  <th className="py-2 pr-3 font-semibold">Drafts</th>
                  <th className="py-2 pr-3 font-semibold">Pending / Missed</th>
                  <th className="py-2 font-semibold">Unallocated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efeeec]">
                {rows.map((r) => (
                  <tr key={`${r.user_id}-${r.local_date}`} className="hover:bg-[#fbfaf8]">
                    <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap">{r.local_date}</td>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-[#222225]">{r.full_name}</div>
                      <div className="text-[10.5px] text-[#737579]">
                        {[r.department, r.iana_timezone].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {r.session_count}
                      {r.extension_count > 0 && (
                        <span className="text-[10.5px] text-blue-700 ml-1">(+{r.extension_count} ext)</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap">
                      {formatCompactDuration(r.gross_attendance_seconds)} / {formatCompactDuration(r.break_seconds)}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold tabular-nums whitespace-nowrap">
                      {formatCompactDuration(r.net_attendance_seconds)}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatCompactDuration(r.confirmed_work_seconds)}
                    </td>
                    <td className="py-2.5 pr-3 text-blue-700 tabular-nums whitespace-nowrap">
                      {formatCompactDuration(r.draft_seconds)}
                    </td>
                    <td className="py-2.5 pr-3 text-amber-700 tabular-nums whitespace-nowrap">
                      {formatCompactDuration(r.pending_unverified_seconds + r.missed_unverified_seconds)}
                    </td>
                    <td className="py-2.5 tabular-nums whitespace-nowrap">
                      {r.unallocated_integrity_flag ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 text-red-700 border border-red-200 px-2 py-0.5 font-semibold text-[11px]">
                          <AlertTriangle className="h-3 w-3" />
                          -{formatCompactDuration(Math.abs(r.unallocated_net_seconds))}
                        </span>
                      ) : (
                        formatCompactDuration(r.unallocated_net_seconds)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
