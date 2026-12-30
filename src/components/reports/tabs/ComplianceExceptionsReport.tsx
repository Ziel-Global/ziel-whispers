import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { analyticsApi } from "@/lib/api/analytics";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import { exportToCSV, exportToPDF, exportToXLSX } from "@/lib/exportEngine";

export function ComplianceExceptionsReport() {
  const { filters, resolvedRange } = useAnalyticsFilters();
  const { startDate, endDate } = resolvedRange;
  const [search, setSearch] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["report-compliance-exceptions", startDate, endDate, filters.department],
    queryFn: () =>
      analyticsApi.getComplianceAndExceptionsReport({
        from: startDate,
        to: endDate,
        department: filters.department || undefined,
      }),
    enabled: Boolean(startDate && endDate),
  });

  const report = data?.report;
  const totals = report?.totals;
  const rows = (report?.rows ?? []).filter((r) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      r.full_name.toLowerCase().includes(q) ||
      (r.department || "").toLowerCase().includes(q)
    );
  });

  const fmtPct = (v: number | null | undefined) => (v == null ? "N/A" : `${v}%`);

  const buildExportRows = () =>
    rows.map((r) => ({
      From: startDate,
      To: endDate,
      Employee: r.full_name,
      Department: r.department || "",
      "Total Sessions": r.total_sessions,
      "Explicit Clock-Outs": r.explicit_clock_outs,
      "Auto-Cutoffs": r.auto_cutoffs,
      "Exception Closures": r.exception_closures,
      "Admin Terminations": r.admin_terminations,
      "Corrected Sessions": r.corrected_sessions,
      Extensions: r.extension_count,
      "Total Obligations": r.total_obligations,
      "Timely Logged": r.timely_logged_count,
      "Missed Logs": r.missed_log_count,
      Reconciled: r.reconciled_count,
      "Open Cases": r.open_cases_count,
      "Escalated Cases": r.escalated_cases_count,
      "Timely Compliance": fmtPct(r.timely_compliance_pct),
    }));

  const handleCSV = () => {
    const out = buildExportRows();
    if (!out.length) return toast.info("No rows to export.");
    exportToCSV(out, `compliance_exceptions_${startDate}_to_${endDate}.csv`);
    toast.success("Exported CSV.");
  };

  const handleXLSX = () => {
    const out = buildExportRows();
    if (!out.length) return toast.info("No rows to export.");
    const cols = Object.keys(out[0]);
    exportToXLSX(
      [{ sheetName: "Compliance & Exceptions", columns: cols, rows: out.map((o) => cols.map((c) => (o as any)[c])) }],
      `compliance_exceptions_${startDate}_to_${endDate}.xls`
    );
    toast.success("Exported Excel spreadsheet.");
  };

  const handlePDF = () => {
    if (!rows.length) return toast.info("No rows to export.");
    exportToPDF({
      title: "Compliance & Exceptions Report",
      subtitle: `${startDate} to ${endDate}`,
      orientation: "landscape",
      columns: ["Employee", "Dept", "Sessions", "Auto-Cutoff", "Corrected", "Obligations", "Missed", "Compliance", "Open Cases"],
      rows: rows.map((r) => [
        r.full_name,
        r.department || "—",
        r.total_sessions,
        r.auto_cutoffs,
        r.corrected_sessions,
        r.total_obligations,
        r.missed_log_count,
        fmtPct(r.timely_compliance_pct),
        r.open_cases_count,
      ]),
      filename: `compliance_exceptions_${startDate}_to_${endDate}.pdf`,
    });
    toast.success("Exported PDF.");
  };

  return (
    <div className="space-y-4">
      {totals && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#737579]">Timely Log Compliance</div>
            <div className="text-lg font-bold mt-0.5 tabular-nums">{fmtPct(totals.timely_compliance_pct)}</div>
            <div className="text-[10.5px] text-[#737579]">
              {totals.total_obligations > 0
                ? `${totals.timely_logged_count} / ${totals.total_obligations} obligations`
                : "No obligations in period"}
            </div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#92400e]">Auto-Cutoffs</div>
            <div className="text-lg font-bold mt-0.5 text-[#b45309] tabular-nums">{totals.auto_cutoffs}</div>
            <div className="text-[10.5px] text-[#737579]">of {totals.total_sessions} sessions</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#991b1b]">Missed Logs</div>
            <div className="text-lg font-bold mt-0.5 text-[#b91c1c] tabular-nums">{totals.missed_log_count}</div>
            <div className="text-[10.5px] text-[#737579]">Reconciled: {totals.reconciled_count}</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#737579]">Admin Terminations</div>
            <div className="text-lg font-bold mt-0.5 tabular-nums">{totals.admin_terminations}</div>
            <div className="text-[10.5px] text-[#737579]">Exception closures: {totals.exception_closures}</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#1e40af]">Corrected Sessions</div>
            <div className="text-lg font-bold mt-0.5 text-[#1d4ed8] tabular-nums">{totals.corrected_sessions}</div>
            <div className="text-[10.5px] text-[#737579]">Extensions: {totals.extension_count}</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#991b1b]">Open Cases</div>
            <div className="text-lg font-bold mt-0.5 text-[#b91c1c] tabular-nums">{totals.open_cases_count}</div>
            <div className="text-[10.5px] text-[#737579]">Escalated: {totals.escalated_cases_count}</div>
          </div>
        </div>
      )}

      <div className="zr-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee or department..."
            className="zr-select"
            style={{ minWidth: 230 }}
          />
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
            <Loader2 className="h-4 w-4 animate-spin" /> Loading compliance &amp; exceptions metrics…
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            Failed to load Compliance &amp; Exceptions report.
          </div>
        ) : rows.length === 0 ? (
          <p className="text-xs text-[#737579] py-8 text-center">
            No sessions or compliance records found for {startDate} to {endDate}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#e9e8e5] text-left text-[11px] text-[#737579]">
                  <th className="py-2 pr-3 font-semibold">Employee</th>
                  <th className="py-2 pr-3 font-semibold">Sessions</th>
                  <th className="py-2 pr-3 font-semibold">Auto-Cutoffs</th>
                  <th className="py-2 pr-3 font-semibold">Corrected</th>
                  <th className="py-2 pr-3 font-semibold">Extensions</th>
                  <th className="py-2 pr-3 font-semibold">Obligations</th>
                  <th className="py-2 pr-3 font-semibold">Missed</th>
                  <th className="py-2 pr-3 font-semibold">Compliance</th>
                  <th className="py-2 font-semibold">Open Cases</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efeeec]">
                {rows.map((r) => (
                  <tr key={r.user_id} className="hover:bg-[#fbfaf8]">
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-[#222225]">{r.full_name}</div>
                      <div className="text-[10.5px] text-[#737579]">{r.department || "—"}</div>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">{r.total_sessions}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{r.auto_cutoffs}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{r.corrected_sessions}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{r.extension_count}</td>
                    <td className="py-2.5 pr-3 tabular-nums">{r.total_obligations}</td>
                    <td className="py-2.5 pr-3 tabular-nums font-semibold text-red-700">{r.missed_log_count}</td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      <span
                        className={`zr-pill ${
                          r.timely_compliance_pct == null
                            ? ""
                            : r.timely_compliance_pct >= 90
                            ? "green"
                            : "red"
                        }`}
                      >
                        {fmtPct(r.timely_compliance_pct)}
                      </span>
                    </td>
                    <td className="py-2.5 tabular-nums">{r.open_cases_count}</td>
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
