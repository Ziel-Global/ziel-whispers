import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Flag,
  List,
  MessageSquare,
  Users,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { OneOnOnePrepModal } from "@/components/team-lead/OneOnOnePrepModal";
import { TeamNudgeModal } from "@/components/team-lead/TeamNudgeModal";
import {
  ZrDataTable,
  type ZrDataTableColumn,
} from "@/components/shared/ZrDataTable";
import {
  useTeamLeadData,
  type MemberPerformancePack,
} from "@/hooks/useTeamLeadData";
import { formatHours } from "@/lib/formatters";
import { getInitials } from "@/lib/utils";
import "@/styles/zielRedesign.css";

interface TeamDeckRow {
  id: string;
  fullName: string;
  designation: string;
  attendance: "Clocked in" | "Clocked out" | "Not clocked in";
  loggedTodayHours: number;
  utilizationRate: number;
  openTasksCount: number;
}

export default function TeamLeadDashboardPage() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";

  const {
    selectedDepartment,
    setSelectedDepartment,
    availableDepartments,
    liveTeamStatuses,
    openTeamTasks,
    shiftHours,
    isNudging,
    getMemberPerformancePack,
    sendCustomNudge,
  } = useTeamLeadData();

  const [nudgeModalOpen, setNudgeModalOpen] = useState(false);
  const [nudgeRecipientId, setNudgeRecipientId] = useState<string>("team");

  // 1:1 Prep Modal fallback for non-admin users clicking a member row
  const [selectedMemberPack, setSelectedMemberPack] =
    useState<MemberPerformancePack | null>(null);
  const [prepModalOpen, setPrepModalOpen] = useState(false);

  const openNudgeFor = (recipientId: string) => {
    setNudgeRecipientId(recipientId);
    setNudgeModalOpen(true);
  };

  const handleRowClick = (row: TeamDeckRow) => {
    if (isAdmin) {
      navigate(`/employees/${row.id}`);
      return;
    }
    const pack = getMemberPerformancePack(row.id);
    if (pack) {
      setSelectedMemberPack(pack);
      setPrepModalOpen(true);
    }
  };

  const expectedShiftHours = shiftHours || 8;
  const logsCompleteCount = liveTeamStatuses.filter(
    (m) => m.loggedTodayHours >= expectedShiftHours
  ).length;
  const partialLogsCount = liveTeamStatuses.filter(
    (m) => m.loggedTodayHours > 0 && m.loggedTodayHours < expectedShiftHours
  ).length;
  const highPriorityCount = openTeamTasks.filter((t) => t.priority === "high").length;

  const tableRows = useMemo<TeamDeckRow[]>(() => {
    return liveTeamStatuses.map((m) => ({
      id: m.id,
      fullName: m.fullName,
      designation: m.designation,
      attendance: m.isClockedIn
        ? "Clocked in"
        : m.hasClockedOutToday
        ? "Clocked out"
        : "Not clocked in",
      loggedTodayHours: m.loggedTodayHours,
      utilizationRate: m.utilizationRate,
      openTasksCount: m.openTasksCount,
    }));
  }, [liveTeamStatuses]);

  const columns = useMemo<ZrDataTableColumn<TeamDeckRow>[]>(
    () => [
      {
        key: "fullName",
        label: "Employee",
        sortable: true,
        sortValue: (r) => r.fullName,
        exportValue: (r) => r.fullName,
        render: (r) => (
          <div className="flex items-center gap-2.5">
            <span className="zr-avatar">{getInitials(r.fullName)}</span>
            <div>
              <div className="font-medium text-[#222225] leading-tight">
                {r.fullName}
              </div>
              <div className="text-[10.8px] text-[#737579]">{r.designation}</div>
            </div>
          </div>
        ),
      },
      {
        key: "attendance",
        label: "Attendance",
        sortable: true,
        sortValue: (r) => r.attendance,
        exportValue: (r) => r.attendance,
        render: (r) => (
          <span
            className={`zr-pill ${r.attendance === "Clocked in" ? "green" : ""}`}
          >
            {r.attendance}
          </span>
        ),
      },
      {
        key: "loggedTodayHours",
        label: "Logged hours",
        sortable: true,
        sortValue: (r) => r.loggedTodayHours,
        exportValue: (r) =>
          `${formatHours(r.loggedTodayHours, 0)} / ${formatHours(expectedShiftHours, 0)}`,
        render: (r) => (
          <span className="tabular-nums text-[12px]">
            {formatHours(r.loggedTodayHours, 0)} / {formatHours(expectedShiftHours, 0)}
          </span>
        ),
      },
      {
        key: "utilizationRate",
        label: "Utilisation",
        sortable: true,
        sortValue: (r) => r.utilizationRate,
        exportValue: (r) => `${r.utilizationRate}%`,
        render: (r) => (
          <div style={{ minWidth: 105 }}>
            <span className="text-[11.5px] font-medium tabular-nums">
              {r.utilizationRate}%
            </span>
            <div
              className={`zr-progress mt-1 ${
                r.utilizationRate > 95 ? "amber" : ""
              }`}
            >
              <span style={{ width: `${Math.min(100, r.utilizationRate)}%` }} />
            </div>
          </div>
        ),
      },
      {
        key: "openTasksCount",
        label: "Open tasks",
        sortable: true,
        sortValue: (r) => r.openTasksCount,
        exportValue: (r) => r.openTasksCount,
        render: (r) => <span className="tabular-nums font-medium">{r.openTasksCount}</span>,
      },
      {
        key: "actions",
        label: "",
        sortable: false,
        render: (r) => (
          <div
            className="flex justify-end"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="zr-btn sm"
              onClick={() => openNudgeFor(r.id)}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Nudge
            </button>
          </div>
        ),
      },
    ],
    [expectedShiftHours]
  );

  return (
    <div className="zr-page pb-8">
      {/* 1. Header — Exact HTML teamPage() */}
      <div className="zr-page-head">
        <div>
          <h1>Team Operations Deck</h1>
          <p>Daily team execution, priorities and operational performance.</p>
        </div>

        <div className="zr-head-actions">
          <select
            aria-label="Team"
            className="zr-select"
            value={selectedDepartment}
            onChange={(e) => setSelectedDepartment(e.target.value)}
          >
            {availableDepartments.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="zr-btn primary"
            onClick={() => openNudgeFor("team")}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Send nudge
          </button>
        </div>
      </div>

      {/* 2. 4-Column KPI Grid */}
      <div className="zr-grid4">
        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Team members</span>
            <span className="zr-stat-icon blue">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{liveTeamStatuses.length}</div>
          <div className="zr-stat-bottom">
            <span>{selectedDepartment || "Selected team"}</span>
          </div>
        </div>

        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Active tasks</span>
            <span className="zr-stat-icon orange">
              <List className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{openTeamTasks.length}</div>
          <div className="zr-stat-bottom">
            <span>Open work</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Logs complete</span>
            <span className="zr-stat-icon green">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{logsCompleteCount}</div>
          <div className="zr-stat-bottom">
            <span>Today</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">High priority</span>
            <span className="zr-stat-icon red">
              <Flag className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{highPriorityCount}</div>
          <div className="zr-stat-bottom">
            <span>Review today</span>
          </div>
        </div>
      </div>

      {/* 3. 2:1 Middle Row — Team priorities & Daily management */}
      <div className="zr-layout-2-1 zr-section-gap">
        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Team priorities</h2>
              <p>High-priority and active work</p>
            </div>
          </div>

          <div className="px-2 pb-2">
            {openTeamTasks.length > 0 ? (
              openTeamTasks.slice(0, 6).map((task) => {
                const isHigh = task.priority === "high";
                return (
                  <button
                    key={task.id}
                    type="button"
                    className="zr-list-row w-full text-left cursor-pointer"
                    onClick={() =>
                      navigate(`/projects/${task.projectSlug}?tab=tasks&task=${task.id}`)
                    }
                  >
                    <span className={`zr-ico-box ${isHigh ? "red" : "orange"}`}>
                      <Flag className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div
                        className="text-[12.5px] font-semibold text-[#222225] truncate"
                        title={task.title}
                      >
                        {task.title}
                      </div>
                      <div className="text-[11px] text-[#737579] truncate">
                        {task.shortCode} · {task.assigneeName}
                      </div>
                    </div>
                    <span className="zr-pill">{task.status}</span>
                  </button>
                );
              })
            ) : (
              <div className="py-10 text-center">
                <CheckCircle2 className="h-6 w-6 text-[#16a34a] mx-auto mb-2" />
                <p className="text-[12.5px] font-semibold text-[#222225]">
                  No open tasks
                </p>
                <p className="text-[11.5px] text-[#737579] mt-0.5">
                  The selected team has no open tasks right now.
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="zr-card">
          <div className="zr-card-head">
            <div>
              <h2>Daily management</h2>
              <p>Actions for the team lead</p>
            </div>
          </div>

          <div className="px-2 pb-2">
            <div className="zr-list-row">
              <span className="zr-ico-box orange">
                <Clock className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold text-[#222225]">
                  Review partial logs
                </div>
                <div className="text-[11px] text-[#737579]">
                  {partialLogsCount}{" "}
                  {partialLogsCount === 1 ? "employee" : "employees"}
                </div>
              </div>
              <button
                type="button"
                className="zr-btn sm"
                onClick={() => navigate("/logs/all")}
              >
                Review
              </button>
            </div>

            <div className="zr-list-row">
              <span className="zr-ico-box blue">
                <Calendar className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold text-[#222225]">
                  Team availability
                </div>
                <div className="text-[11px] text-[#737579]">
                  Today · Leave and attendance
                </div>
              </div>
              <button
                type="button"
                className="zr-btn sm"
                onClick={() => navigate("/attendance")}
              >
                View
              </button>
            </div>

            <div className="zr-list-row">
              <span className="zr-ico-box green">
                <MessageSquare className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold text-[#222225]">
                  Send team reminder
                </div>
                <div className="text-[11px] text-[#737579]">
                  Send in-app reminder to squad
                </div>
              </div>
              <button
                type="button"
                className="zr-btn sm"
                onClick={() => openNudgeFor("team")}
              >
                Nudge
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* 4. Team Roster Table */}
      <div className="zr-section-gap">
        <ZrDataTable
          rows={tableRows}
          columns={columns}
          searchPlaceholder="Search records..."
          searchPredicate={(r, q) =>
            r.fullName.toLowerCase().includes(q) ||
            r.designation.toLowerCase().includes(q) ||
            r.attendance.toLowerCase().includes(q)
          }
          exportFilename={`Ziel_One_Team_${selectedDepartment || "Deck"}.csv`}
          onRowClick={handleRowClick}
        />
      </div>

      {/* Send Nudge Modal (real in-app notifications) */}
      <TeamNudgeModal
        open={nudgeModalOpen}
        teamName={selectedDepartment}
        members={liveTeamStatuses}
        initialRecipientId={nudgeRecipientId}
        isSending={isNudging}
        onOpenChange={setNudgeModalOpen}
        onSend={sendCustomNudge}
      />

      {/* 1:1 Prep Modal (for non-admin roles) */}
      <OneOnOnePrepModal
        pack={selectedMemberPack}
        isOpen={prepModalOpen}
        onClose={() => setPrepModalOpen(false)}
      />
    </div>
  );
}
