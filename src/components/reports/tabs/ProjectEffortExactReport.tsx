import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { analyticsApi } from "@/lib/api/analytics";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import { exportToCSV, exportToPDF, exportToXLSX } from "@/lib/exportEngine";
import { formatCompactDuration } from "@/components/employee/attendance/attendanceFormatting";

export function ProjectEffortExactReport() {
  const { filters, resolvedRange } = useAnalyticsFilters();
  const { startDate, endDate } = resolvedRange;
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const { data, isLoading, error } = useQuery({
    queryKey: ["report-project-effort", startDate, endDate, filters.projectId],
    queryFn: () =>
      analyticsApi.getProjectEffortReport({
        from: startDate,
        to: endDate,
        projectId: filters.projectId || undefined,
      }),
    enabled: Boolean(startDate && endDate),
  });

  const report = data?.report;
  const totals = report?.totals;
  const rows = (report?.rows ?? []).filter((r) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      r.project_name.toLowerCase().includes(q) ||
      r.client_name.toLowerCase().includes(q) ||
      r.contributors.some((c) => c.full_name.toLowerCase().includes(q))
    );
  });

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCSV = () => {
    if (!rows.length) return toast.info("No project rows to export.");
    const out = rows.map((r) => ({
      From: startDate,
      To: endDate,
      Project: r.project_name,
      Client: r.client_name,
      Contributors: r.contributor_count,
      "Confirmed Effort": formatCompactDuration(r.confirmed_seconds),
      "Confirmed (sec)": r.confirmed_seconds,
      "Reconciled (sec)": r.reconciled_seconds,
      "Drafts (sec)": r.draft_seconds,
      "Pending Unverified (sec)": r.pending_unverified_seconds,
      "Missed Unverified (sec)": r.missed_unverified_seconds,
      Units: "exact_seconds",
    }));
    exportToCSV(out, `project_effort_${startDate}_to_${endDate}.csv`);
    toast.success("Exported CSV.");
  };

  const handleXLSX = () => {
    if (!rows.length) return toast.info("No project rows to export.");
    const summaryCols = ["Project", "Client", "Contributors", "Confirmed (sec)", "Reconciled (sec)", "Drafts (sec)", "Pending (sec)", "Missed (sec)"];
    const contribCols = ["Project", "Contributor", "Department", "Confirmed (sec)", "Reconciled (sec)", "Drafts (sec)", "Pending (sec)", "Missed (sec)"];
    const contribRows = rows.flatMap((r) =>
      r.contributors.map((c) => [
        r.project_name,
        c.full_name,
        c.department || "",
        c.confirmed_seconds,
        c.reconciled_seconds,
        c.draft_seconds,
        c.pending_unverified_seconds,
        c.missed_unverified_seconds,
      ])
    );
    exportToXLSX(
      [
        {
          sheetName: "Project Summary",
          columns: summaryCols,
          rows: rows.map((r) => [
            r.project_name,
            r.client_name,
            r.contributor_count,
            r.confirmed_seconds,
            r.reconciled_seconds,
            r.draft_seconds,
            r.pending_unverified_seconds,
            r.missed_unverified_seconds,
          ]),
        },
        { sheetName: "Individual Contributors", columns: contribCols, rows: contribRows },
      ],
      `project_effort_${startDate}_to_${endDate}.xls`
    );
    toast.success("Exported 2-sheet Excel workbook.");
  };

  const handlePDF = () => {
    if (!rows.length) return toast.info("No project rows to export.");
    exportToPDF({
      title: "Project Effort Report (Exact Seconds)",
      subtitle: `${startDate} to ${endDate} · Confirmed vs. unverified effort separated`,
      orientation: "landscape",
      columns: ["Project", "Client", "Contributors", "Confirmed", "Reconciled", "Drafts", "Pending / Missed"],
      rows: rows.map((r) => [
        r.project_name,
        r.client_name,
        r.contributor_count,
        formatCompactDuration(r.confirmed_seconds),
        formatCompactDuration(r.reconciled_seconds),
        formatCompactDuration(r.draft_seconds),
        formatCompactDuration(r.pending_unverified_seconds + r.missed_unverified_seconds),
      ]),
      filename: `project_effort_${startDate}_to_${endDate}.pdf`,
    });
    toast.success("Exported PDF.");
  };

  return (
    <div className="space-y-4">
      {totals && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#737579]">Projects</div>
            <div className="text-lg font-bold mt-0.5 tabular-nums">{totals.project_count}</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#065f46]">Confirmed Effort</div>
            <div className="text-lg font-bold mt-0.5 text-[#047857] tabular-nums">{formatCompactDuration(totals.confirmed_seconds)}</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#737579]">Reconciled</div>
            <div className="text-lg font-bold mt-0.5 tabular-nums">{formatCompactDuration(totals.reconciled_seconds)}</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#1e40af]">Drafts</div>
            <div className="text-lg font-bold mt-0.5 text-[#1d4ed8] tabular-nums">{formatCompactDuration(totals.draft_seconds)}</div>
          </div>
          <div className="zr-card p-3.5">
            <div className="text-[11px] text-[#92400e]">Pending / Missed</div>
            <div className="text-lg font-bold mt-0.5 text-[#b45309] tabular-nums">
              {formatCompactDuration(totals.pending_unverified_seconds + totals.missed_unverified_seconds)}
            </div>
          </div>
        </div>
      )}

      <div className="zr-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search project, client, or contributor..."
            className="zr-select"
            style={{ minWidth: 240 }}
          />
          <div className="flex items-center gap-2">
            <button type="button" className="zr-btn" onClick={handleCSV}>
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
            <button type="button" className="zr-btn" onClick={handleXLSX}>
              <FileSpreadsheet className="h-3.5 w-3.5" /> Excel (2 sheets)
            </button>
            <button type="button" className="zr-btn" onClick={handlePDF}>
              <FileText className="h-3.5 w-3.5" /> PDF
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#737579]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading project effort breakdown…
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            Failed to load Project Effort report.
          </div>
        ) : rows.length === 0 ? (
          <p className="text-xs text-[#737579] py-8 text-center">
            No project work recorded for {startDate} to {endDate}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#e9e8e5] text-left text-[11px] text-[#737579]">
                  <th className="py-2 pr-3 font-semibold">Project</th>
                  <th className="py-2 pr-3 font-semibold">Contributors</th>
                  <th className="py-2 pr-3 font-semibold">Confirmed</th>
                  <th className="py-2 pr-3 font-semibold">Reconciled</th>
                  <th className="py-2 pr-3 font-semibold">Drafts</th>
                  <th className="py-2 font-semibold">Pending / Missed (Unverified)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efeeec]">
                {rows.map((r) => {
                  const isOpen = expanded.has(r.project_id);
                  return (
                    <Fragment key={r.project_id}>
                      <tr
                        className="hover:bg-[#fbfaf8] cursor-pointer"
                        onClick={() => toggle(r.project_id)}
                      >
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-1.5">
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-[#737579]" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-[#737579]" />
                            )}
                            <div>
                              <div className="font-semibold text-[#222225]">{r.project_name}</div>
                              <div className="text-[10.5px] text-[#737579]">{r.client_name}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">{r.contributor_count}</td>
                        <td className="py-2.5 pr-3 font-semibold text-emerald-700 tabular-nums">
                          {formatCompactDuration(r.confirmed_seconds)}
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">
                          {formatCompactDuration(r.reconciled_seconds)}
                        </td>
                        <td className="py-2.5 pr-3 text-blue-700 tabular-nums">
                          {formatCompactDuration(r.draft_seconds)}
                        </td>
                        <td className="py-2.5 text-amber-700 tabular-nums">
                          {formatCompactDuration(r.pending_unverified_seconds + r.missed_unverified_seconds)}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={6} className="bg-[#fbfaf8] px-6 py-2.5">
                            <div className="text-[11px] font-semibold text-[#5c5f66] mb-1.5">
                              Individual Contributors ({r.contributors.length})
                            </div>
                            <div className="divide-y divide-[#efeeec] rounded-lg border border-[#e9e8e5] bg-white overflow-hidden">
                              {r.contributors.map((c) => {
                                const share =
                                  r.confirmed_seconds > 0
                                    ? Math.round((c.confirmed_seconds / r.confirmed_seconds) * 100)
                                    : 0;
                                return (
                                  <div
                                    key={c.user_id}
                                    className="px-3 py-2 flex items-center justify-between gap-2 text-[11.5px]"
                                  >
                                    <div>
                                      <span className="font-semibold text-[#222225]">{c.full_name}</span>
                                      {c.department && (
                                        <span className="text-[#737579]"> · {c.department}</span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-3 tabular-nums">
                                      <span className="text-emerald-700 font-semibold">
                                        {formatCompactDuration(c.confirmed_seconds)} ({share}%)
                                      </span>
                                      {c.draft_seconds > 0 && (
                                        <span className="text-blue-700">
                                          Draft {formatCompactDuration(c.draft_seconds)}
                                        </span>
                                      )}
                                      {c.pending_unverified_seconds + c.missed_unverified_seconds > 0 && (
                                        <span className="text-amber-700">
                                          Unverified{" "}
                                          {formatCompactDuration(
                                            c.pending_unverified_seconds + c.missed_unverified_seconds
                                          )}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
