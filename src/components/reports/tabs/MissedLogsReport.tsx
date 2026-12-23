import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Clock, Info, MessageSquare, Send } from "lucide-react";
import { toast } from "sonner";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ZrDataTable,
  type ZrDataTableColumn,
  type ZrDataTableFilter,
} from "@/components/shared/ZrDataTable";
import { useAnalyticsFilters } from "@/hooks/useAnalyticsFilters";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { WORKFORCE_ROLES, isWorkforceMember } from "@/lib/constants";
import {
  getPreviousWorkingDayForSchedule,
  isWorkingDay,
} from "@/lib/workingDays";
import { formatHours } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { initialsFromName } from "./legacyReportHelpers";

interface MissedLogRow {
  id: string;
  userId: string;
  name: string;
  department: string;
  date: string;
  loggedHours: number;
  expectedHours: number;
  status: "Missed" | "Partial";
}

function buildDefaultReminderMessage(row: MissedLogRow): string {
  const formattedDate = format(parseISO(row.date), "MMM d, yyyy");
  if (row.status === "Partial") {
    return `You logged ${formatHours(row.loggedHours)} on ${formattedDate}. Please complete your outstanding daily work log.`;
  }
  return `Please submit your outstanding daily work log for ${formattedDate}.`;
}

export function MissedLogsReport() {
  const { resolvedRange } = useAnalyticsFilters();
  const { startDate, endDate } = resolvedRange;
  const todayPKT = getPKTDateString();

  const [selectedRow, setSelectedRow] = useState<MissedLogRow | null>(null);
  const [nudgeOpen, setNudgeOpen] = useState(false);
  const [nudgeRecipientId, setNudgeRecipientId] = useState<string>("");
  const [nudgeDate, setNudgeDate] = useState<string>(todayPKT);
  const [nudgeStatus, setNudgeStatus] = useState<"Missed" | "Partial">("Missed");
  const [nudgeMessage, setNudgeMessage] = useState<string>(
    "Please review your outstanding work logs and submit any missing entries."
  );
  const [isSending, setIsSending] = useState(false);

  const { data: missed = [], isLoading: loadingMissed } = useQuery({
    queryKey: ["zr-missed-logs", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("missed_logs")
        .select(
          "id, user_id, log_date, users(full_name, department, role, status, designation, join_date, created_at, working_days, working_days_of_week)"
        )
        .gte("log_date", startDate)
        .lte("log_date", endDate)
        .order("log_date", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: activeWorkforce = [], isLoading: loadingWorkforce } = useQuery({
    queryKey: ["zr-missed-workforce"],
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

  const { data: dailyLogs = [], isLoading: loadingLogs } = useQuery({
    queryKey: ["zr-missed-daily-logs", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_logs")
        .select("user_id, log_date, hours")
        .gte("log_date", startDate)
        .lte("log_date", endDate)
        .in("status", ["submitted", "approved"]);
      if (error) return [];
      return data || [];
    },
  });

  const { data: leaves = [] } = useQuery({
    queryKey: ["zr-missed-leaves", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leave_requests")
        .select("user_id, start_date, end_date, hours")
        .eq("status", "approved")
        .lte("start_date", endDate)
        .gte("end_date", startDate);
      if (error) return [];
      return data || [];
    },
  });

  const rows = useMemo<MissedLogRow[]>(() => {
    const hoursByUserDate = new Map<string, number>();
    for (const l of dailyLogs as any[]) {
      if (!l.user_id || !l.log_date) continue;
      const key = `${l.user_id}:${l.log_date}`;
      hoursByUserDate.set(
        key,
        (hoursByUserDate.get(key) || 0) + Number(l.hours || 0)
      );
    }

    const getLeaveFor = (userId: string, dateStr: string) => {
      const matching = (leaves as any[]).filter(
        (lv) =>
          lv.user_id === userId &&
          lv.start_date <= dateStr &&
          lv.end_date >= dateStr
      );
      if (!matching.length) return null;
      if (matching.some((lv) => !lv.hours)) {
        return { fullDay: true, hours: 8 };
      }
      const totalHrs = matching.reduce((s, lv) => s + Number(lv.hours || 0), 0);
      return { fullDay: false, hours: totalHrs };
    };

    const resultMap = new Map<string, MissedLogRow>();

    for (const m of missed as any[]) {
      const u = m.users;
      if (!u || !u.full_name || u.status !== "active") continue;
      if (!WORKFORCE_ROLES.includes(u.role) || !isWorkforceMember(u)) continue;
      if (!isWorkingDay(m.log_date, u.working_days_of_week, u.working_days ?? 5)) {
        continue;
      }

      const joinDate =
        u.join_date || (u.created_at ? String(u.created_at).slice(0, 10) : null);
      if (joinDate && m.log_date < joinDate) continue;

      const lv = getLeaveFor(m.user_id, m.log_date);
      if (lv?.fullDay) continue;

      const expectedHours = Math.max(0, 8 - (lv?.hours || 0));
      const loggedHours =
        Math.round((hoursByUserDate.get(`${m.user_id}:${m.log_date}`) || 0) * 100) /
        100;
      if (loggedHours >= expectedHours) continue;

      const key = `${m.user_id}:${m.log_date}`;
      resultMap.set(key, {
        id: m.id,
        userId: m.user_id,
        name: u.full_name,
        department: u.department || "General",
        date: m.log_date,
        loggedHours,
        expectedHours,
        status: loggedHours === 0 ? "Missed" : "Partial",
      });
    }

    for (const u of activeWorkforce as any[]) {
      const prev = getPreviousWorkingDayForSchedule(
        todayPKT,
        u.working_days_of_week,
        u.working_days ?? 5
      ).targetDateStr;
      if (prev < startDate || prev > endDate) continue;

      const joinDate =
        u.join_date || (u.created_at ? String(u.created_at).slice(0, 10) : null);
      if (joinDate && prev < joinDate) continue;

      const lv = getLeaveFor(u.id, prev);
      if (lv?.fullDay) continue;

      const expectedHours = Math.max(0, 8 - (lv?.hours || 0));
      const key = `${u.id}:${prev}`;
      if (resultMap.has(key)) continue;

      const loggedHours =
        Math.round((hoursByUserDate.get(key) || 0) * 100) / 100;
      if (loggedHours < expectedHours) {
        resultMap.set(key, {
          id: `prev-${u.id}-${prev}`,
          userId: u.id,
          name: u.full_name,
          department: u.department || "General",
          date: prev,
          loggedHours,
          expectedHours,
          status: loggedHours === 0 ? "Missed" : "Partial",
        });
      }
    }

    return Array.from(resultMap.values()).sort(
      (a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name)
    );
  }, [missed, activeWorkforce, dailyLogs, leaves, todayPKT, startDate, endDate]);

  const uniqueRecipients = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const u of activeWorkforce as any[]) {
      if (u.id && u.full_name) {
        map.set(u.id, { id: u.id, name: u.full_name });
      }
    }
    for (const r of rows) {
      if (!map.has(r.userId)) {
        map.set(r.userId, { id: r.userId, name: r.name });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [activeWorkforce, rows]);

  const openReminderModal = (row: MissedLogRow) => {
    setNudgeRecipientId(row.userId);
    setNudgeDate(row.date);
    setNudgeStatus(row.status);
    setNudgeMessage(buildDefaultReminderMessage(row));
    setNudgeOpen(true);
  };

  const handleConfirmReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nudgeRecipientId || !nudgeMessage.trim()) return;

    const recipientName =
      uniqueRecipients.find((r) => r.id === nudgeRecipientId)?.name ||
      "employee";

    setIsSending(true);
    try {
      const { error } = await supabase.from("notifications").insert({
        user_id: nudgeRecipientId,
        type: "missed_log_reminder",
        channel: "in_app",
        metadata: {
          title:
            nudgeStatus === "Partial"
              ? "Partial daily log reminder"
              : "Missed daily log reminder",
          message: nudgeMessage.trim(),
          log_date: nudgeDate,
        },
        read: false,
      });
      if (error) throw error;
      toast.success(`Reminder sent to ${recipientName}`);
      setNudgeOpen(false);
    } catch (err: any) {
      toast.error(translateError(err) || "Failed to send reminder");
    } finally {
      setIsSending(false);
    }
  };

  const columns: ZrDataTableColumn<MissedLogRow>[] = [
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
      label: "Log date",
      sortable: true,
      sortValue: (r) => r.date,
      exportValue: (r) => r.date,
      render: (r) => <span className="tabular-nums">{r.date}</span>,
    },
    {
      key: "loggedHours",
      label: "Logged",
      sortable: true,
      sortValue: (r) => r.loggedHours,
      exportValue: (r) => formatHours(r.loggedHours),
      render: (r) => (
        <span className="tabular-nums font-medium text-[#222225]">
          {formatHours(r.loggedHours)}
        </span>
      ),
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (r) => r.status,
      exportValue: (r) => r.status,
      render: (r) => (
        <span className={`zr-pill ${r.status === "Missed" ? "red" : "amber"}`}>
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
            className="zr-btn sm"
            onClick={(e) => {
              e.stopPropagation();
              openReminderModal(r);
            }}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Remind
          </button>
        </div>
      ),
    },
  ];

  const filters: ZrDataTableFilter<MissedLogRow>[] = [
    {
      key: "status",
      label: "Status",
      allLabel: "All statuses",
      options: ["Missed", "Partial"],
      getValue: (r) => r.status,
    },
  ];

  if (loadingMissed || loadingWorkforce || loadingLogs) {
    return <Skeleton className="h-[400px] rounded-xl" />;
  }

  return (
    <>
      <ZrDataTable
        rows={rows}
        columns={columns}
        filters={filters}
        searchPlaceholder="Search missed or partial logs..."
        searchPredicate={(r, q) =>
          `${r.name} ${r.department} ${r.date} ${r.status}`
            .toLowerCase()
            .includes(q)
        }
        exportFilename={`Missed_Logs_${startDate}_to_${endDate}.csv`}
        emptyTitle="No missed or partial logs"
        emptySubtitle="All active workforce members met their expected log hours in this period."
        onRowClick={(r) => setSelectedRow(r)}
      />

      {/* Row Detail Drawer */}
      <Sheet
        open={!!selectedRow}
        onOpenChange={(open) => {
          if (!open) setSelectedRow(null);
        }}
      >
        <SheetContent
          side="right"
          overlayClassName="zr-dialog-overlay"
          className="zr-page w-full sm:max-w-[460px] p-0 flex flex-col bg-white border-l border-[#ebe7e4]"
        >
          {selectedRow && (
            <>
              <SheetHeader className="px-6 py-4 border-b border-[#f0ece9] text-left">
                <SheetTitle className="text-[16px] font-semibold text-[#222225]">
                  Daily work log
                </SheetTitle>
                <SheetDescription className="text-[12px] text-[#737579]">
                  Compliance status for {selectedRow.date}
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
                  <span
                    className={`zr-pill ${
                      selectedRow.status === "Missed" ? "red" : "amber"
                    }`}
                  >
                    <span className="zr-pill-dot" />
                    {selectedRow.status}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-xl border border-[#ebe7e4] bg-white">
                    <div className="text-[11px] text-[#737579]">Expected</div>
                    <div className="text-[18px] font-bold text-[#222225] mt-1 tabular-nums">
                      {formatHours(selectedRow.expectedHours, 0)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-[#ebe7e4] bg-white">
                    <div className="text-[11px] text-[#737579]">Logged</div>
                    <div className="text-[18px] font-bold text-[#222225] mt-1 tabular-nums">
                      {formatHours(selectedRow.loggedHours)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-[#ebe7e4] bg-white">
                    <div className="text-[11px] text-[#737579]">Outstanding</div>
                    <div className="text-[18px] font-bold text-[#222225] mt-1 tabular-nums">
                      {formatHours(
                        Math.max(
                          0,
                          selectedRow.expectedHours - selectedRow.loggedHours
                        )
                      )}
                    </div>
                  </div>
                </div>

                <div className="py-8 text-center border border-[#ebe7e4] rounded-xl bg-[#faf9f8]">
                  <Clock className="h-6 w-6 mx-auto text-[#9a9ca2] mb-2" />
                  <p className="text-[13px] font-semibold text-[#222225]">
                    {selectedRow.status === "Missed"
                      ? "No work log submitted"
                      : "Partial work log recorded"}
                  </p>
                  <p className="text-[12px] text-[#737579] mt-0.5 px-4">
                    Review and send an in-app reminder so {selectedRow.name} can complete
                    their log for {selectedRow.date}.
                  </p>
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
                <button
                  type="button"
                  className="zr-btn primary"
                  onClick={() => {
                    const row = selectedRow;
                    setSelectedRow(null);
                    openReminderModal(row);
                  }}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Remind
                </button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Remind Modal — Exact HTML nudgeForm() */}
      <Dialog open={nudgeOpen} onOpenChange={setNudgeOpen}>
        <DialogContent
          overlayClassName="zr-dialog-overlay"
          className="zr-page max-w-lg w-[92vw] p-0 overflow-hidden bg-white border border-[#ebe7e4]"
        >
          <DialogHeader className="px-5 py-4 border-b border-[#e9e8e5] text-left">
            <DialogTitle className="text-[16px] font-semibold text-[#1a1b1e]">
              Preview team reminder
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#737579]">
              Review recipient and message before sending an in-app log reminder.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmReminder}>
            <div className="px-5 py-4 space-y-3.5">
              <div className="zr-field">
                <label htmlFor="zr-missed-recipient">
                  Recipient <span className="text-[#ec581f]">*</span>
                </label>
                <select
                  id="zr-missed-recipient"
                  className="zr-select w-full"
                  value={nudgeRecipientId}
                  onChange={(e) => setNudgeRecipientId(e.target.value)}
                  disabled={isSending}
                  required
                >
                  {uniqueRecipients.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="zr-field">
                <label htmlFor="zr-missed-message">
                  Message <span className="text-[#ec581f]">*</span>
                </label>
                <textarea
                  id="zr-missed-message"
                  rows={4}
                  className="zr-input w-full py-2"
                  style={{ height: "auto", minHeight: 88, resize: "vertical" }}
                  value={nudgeMessage}
                  onChange={(e) => setNudgeMessage(e.target.value)}
                  disabled={isSending}
                  required
                />
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-[#e9e8e5] bg-[#f8f7f5] px-3 py-2 text-[11.5px] text-[#67676d]">
                <Info className="h-3.5 w-3.5 shrink-0 text-[#ec581f]" />
                <span>
                  This will send an in-app notification to the selected employee.
                </span>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[#e9e8e5] flex items-center justify-end gap-2 bg-[#fbfaf8]">
              <button
                type="button"
                className="zr-btn"
                onClick={() => setNudgeOpen(false)}
                disabled={isSending}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="zr-btn primary"
                disabled={isSending || !nudgeRecipientId || !nudgeMessage.trim()}
              >
                <Send className="h-3.5 w-3.5" />
                {isSending ? "Sending..." : "Send reminder"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
