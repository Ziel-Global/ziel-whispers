import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Clock, FileText, MoreHorizontal } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  ZrDataTable,
  type ZrDataTableColumn,
  type ZrDataTableFilter,
} from "@/components/shared/ZrDataTable";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { useFilterDepartments } from "@/hooks/useDepartments";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import { isWorkingDay } from "@/lib/workingDays";
import { formatHours } from "@/lib/formatters";
import { initialsFromName } from "./legacyReportHelpers";

interface DailyLogEntry {
  id: string;
  hours: number;
  projectName: string;
  description: string;
  category: string;
  isLate: boolean;
}

interface DailyLogReportRow {
  id: string;
  userId: string;
  name: string;
  department: string;
  date: string;
  expected: number;
  logged: number;
  entries: DailyLogEntry[];
  status: "Complete" | "Partial" | "Due later" | "Missed" | "On Leave";
}

function getStatusPillTone(status: DailyLogReportRow["status"]): string {
  switch (status) {
    case "Complete":
      return "green";
    case "Partial":
      return "amber";
    case "Due later":
      return "blue";
    case "Missed":
      return "red";
    case "On Leave":
      return "purple";
  }
}

export function DailyLogsReport() {
  const todayPKT = getPKTDateString();
  const [logDate, setLogDate] = useState<string>(todayPKT);
  const [selectedRow, setSelectedRow] = useState<DailyLogReportRow | null>(null);
  const { filterDepartments } = useFilterDepartments();

  const { data: employees = [], isLoading: loadingUsers } = useQuery({
    queryKey: ["zr-dlr-employees"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select(
          "id, full_name, department, role, designation, join_date, created_at, working_days, working_days_of_week"
        )
        .eq("status", "active")
        .in("role", [...WORKFORCE_ROLES])
        .order("full_name");
      if (error) throw error;
      return (data || []).filter((u: any) => isWorkforceMember(u));
    },
    staleTime: 60_000,
  });

  const { data: logs = [], isLoading: loadingLogs } = useQuery({
    queryKey: ["zr-dlr-logs", logDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_logs")
        .select(
          "id, user_id, log_date, hours, description, category, is_late, projects(name)"
        )
        .eq("log_date", logDate)
        .in("status", ["submitted", "approved"])
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: leaves = [] } = useQuery({
    queryKey: ["zr-dlr-leaves", logDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leave_requests")
        .select("user_id, hours")
        .eq("status", "approved")
        .lte("start_date", logDate)
        .gte("end_date", logDate);
      if (error) return [];
      return data || [];
    },
  });

  const { data: cutoffSetting = "19:00" } = useQuery({
    queryKey: ["zr-dlr-cutoff"],
    queryFn: async () => {
      const { data } = await supabase
        .from("system_settings")
        .select("value")
        .eq("key", "default_shift_end")
        .maybeSingle();
      return data?.value || "19:00";
    },
    staleTime: 300_000,
  });

  const isPastCutoffToday = useMemo(() => {
    const nowPKT = new Date(
      new Date().toLocaleString("en-US", { timeZone: "Asia/Karachi" })
    );
    const [ch, cm] = String(cutoffSetting || "19:00")
      .substring(0, 5)
      .split(":")
      .map(Number);
    const cutoffMins = (Number.isNaN(ch) ? 19 : ch) * 60 + (Number.isNaN(cm) ? 0 : cm);
    const currentMins = nowPKT.getHours() * 60 + nowPKT.getMinutes();
    return currentMins >= cutoffMins;
  }, [cutoffSetting]);

  const rows = useMemo<DailyLogReportRow[]>(() => {
    const logsByUser = new Map<string, DailyLogEntry[]>();
    for (const l of logs as any[]) {
      if (!l.user_id) continue;
      const list = logsByUser.get(l.user_id) || [];
      list.push({
        id: l.id,
        hours: Number(l.hours || 0),
        projectName: l.projects?.name || "Internal / General",
        description: l.description || l.category || "Work log entry",
        category: l.category || "other",
        isLate: Boolean(l.is_late),
      });
      logsByUser.set(l.user_id, list);
    }

    const leaveByUser = new Map<string, { fullDay: boolean; hours: number }>();
    for (const lv of leaves as any[]) {
      if (!lv.user_id) continue;
      if (!lv.hours) {
        leaveByUser.set(lv.user_id, { fullDay: true, hours: 8 });
      } else {
        const prev = leaveByUser.get(lv.user_id);
        leaveByUser.set(lv.user_id, {
          fullDay: prev?.fullDay || false,
          hours: (prev?.hours || 0) + Number(lv.hours || 0),
        });
      }
    }

    return employees
      .filter((u: any) => {
        const joinDate =
          u.join_date || (u.created_at ? String(u.created_at).slice(0, 10) : null);
        if (joinDate && logDate < joinDate) return false;
        return true;
      })
      .map((u: any) => {
        const userEntries = logsByUser.get(u.id) || [];
        const logged =
          Math.round(userEntries.reduce((sum, e) => sum + e.hours, 0) * 100) / 100;
        const leaveInfo = leaveByUser.get(u.id);
        const working = isWorkingDay(
          logDate,
          u.working_days_of_week,
          u.working_days ?? 5
        );

        let expected = working ? 8 : 0;
        if (leaveInfo?.fullDay) {
          expected = 0;
        } else if (leaveInfo && leaveInfo.hours > 0) {
          expected = Math.max(0, expected - leaveInfo.hours);
        }

        let status: DailyLogReportRow["status"];
        if (leaveInfo?.fullDay) {
          status = "On Leave";
        } else if (expected > 0 && logged >= expected) {
          status = "Complete";
        } else if (logged > 0) {
          status = expected === 0 ? "Complete" : "Partial";
        } else if (expected === 0) {
          status = "Due later";
        } else if (logDate > todayPKT || (logDate === todayPKT && !isPastCutoffToday)) {
          status = "Due later";
        } else {
          status = "Missed";
        }

        return {
          id: `${u.id}-${logDate}`,
          userId: u.id,
          name: u.full_name || "Unknown",
          department: u.department || "General",
          date: logDate,
          expected,
          logged,
          entries: userEntries,
          status,
        };
      });
  }, [employees, logs, leaves, logDate, todayPKT, isPastCutoffToday]);

  const deptOptions = useMemo(() => {
    const set = new Set<string>(filterDepartments);
    rows.forEach((r) => {
      if (r.department) set.add(r.department);
    });
    return Array.from(set).sort();
  }, [filterDepartments, rows]);

  const columns: ZrDataTableColumn<DailyLogReportRow>[] = [
    {
      key: "name",
      label: "Employee",
      sortable: true,
      sortValue: (r) => r.name,
      exportValue: (r) => r.name,
      render: (r) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="zr-avatar sm">{initialsFromName(r.name)}</span>
          <div className="min-w-0">
            <div className="zr-main-cell truncate">{r.name}</div>
            <div className="zr-cell-sub truncate">{r.department}</div>
          </div>
        </div>
      ),
    },
    {
      key: "date",
      label: "Date",
      sortable: true,
      sortValue: (r) => r.date,
      exportValue: (r) => r.date,
      render: (r) => <span className="tabular-nums">{r.date}</span>,
    },
    {
      key: "expected",
      label: "Expected",
      sortable: true,
      sortValue: (r) => r.expected,
      exportValue: (r) => formatHours(r.expected, 0),
      render: (r) => <span className="tabular-nums">{formatHours(r.expected, 0)}</span>,
    },
    {
      key: "logged",
      label: "Logged",
      sortable: true,
      sortValue: (r) => r.logged,
      exportValue: (r) => formatHours(r.logged),
      render: (r) => (
        <strong className="font-semibold text-[#222225] tabular-nums">
          {formatHours(r.logged)}
        </strong>
      ),
    },
    {
      key: "entries",
      label: "Entries",
      sortable: true,
      sortValue: (r) => r.entries.length,
      exportValue: (r) => r.entries.length,
      render: (r) => (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-[12px] font-medium text-[#ec581f] hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedRow(r);
          }}
        >
          <span>
            {r.entries.length} {r.entries.length === 1 ? "entry" : "entries"}
          </span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      ),
    },
    {
      key: "completion",
      label: "Completion",
      sortable: true,
      sortValue: (r) =>
        r.expected > 0 ? Math.min(100, Math.round((r.logged / r.expected) * 100)) : 0,
      render: (r) => {
        const pct =
          r.expected > 0
            ? Math.min(100, Math.round((r.logged / r.expected) * 100))
            : r.logged > 0
              ? 100
              : 0;
        const tone = r.expected > 0 && r.logged >= r.expected ? "green" : "";
        return (
          <div style={{ minWidth: 88, maxWidth: 120 }}>
            <div className="zr-progress">
              <i
                className={tone}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (r) => r.status,
      exportValue: (r) => r.status,
      render: (r) => (
        <span className={`zr-pill ${getStatusPillTone(r.status)}`}>
          <span className="zr-pill-dot" />
          {r.status}
        </span>
      ),
    },
    {
      key: "actions",
      label: "",
      render: (r) => (
        <div className="flex justify-end">
          <button
            type="button"
            className="zr-icon-btn"
            aria-label="View log entries"
            title="View log entries"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedRow(r);
            }}
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    },
  ];

  const filters: ZrDataTableFilter<DailyLogReportRow>[] = [
    {
      key: "status",
      label: "Status",
      allLabel: "All statuses",
      options: ["Complete", "Partial", "Due later", "Missed", "On Leave"],
      getValue: (r) => r.status,
    },
    {
      key: "department",
      label: "Department",
      allLabel: "All departments",
      options: deptOptions,
      getValue: (r) => r.department,
    },
  ];

  if (loadingUsers || loadingLogs) {
    return <Skeleton className="h-[420px] rounded-xl" />;
  }

  return (
    <>
      <ZrDataTable
        rows={rows}
        columns={columns}
        filters={filters}
        searchPlaceholder="Search daily logs..."
        searchPredicate={(r, q) =>
          `${r.name} ${r.department} ${r.status} ${r.date}`
            .toLowerCase()
            .includes(q)
        }
        exportFilename={`Daily_Logs_${logDate}.csv`}
        emptyTitle="No daily logs found"
        emptySubtitle="No active workforce records match this date and filter."
        onRowClick={(r) => setSelectedRow(r)}
        toolbarExtra={
          <input
            type="date"
            aria-label="Log date"
            className="zr-select"
            style={{ width: 146, paddingRight: 10 }}
            value={logDate}
            max={todayPKT}
            onChange={(e) => {
              if (e.target.value) setLogDate(e.target.value);
            }}
          />
        }
      />

      {/* Log Detail Slide-Over Drawer — Exact HTML logDetail() */}
      <Sheet
        open={!!selectedRow}
        onOpenChange={(open) => {
          if (!open) setSelectedRow(null);
        }}
      >
        <SheetContent
          side="right"
          overlayClassName="zr-dialog-overlay"
          className="zr-page w-full sm:max-w-[520px] p-0 flex flex-col bg-white border-l border-[#ebe7e4]"
        >
          {selectedRow && (
            <>
              <SheetHeader className="px-6 py-4 border-b border-[#f0ece9] text-left">
                <SheetTitle className="text-[16px] font-semibold text-[#222225]">
                  Daily work log
                </SheetTitle>
                <SheetDescription className="text-[12px] text-[#737579]">
                  Submitted entries for {selectedRow.date}
                </SheetDescription>
              </SheetHeader>

              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                <div className="flex items-center gap-3 p-3.5 rounded-xl bg-[#faf9f8] border border-[#ebe7e4]">
                  <span className="zr-avatar lg">
                    {initialsFromName(selectedRow.name)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-[14px] font-semibold text-[#222225] truncate">
                      {selectedRow.name}
                    </h3>
                    <p className="text-[12px] text-[#737579] truncate">
                      {selectedRow.department} · {selectedRow.date}
                    </p>
                  </div>
                  <span className={`zr-pill ${getStatusPillTone(selectedRow.status)}`}>
                    <span className="zr-pill-dot" />
                    {selectedRow.status}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-xl border border-[#ebe7e4] bg-white">
                    <div className="text-[11px] text-[#737579]">Expected</div>
                    <div className="text-[18px] font-bold text-[#222225] mt-1 tabular-nums">
                      {formatHours(selectedRow.expected, 0)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-[#ebe7e4] bg-white">
                    <div className="text-[11px] text-[#737579]">Logged</div>
                    <div className="text-[18px] font-bold text-[#222225] mt-1 tabular-nums">
                      {formatHours(selectedRow.logged)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-[#ebe7e4] bg-white">
                    <div className="text-[11px] text-[#737579]">Outstanding</div>
                    <div className="text-[18px] font-bold text-[#222225] mt-1 tabular-nums">
                      {formatHours(Math.max(0, selectedRow.expected - selectedRow.logged))}
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-[13px] font-semibold text-[#222225] mb-2">
                    Work entries
                  </h4>
                  {selectedRow.entries.length > 0 ? (
                    <div className="divide-y divide-[#f2f0ee] border border-[#ebe7e4] rounded-xl px-3.5 bg-white">
                      {selectedRow.entries.map((entry) => (
                        <div key={entry.id} className="zr-list-row">
                          <span className="zr-ico-box orange">
                            <FileText className="h-3.5 w-3.5" />
                          </span>
                          <div className="flex-1 min-w-0">
                            <h4 className="truncate" title={entry.description}>
                              {entry.description}
                            </h4>
                            <small className="block truncate">
                              {entry.projectName}
                              {entry.isLate ? " · Late submission" : ""}
                            </small>
                          </div>
                          <strong className="text-[12.5px] font-semibold text-[#222225] tabular-nums">
                            {formatHours(entry.hours)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-10 text-center border border-[#ebe7e4] rounded-xl bg-[#faf9f8]">
                      <Clock className="h-6 w-6 mx-auto text-[#9a9ca2] mb-2" />
                      <p className="text-[13px] font-semibold text-[#222225]">
                        No entries yet
                      </p>
                      <p className="text-[12px] text-[#737579] mt-0.5">
                        No work entries have been submitted for this date.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="px-6 py-3.5 border-t border-[#f0ece9] flex justify-end gap-2 bg-white">
                <button
                  type="button"
                  className="zr-btn"
                  onClick={() => setSelectedRow(null)}
                >
                  Close
                </button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
