import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { format, startOfMonth } from "date-fns";
import {
  ArrowLeft,
  Calendar,
  Clock,
  Download,
  Info,
  TrendingUp,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { BLUEPRINT_REPORTS_REGISTRY } from "@/lib/reports/reportDefinitions";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { useFilterDepartments } from "@/hooks/useDepartments";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import { countWorkingDaysInRange } from "@/lib/workingDays";
import { exportToCSV, exportToPDF, exportToXLSX } from "@/lib/exportEngine";
import { formatHours } from "@/lib/formatters";

export interface GeneratedReportHistoryItem {
  id: string;
  name: string;
  date: string;
  range: string;
  department: string;
  format: string;
}

export const REPORT_HISTORY_STORAGE_KEY = "ziel_report_history_v1";

export function loadReportHistory(): GeneratedReportHistoryItem[] {
  try {
    const raw = localStorage.getItem(REPORT_HISTORY_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function appendReportHistory(item: GeneratedReportHistoryItem) {
  try {
    const prev = loadReportHistory();
    const next = [item, ...prev].slice(0, 30);
    localStorage.setItem(REPORT_HISTORY_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent("ziel-report-history-updated"));
  } catch {
    // ignore storage errors
  }
}

type ExportFormat = "CSV" | "Excel (XLSX)" | "PDF" | "Preview";

interface ReportGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialReportId?: string;
}

export function ReportGeneratorModal({
  isOpen,
  onClose,
  initialReportId = "REPORT_01_EXEC_WEEKLY",
}: ReportGeneratorModalProps) {
  const { t } = useTranslation(["reports", "common"]);
  const features = useTenantFeatures();
  const { filterDepartments } = useFilterDepartments();
  const todayPKT = getPKTDateString();
  const defaultStart = format(startOfMonth(new Date(todayPKT)), "yyyy-MM-dd");

  const availableReports = features.attendanceReportsOnly
    ? BLUEPRINT_REPORTS_REGISTRY.filter((r) => r.id === "REPORT_08_ATTENDANCE")
    : BLUEPRINT_REPORTS_REGISTRY;

  const [step, setStep] = useState<"configure" | "preview">("configure");
  const [selectedReportId, setSelectedReportId] = useState<string>(
    features.attendanceReportsOnly ? "REPORT_08_ATTENDANCE" : initialReportId
  );
  const [startDate, setStartDate] = useState<string>(defaultStart);
  const [endDate, setEndDate] = useState<string>(todayPKT);
  const [department, setDepartment] = useState<string>("All departments");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("CSV");

  useEffect(() => {
    if (isOpen) {
      setStep("configure");
      if (features.attendanceReportsOnly) {
        setSelectedReportId("REPORT_08_ATTENDANCE");
      } else if (initialReportId) {
        setSelectedReportId(initialReportId);
      }
    }
  }, [isOpen, initialReportId, features.attendanceReportsOnly]);

  const report =
    availableReports.find((r) => r.id === selectedReportId) ||
    availableReports[0];

  const reportTitle = t(`reports:blueprints.${report.id}.title`, {
    defaultValue: report.title,
  });

  // Live preview dataset fetched only when Preview step is open
  const { data: previewRows = [], isLoading: loadingPreview } = useQuery({
    queryKey: ["zr-report-preview", startDate, endDate, department],
    enabled: isOpen && step === "preview",
    queryFn: async () => {
      const [{ data: usersData, error: uErr }, { data: logsData, error: lErr }] =
        await Promise.all([
          supabase
            .from("users")
            .select(
              "id, full_name, department, role, designation, join_date, created_at, working_days, working_days_of_week"
            )
            .eq("status", "active")
            .in("role", [...WORKFORCE_ROLES])
            .order("full_name"),
          supabase
            .from("daily_logs")
            .select("user_id, hours")
            .gte("log_date", startDate)
            .lte("log_date", endDate)
            .in("status", ["submitted", "approved"]),
        ]);

      if (uErr) throw uErr;
      if (lErr) throw lErr;

      const hoursByUser = new Map<string, number>();
      for (const l of (logsData || []) as any[]) {
        if (!l.user_id) continue;
        hoursByUser.set(
          l.user_id,
          (hoursByUser.get(l.user_id) || 0) + Number(l.hours || 0)
        );
      }

      const activeUsers = (usersData || []).filter((u: any) => {
        if (!isWorkforceMember(u)) return false;
        const uDept = u.department || "General";
        if (department !== "All departments" && uDept !== department) {
          return false;
        }
        return true;
      });

      return activeUsers
        .map((u: any) => {
          const logged = Math.round((hoursByUser.get(u.id) || 0) * 100) / 100;
          const workDays = countWorkingDaysInRange(
            startDate,
            endDate,
            u.working_days_of_week,
            {
              fallbackCount: u.working_days ?? 5,
              joinDate: u.join_date || u.created_at,
            }
          );
          const capacity = Math.max(8, workDays * 8);
          const util = Math.min(100, Math.round((logged / capacity) * 100));
          return {
            id: u.id,
            name: u.full_name || "Unknown",
            department: u.department || "General",
            logged,
            capacity,
            util,
          };
        })
        .sort((a, b) => b.logged - a.logged || a.name.localeCompare(b.name));
    },
  });

  const summary = useMemo(() => {
    const count = previewRows.length;
    const totalLogged =
      Math.round(previewRows.reduce((s, r) => s + r.logged, 0) * 100) / 100;
    const avgUtil = count
      ? Math.round(previewRows.reduce((s, r) => s + r.util, 0) / count)
      : 0;
    return { count, totalLogged, avgUtil };
  }, [previewRows]);

  const handleConfigureSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (startDate > endDate) {
      toast.error("Start date cannot be after end date.");
      return;
    }
    setStep("preview");
  };

  const handleExport = () => {
    if (!previewRows.length) {
      toast.info("No records available to export for this filter.");
      return;
    }

    const safeSlug = reportTitle
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_|_$/g, "");
    const effectiveFormat = exportFormat === "Preview" ? "CSV" : exportFormat;

    if (effectiveFormat === "PDF") {
      exportToPDF({
        title: reportTitle,
        subtitle: `${startDate} to ${endDate} · ${department}`,
        columns: ["Employee", "Department", "Logged hours", "Capacity", "Utilisation"],
        rows: previewRows.map((r) => [
          r.name,
          r.department,
          formatHours(r.logged),
          formatHours(r.capacity, 0),
          `${r.util}%`,
        ]),
        filename: `${safeSlug}_${startDate}_to_${endDate}.pdf`,
      });
    } else if (effectiveFormat === "Excel (XLSX)") {
      exportToXLSX(
        [
          {
            sheetName: report.code,
            columns: [
              "Employee",
              "Department",
              "Logged hours",
              "Capacity",
              "Utilisation",
            ],
            rows: previewRows.map((r) => [
              r.name,
              r.department,
              formatHours(r.logged),
              formatHours(r.capacity, 0),
              `${r.util}%`,
            ]),
          },
        ],
        `${safeSlug}_${startDate}_to_${endDate}.xls`
      );
    } else {
      exportToCSV(
        previewRows.map((r) => ({
          Employee: r.name,
          Department: r.department,
          "Logged hours": formatHours(r.logged),
          Capacity: formatHours(r.capacity, 0),
          Utilisation: `${r.util}%`,
        })),
        `${safeSlug}_${startDate}_to_${endDate}.csv`
      );
    }

    appendReportHistory({
      id: `${Date.now()}`,
      name: reportTitle,
      date: todayPKT,
      range: `${startDate} to ${endDate}`,
      department,
      format: effectiveFormat,
    });

    toast.success(`Exported ${reportTitle} (${effectiveFormat})`);
  };

  const exportButtonLabel =
    exportFormat === "PDF"
      ? "Export PDF"
      : exportFormat === "Excel (XLSX)"
        ? "Export Excel"
        : "Export CSV";

  return (
    <>
      {/* Step 1: Side Drawer — Exact HTML reportForm() */}
      <Sheet
        open={isOpen && step === "configure"}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <SheetContent
          side="right"
          overlayClassName="zr-dialog-overlay"
          className="zr-page w-full sm:max-w-[500px] p-0 flex flex-col bg-white border-l border-[#ebe7e4]"
        >
          <SheetHeader className="px-6 py-4 border-b border-[#f0ece9] text-left">
            <SheetTitle className="text-[16px] font-semibold text-[#222225]">
              Configure report
            </SheetTitle>
            <SheetDescription className="text-[12px] text-[#737579]">
              Select report scope, date range and output format.
            </SheetDescription>
          </SheetHeader>

          <form
            onSubmit={handleConfigureSubmit}
            className="flex-1 flex flex-col min-h-0"
          >
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="zr-field">
                <label htmlFor="zr-rep-type">
                  Report <span className="text-[#ec581f]">*</span>
                </label>
                <select
                  id="zr-rep-type"
                  className="zr-select w-full"
                  value={selectedReportId}
                  onChange={(e) => setSelectedReportId(e.target.value)}
                  required
                >
                  {availableReports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {t(`reports:blueprints.${r.id}.title`, {
                        defaultValue: r.title,
                      })}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="zr-field">
                  <label htmlFor="zr-rep-from">Start date</label>
                  <input
                    id="zr-rep-from"
                    type="date"
                    className="zr-input w-full"
                    value={startDate}
                    max={todayPKT}
                    onChange={(e) => setStartDate(e.target.value)}
                    required
                  />
                </div>

                <div className="zr-field">
                  <label htmlFor="zr-rep-to">End date</label>
                  <input
                    id="zr-rep-to"
                    type="date"
                    className="zr-input w-full"
                    value={endDate}
                    max={todayPKT}
                    onChange={(e) => setEndDate(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="zr-field">
                  <label htmlFor="zr-rep-dept">Department</label>
                  <select
                    id="zr-rep-dept"
                    className="zr-select w-full"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                  >
                    <option value="All departments">All departments</option>
                    {filterDepartments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="zr-field">
                  <label htmlFor="zr-rep-fmt">Format</label>
                  <select
                    id="zr-rep-fmt"
                    className="zr-select w-full"
                    value={exportFormat}
                    onChange={(e) =>
                      setExportFormat(e.target.value as ExportFormat)
                    }
                  >
                    <option value="CSV">CSV</option>
                    <option value="Excel (XLSX)">Excel (XLSX)</option>
                    <option value="PDF">PDF</option>
                    <option value="Preview">Preview</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2.5 rounded-xl border border-[#ebe7e4] bg-[#faf9f8] px-3.5 py-2.5 text-[12px] text-[#67676d]">
                <Info className="h-4 w-4 shrink-0 text-[#ec581f]" />
                <span>
                  Preview the report using live workspace data before exporting.
                </span>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-[#f0ece9] flex items-center justify-end gap-2 bg-white">
              <button type="button" className="zr-btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="zr-btn primary">
                Preview report
              </button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      {/* Step 2: Wide Preview Modal — Exact HTML reportPreview() */}
      <Dialog
        open={isOpen && step === "preview"}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent
          overlayClassName="zr-dialog-overlay"
          className="zr-page max-w-[680px] w-[92vw] max-h-[84vh] p-0 overflow-hidden flex flex-col bg-white border border-[#ebe7e4]"
        >
          <DialogHeader className="px-6 py-4 border-b border-[#f0ece9] text-left">
            <DialogTitle className="text-[16px] font-semibold text-[#222225]">
              {reportTitle}
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#737579]">
              Live preview ready for export
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-[#ebe7e4] bg-[#faf9f8] px-3.5 py-2.5 text-[12px] text-[#45474b]">
              <Calendar className="h-4 w-4 shrink-0 text-[#ec581f]" />
              <span>
                {startDate} to {endDate} · {department}
              </span>
            </div>

            {loadingPreview ? (
              <div className="space-y-3">
                <div className="zr-grid3">
                  <Skeleton className="h-[92px] rounded-xl" />
                  <Skeleton className="h-[92px] rounded-xl" />
                  <Skeleton className="h-[92px] rounded-xl" />
                </div>
                <Skeleton className="h-[180px] rounded-xl" />
              </div>
            ) : (
              <>
                <div className="zr-grid3">
                  <div className="zr-stat compact">
                    <div className="zr-stat-top">
                      <span className="zr-stat-label">Employees</span>
                      <span className="zr-stat-icon blue">
                        <Users className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="zr-stat-value">{summary.count}</div>
                    <div className="zr-stat-bottom">
                      <span>Preview records</span>
                    </div>
                  </div>

                  <div className="zr-stat compact orange">
                    <div className="zr-stat-top">
                      <span className="zr-stat-label">Logged hours</span>
                      <span className="zr-stat-icon orange">
                        <Clock className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="zr-stat-value">
                      {formatHours(summary.totalLogged, 0)}
                    </div>
                    <div className="zr-stat-bottom">
                      <span>Live period total</span>
                    </div>
                  </div>

                  <div className="zr-stat compact">
                    <div className="zr-stat-top">
                      <span className="zr-stat-label">Utilisation</span>
                      <span className="zr-stat-icon green">
                        <TrendingUp className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="zr-stat-value">{summary.avgUtil}%</div>
                    <div className="zr-stat-bottom">
                      <span>Average</span>
                    </div>
                  </div>
                </div>

                <div className="border border-[#ebe7e4] rounded-xl divide-y divide-[#f2f0ee] px-3.5 max-h-[260px] overflow-y-auto bg-white">
                  {previewRows.length > 0 ? (
                    previewRows.slice(0, 12).map((row) => (
                      <div key={row.id} className="zr-list-row">
                        <span className="zr-ico-box">
                          <User className="h-3.5 w-3.5" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <h4 className="truncate">{row.name}</h4>
                          <small className="block truncate">
                            {row.department} · {row.util}% utilisation
                          </small>
                        </div>
                        <span className="zr-pill blue">
                          {formatHours(row.logged)}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="py-8 text-center text-[12px] text-[#737579]">
                      No workforce records match this department and period.
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="px-6 py-3.5 border-t border-[#f0ece9] flex items-center justify-between gap-2 bg-[#fbfaf8]">
            <button
              type="button"
              className="zr-btn sm"
              onClick={() => setStep("configure")}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>

            <div className="flex items-center gap-2">
              <button type="button" className="zr-btn" onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="zr-btn primary"
                disabled={loadingPreview || previewRows.length === 0}
                onClick={handleExport}
              >
                <Download className="h-3.5 w-3.5" />
                {exportButtonLabel}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
