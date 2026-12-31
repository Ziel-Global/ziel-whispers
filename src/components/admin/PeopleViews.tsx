// Users, attendance and daily logs of the admin portal. The pages keep their data and actions; these only draw them.
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { attendanceApi, type AttendanceBreakSummaryDto, type AttendanceExtensionDto, type AttendanceObligationSummaryDto } from "@/lib/api/attendance";
import { formatCompactDuration, formatSessionEndReason, formatTimeInZone12h } from "@/components/employee/attendance/attendanceFormatting";
import i18n from "@/i18n";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDepartments } from "@/hooks/useDepartments";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { toArabicDigits } from "@/lib/formatters";
import { stripHtml } from "@/lib/utils";
import { Avt, Btn, Dots, Drawer, Head, I, IconBtn, PBar, Person, Pill, Stats, Table, Tabs, cap, hm, hrs, loc, modeLabel, num, pc, tx, useForms, type Filter, type Stat, type Tab } from "./kit";
import { usePeople } from "./useAdminData";

type Sel = { ids: Set<string>; set: (s: Set<string>) => void; del?: () => void };
const STATUS: Filter = { all: "All statuses", opts: [["active", "Active"], ["inactive", "Inactive"], ["pending", "Pending"]], f: (r) => r.status };
const useDepartmentFilter = (f: (r: any) => any): Filter => { const { departments, getDepartmentLabel } = useDepartments(), { language } = useLanguage(); return { all: "All departments", opts: departments.map((d) => [d.name, getDepartmentLabel(d.name, language)] as [string, string]), f }; };

export function UsersView({ staff, clients, loading, tab, setTab, onImport, onStatus, me, sel, csel, clientsOf }: { staff: any[]; clients: any[]; loading: boolean; tab: string; setTab: (t: string) => void; onImport: () => void; onStatus: (u: any) => void; me?: string; sel: Sel; csel: Sel; /** The clients of a client member's projects. */ clientsOf: Record<string, any[]> }) {
  const nav = useNavigate(), forms = useForms(), f = useTenantFeatures(), { departments, getDepartmentLabel } = useDepartments(), { language } = useLanguage(), deps = useDepartmentFilter((r) => r.department);
  const { data: modes = {} } = useQuery({
    queryKey: ["admin-modes-latest"],
    // shortcut: reads the newest 1000 clock-ins, move to a per-user query when a tenant has hundreds of users
    queryFn: async () => { const res = await attendanceApi.getLatestWorkModes(); return res.modes; },
  });
  const act = (u: any) => <Dots l="User actions" items={[{ i: "user", l: "Open profile", on: () => nav(`/employees/${u.id}`) }, { i: "edit", l: "Edit employee", on: () => forms.open("user", u.id) }, ...(u.id === me ? [] : [{ i: "shield", l: ["active", "pending"].includes(u.status) ? "Deactivate" : "Activate", on: () => onStatus(u) }])]} />;
  const name = { h: "Name", v: (u: any) => `${loc(u)} ${u.email}`, c: (u: any) => <Person n={loc(u)} src={u.avatar_url} sub={u.email} /> }, status = { h: "Status", v: (u: any) => tx(cap(u.status)), c: (u: any) => <Pill l={cap(u.status)} /> };
  const clientName = (u: any) => (clientsOf[u.id] || []).map((c) => loc(c, "name")).join(", "), clientNames = [...new Set(clients.map(clientName).filter(Boolean))].sort();
  const stats: (Stat | false)[] = [{ l: "Internal users", v: staff.length, s: "All registered users", i: "users", t: "orange" }, { l: "Active users", v: staff.filter((u) => u.status === "active").length, s: "Enabled accounts", i: "checkcircle", t: "green" }, { l: "Departments", v: departments.length, s: "Configured departments", i: "building", t: "blue" }, f.clients && { l: "Client members", v: clients.length, s: "External accounts", i: "globe", t: "purple" }];
  const tabs: (Tab | false)[] = [{ k: "list", l: "Internal users", i: "users", n: staff.length }, f.clients && { k: "client-members", l: "Client members", i: "globe", n: clients.length }, { k: "shift", l: "Global Shift Settings", i: "clock" }];
  return (
    <div className="z1">
      <Head t="Users" s="Manage employees, client members, roles and access."><Btn l="Import CSV" i="upload" on={onImport} /><Btn l="New user" i="plus" c="primary" on={() => forms.open("user")} /></Head>
      <Stats items={stats.filter(Boolean) as Stat[]} />
      <div className="section-gap"><Tabs cur={tab} on={setTab} items={tabs.filter(Boolean) as Tab[]} />
        {tab === "list" && <Table key="u" name="users" loading={loading} ph="Search users, email or designation..." rows={staff} check={sel} onRow={(u) => nav(`/employees/${u.id}`)} act={act}
          filters={[deps, STATUS]}
          cols={[name, { h: "Designation", v: (u) => loc(u, "designation"), c: (u) => <div className="main-cell">{loc(u, "designation") || "—"}</div> }, { h: "Department", v: (u) => getDepartmentLabel(u.department, language) }, { h: "Location", v: () => "" /* not stored for users yet */ }, { h: "Working mode", v: (u) => tx(modeLabel(modes[u.id])) }, status]} />}
        {tab === "client-members" && <Table key="c" name="client_members" loading={loading} ph="Search users, email or designation..." rows={clients} check={csel} onRow={(u) => nav(`/employees/${u.id}`)} filters={[{ all: "All departments", opts: clientNames, f: clientName }, STATUS]}
          act={(u) => clientsOf[u.id]?.length ? <IconBtn l="View client" i="external" on={() => nav(`/clients?client=${clientsOf[u.id][0].id}`)} /> : null}
          cols={[name, { h: "Designation", v: () => tx("Client member"), c: () => <div className="main-cell">{tx("Client member")}</div> }, { h: "Client", v: clientName }, { h: "Location", v: (u) => [...new Set((clientsOf[u.id] || []).map((c) => c.contact_phone).filter(Boolean))].join(", ") /* the client form saves its location here */ }, { h: "Working mode", v: () => tx("External") }, status]} />}
      </div>
    </div>
  );
}

function isOvernightInZone(clockIn?: string | null, endIso?: string | null, tz = "Asia/Karachi"): boolean {
  if (!clockIn || !endIso) return false;
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return fmt.format(new Date(clockIn)) !== fmt.format(new Date(endIso));
  } catch {
    return false;
  }
}

export function AttendanceView({
  users,
  records,
  extensions = [],
  breaks = [],
  obligations = [],
  loading,
  fromDate,
  toDate,
  setDateRange,
  fullDayLeaveUserIds = [],
  onExport,
  onInspect,
  onEdit,
  canManage = false,
  canWaive,
  waivers,
  onWaive,
  stale,
}: {
  users: any[];
  records: any[];
  extensions?: AttendanceExtensionDto[];
  breaks?: AttendanceBreakSummaryDto[];
  obligations?: AttendanceObligationSummaryDto[];
  loading: boolean;
  fromDate: string;
  toDate: string;
  setDateRange: (from: string, to: string) => void;
  fullDayLeaveUserIds?: string[];
  onExport: (rows: any[]) => void;
  onInspect: (attendanceId: string) => void;
  onEdit: (r: any) => void;
  canManage?: boolean;
  canWaive: (r: any) => boolean;
  waivers: Record<string, any>;
  onWaive: (r: any) => void;
  stale: any[];
}) {
  const people = usePeople(), { getDepartmentLabel } = useDepartments(), { language } = useLanguage();
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const isSingleDay = fromDate === toDate;

  const breaksByAtt = new Map<string, number>();
  for (const b of breaks) {
    if (!b.start_at) continue;
    const secs = Math.max(0, Math.floor(((b.end_at ? Date.parse(b.end_at) : Date.now()) - Date.parse(b.start_at)) / 1000));
    breaksByAtt.set(b.attendance_id, (breaksByAtt.get(b.attendance_id) ?? 0) + secs);
  }

  const extCountByAtt = new Map<string, number>();
  for (const e of extensions) {
    extCountByAtt.set(e.attendance_id, (extCountByAtt.get(e.attendance_id) ?? 0) + 1);
  }

  const obsByAtt = new Map<string, { pending: number; missed: number }>();
  for (const o of obligations) {
    const cur = obsByAtt.get(o.attendance_id) ?? { pending: 0, missed: 0 };
    if (o.status === "PENDING_LOG") cur.pending += 1;
    if (o.status === "MISSED_LOG") cur.missed += 1;
    obsByAtt.set(o.attendance_id, cur);
  }

  // Group sessions by (user_id, date) so split shifts display cleanly with expand/inspect
  const groupMap = new Map<string, any[]>();
  for (const r of records) {
    const key = `${r.user_id}::${r.date}`;
    const arr = groupMap.get(key) ?? [];
    arr.push(r);
    groupMap.set(key, arr);
  }

  const groupedPresentRows = Array.from(groupMap.entries()).map(([groupKey, sessions]) => {
    const sorted = [...sessions].sort((a, b) => String(a.clock_in || "").localeCompare(String(b.clock_in || "")));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const tz = last.iana_timezone || first.iana_timezone || "Asia/Karachi";
    const totalGrossSecs = sorted.reduce((sum, s) => {
      if (!s.clock_in) return sum;
      const endIso = s.effective_end_at || s.clock_out;
      const endMs = endIso ? Date.parse(endIso) : Date.now();
      return sum + Math.max(0, Math.floor((endMs - Date.parse(s.clock_in)) / 1000));
    }, 0);
    const totalBreakSecs = sorted.reduce((sum, s) => sum + (breaksByAtt.get(s.id) ?? 0), 0);
    const totalNetSecs = Math.max(0, totalGrossSecs - totalBreakSecs);
    const hasOvernight = sorted.some((s) => isOvernightInZone(s.clock_in, s.effective_end_at || s.clock_out, s.iana_timezone || tz));
    const hasCorrected = sorted.some((s) => Boolean(s.original_clock_in || s.original_clock_out || s.correction_reason));
    const totalExts = sorted.reduce((sum, s) => sum + (extCountByAtt.get(s.id) ?? 0), 0);
    const pendingLogs = sorted.reduce((sum, s) => sum + (obsByAtt.get(s.id)?.pending ?? 0), 0);
    const missedLogs = sorted.reduce((sum, s) => sum + (obsByAtt.get(s.id)?.missed ?? 0), 0);
    const openBlock = sorted.find((s) => s.status === "ACTIVE" || s.status === "CLOSING" || !s.clock_out) ?? null;

    return {
      ...last,
      id: first.id,
      groupKey,
      sessions: sorted,
      primarySession: openBlock || last,
      firstClockIn: first.clock_in,
      lastEffectiveEnd: openBlock ? null : (last.effective_end_at || last.clock_out || null),
      tz,
      totalGrossSecs,
      totalBreakSecs,
      totalNetSecs,
      hasOvernight,
      hasCorrected,
      totalExts,
      pendingLogs,
      missedLogs,
      is_late: sorted.some((s) => s.is_late),
      minutes_late: Math.max(...sorted.map((s) => Number(s.minutes_late ?? 0))),
      status: openBlock ? openBlock.status : last.status,
      closure_reason: openBlock ? null : last.closure_reason,
    };
  });

  const seenSingleDayUsers = new Set(records.map((r) => r.user_id));
  const absentRows = isSingleDay
    ? users
        .filter((u) => !seenSingleDayUsers.has(u.id))
        .map((u) => ({
          id: "absent-" + u.id,
          groupKey: `absent::${u.id}`,
          user_id: u.id,
          users: u,
          date: fromDate,
          clock_in: null,
          clock_out: null,
          sessions: [],
          primarySession: null,
          firstClockIn: null,
          lastEffectiveEnd: null,
          tz: "Asia/Karachi",
          totalGrossSecs: 0,
          totalBreakSecs: 0,
          totalNetSecs: 0,
          hasOvernight: false,
          hasCorrected: false,
          totalExts: 0,
          pendingLogs: 0,
          missedLogs: 0,
        }))
    : [];

  const rows = [...groupedPresentRows, ...absentRows];

  const status = (r: any) => {
    if (!r.firstClockIn) return fullDayLeaveUserIds.includes(r.user_id) ? "On Leave" : "Absent";
    if (r.status === "CLOSING") return "Wrap-up";
    if (r.status === "ACTIVE") return "Active";
    return r.is_late ? "Late" : "Present";
  };

  const count = (...k: string[]) => rows.filter((r) => k.includes(status(r))).length;
  const who = (r: any) => loc(people.by.get(r.user_id)) || r.users?.full_name;
  const dep = (r: any) => getDepartmentLabel(r.users?.department, language);

  const toggleExpand = (groupKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const applyPreset = (daysBack: number) => {
    const todayStr = getPKTDateString();
    if (daysBack === 0) {
      setDateRange(todayStr, todayStr);
      return;
    }
    const [y, m, d] = todayStr.split("-").map(Number);
    const start = new Date(Date.UTC(y, m - 1, d - daysBack));
    setDateRange(start.toISOString().slice(0, 10), todayStr);
  };

  const openDetailOrInfo = (r?: any) => {
    if (r?.primarySession?.id) onInspect(r.primarySession.id);
    else toast.info(tx("There is no recorded session to inspect for this row."));
  };

  return (
    <div className="z1">
      <Head t="Attendance" s="Review attendance sessions, split blocks, breaks, and audited corrections.">
        <Btn l="Export attendance" i="download" on={() => onExport(records)} />
        {canManage && (
          <Btn
            l="Attendance correction"
            i="plus"
            c="primary"
            on={() => {
              const first = records.find((r) => r.clock_in);
              if (first) onEdit(first);
              else toast.info(tx("There is no clock-in to correct in the selected date range."));
            }}
          />
        )}
      </Head>

      <Stats
        mini
        items={[
          { l: isSingleDay ? "Expected" : "Employee-days", v: rows.length, s: isSingleDay ? "Active workforce" : `${fromDate} → ${toDate}`, i: "users", t: "blue" },
          { l: "Present / Active", v: count("Present", "Active", "Late", "Wrap-up"), s: `${records.length} total session${records.length === 1 ? "" : "s"}`, i: "checkcircle", t: "green" },
          { l: "Split / Overnight", v: groupedPresentRows.filter((r) => r.sessions.length > 1 || r.hasOvernight).length, s: "Multi-block or overnight", i: "clock", t: "blue" },
          { l: "Auto-closed / Admin", v: records.filter((r) => ["AUTO_CUTOFF", "ADMIN_TERMINATION", "EXCEPTION_CLOSURE"].includes(r.closure_reason)).length, s: "System or admin closures", i: "shield", t: "orange" },
          { l: isSingleDay ? "Absent / Late" : "Late / Missed logs", v: isSingleDay ? count("Absent", "Late") : groupedPresentRows.filter((r) => r.is_late || r.missedLogs > 0).length, s: "Requires review", i: "alert", t: "red" },
        ]}
      />

      {stale.length > 0 && (
        <div className="alert-box section-gap">
          <I n="alert" />
          <div>
            <strong>{tx("Open sessions from earlier days")}</strong>
            {stale.map((s) => (
              <p key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span>
                  {who(s)}: clocked in {toArabicDigits(s.date)} at {formatTimeInZone12h(s.clock_in, s.iana_timezone || "Asia/Karachi")} ({s.status === "CLOSING" ? "Wrap-up" : "Active"})
                </span>
                <button type="button" className="link" onClick={() => onInspect(s.id)}>
                  Inspect / End Early →
                </button>
              </p>
            ))}
          </div>
        </div>
      )}

      <div className="section-gap">
        <Table
          onExport={() => onExport(records)}
          loading={loading}
          name="attendance"
          ph="Search employee, department, or notes..."
          rows={rows}
          onRow={(r) => {
            if (r.sessions?.length > 1) toggleExpand(r.groupKey);
            else openDetailOrInfo(r);
          }}
          filters={[
            { all: "All statuses", opts: ["Active", "Wrap-up", "Present", "Late", "Absent", "On Leave"], f: status },
            { all: "All working modes", opts: ["On-site", "Remote"], f: (r) => modeLabel(r.work_mode) },
          ]}
          end={
            <div className="flex" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="btn sm" onClick={() => applyPreset(0)}>Today</button>
              <button type="button" className="btn sm" onClick={() => applyPreset(6)}>7d</button>
              <button type="button" className="btn sm" onClick={() => applyPreset(29)}>30d</button>
              <input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  if (!nextFrom) return;
                  setDateRange(nextFrom, nextFrom > toDate ? nextFrom : toDate);
                }}
              />
              <span style={{ fontSize: 11, color: "#707076" }}>to</span>
              <input
                type="date"
                aria-label="To date"
                value={toDate}
                min={fromDate}
                onChange={(e) => {
                  const nextTo = e.target.value;
                  if (!nextTo) return;
                  setDateRange(fromDate > nextTo ? nextTo : fromDate, nextTo);
                }}
              />
            </div>
          }
          act={(r) =>
            r.primarySession ? (
              <div className="action-row" onClick={(e) => e.stopPropagation()}>
                {r.sessions.length > 1 && (
                  <Btn
                    c="sm"
                    l={expandedKeys.has(r.groupKey) ? "Hide splits" : `${r.sessions.length} splits`}
                    on={() => toggleExpand(r.groupKey)}
                  />
                )}
                <IconBtn l="Inspect session detail" i="list" on={() => onInspect(r.primarySession.id)} />
                {canManage && (
                  <IconBtn l="Correct attendance" i="edit" on={() => onEdit(r.primarySession)} />
                )}
                {canWaive(r.primarySession) && (
                  <Btn
                    c="sm"
                    l={waivers[r.primarySession.id] ? "Unwaive" : "Waive"}
                    on={() => onWaive(r.primarySession)}
                  />
                )}
              </div>
            ) : null
          }
          cols={[
            {
              h: "Employee",
              v: (r) => `${who(r)} ${dep(r)} ${r.date}`,
              c: (r) => (
                <div>
                  <Person
                    n={who(r)}
                    src={people.by.get(r.user_id)?.avatar_url}
                    sub={
                      <>
                        {dep(r)}
                        {!isSingleDay && ` · ${r.date}`}
                        {r.sessions.length > 1 && ` · ${r.sessions.length} split sessions`}
                        {r.hasOvernight && " · Overnight"}
                        {r.totalBreakSecs > 0 && ` · Break ${formatCompactDuration(r.totalBreakSecs)}`}
                      </>
                    }
                  />
                  {r.sessions.length > 1 && expandedKeys.has(r.groupKey) && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        marginTop: 8,
                        padding: "8px 10px",
                        borderRadius: 8,
                        background: "#f7f7f9",
                        border: "1px solid #e6e6e9",
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      {r.sessions.map((s: any, idx: number) => {
                        const sTz = s.iana_timezone || r.tz;
                        const sEnd = s.effective_end_at || s.clock_out;
                        const sReason = formatSessionEndReason(s.closure_reason, s.status);
                        return (
                          <div
                            key={s.id}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              fontSize: 11.5,
                              flexWrap: "wrap",
                            }}
                          >
                            <span>
                              <strong>Session {idx + 1}:</strong>{" "}
                              {formatTimeInZone12h(s.clock_in, sTz)} –{" "}
                              {sEnd ? formatTimeInZone12h(sEnd, sTz) : "Active"}{" "}
                              <span style={{ color: "#707076" }}>({sReason.label})</span>
                            </span>
                            <span style={{ display: "inline-flex", gap: 6 }}>
                              <button type="button" className="link" onClick={() => onInspect(s.id)}>
                                Detail
                              </button>
                              {canManage && (
                                <button type="button" className="link" onClick={() => onEdit(s)}>
                                  Correct
                                </button>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ),
            },
            {
              h: "Mode",
              v: (r) => tx(modeLabel(r.work_mode)),
              c: (r) =>
                r.work_mode ? (
                  <span className="flex">
                    <I n={r.work_mode === "remote" ? "home" : "building"} />
                    {tx(modeLabel(r.work_mode))}
                  </span>
                ) : (
                  "—"
                ),
            },
            {
              h: "Clock in",
              v: (r) => (r.firstClockIn ? formatTimeInZone12h(r.firstClockIn, r.tz) : "—"),
            },
            {
              h: "Effective end",
              v: (r) =>
                r.firstClockIn
                  ? r.lastEffectiveEnd
                    ? formatTimeInZone12h(r.lastEffectiveEnd, r.tz)
                    : r.status === "CLOSING"
                    ? "Wrap-up"
                    : "Active"
                  : "—",
            },
            {
              h: "Net hours",
              v: (r) => r.totalNetSecs,
              c: (r) => (r.firstClockIn ? formatCompactDuration(r.totalNetSecs) : "—"),
            },
            {
              h: "Status & Closure",
              v: (r) => `${status(r)} ${r.closure_reason || ""}`,
              c: (r) => {
                const st = status(r);
                const endReason = r.firstClockIn
                  ? formatSessionEndReason(r.closure_reason, r.status)
                  : null;
                return (
                  <span className="flex" style={{ flexWrap: "wrap", gap: 4 }}>
                    <Pill
                      t={st === "Late" || st === "Wrap-up" ? "amber" : st === "Active" ? "green" : undefined}
                      l={st === "Late" ? tx("Late · {{n}}m", { n: r.minutes_late ?? 0 }) : st}
                    />
                    {endReason && r.closure_reason && r.closure_reason !== "EXPLICIT_CLOCK_OUT" && (
                      <Pill
                        t={endReason.tone === "negative" ? "red" : "amber"}
                        l={endReason.label}
                      />
                    )}
                    {r.hasOvernight && <Pill t="blue" l="Overnight" />}
                    {r.hasCorrected && <Pill t="blue" l="Corrected" />}
                    {r.totalExts > 0 && <Pill t="blue" l={`Extended (${r.totalExts})`} />}
                    {r.missedLogs > 0 && <Pill t="red" l={`${r.missedLogs} missed`} />}
                    {r.primarySession && waivers[r.primarySession.id] && (
                      <span
                        title={[
                          i18n.t(`attendance:waive.reasons.${waivers[r.primarySession.id].reason}` as any, {
                            defaultValue: cap(waivers[r.primarySession.id].reason),
                          }),
                          waivers[r.primarySession.id].waiver?.full_name,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      >
                        <Pill l="Waived" t="blue" />
                      </span>
                    )}
                  </span>
                );
              },
            },
          ]}
        />
      </div>
    </div>
  );
}

export function LogsView({ rows, loading, date, setDate, deadline, tab, setTab, onNames, onEdit, onView, viewSelect, viewList, onFlag, onLock, onDelete, isLate, onExport, sel }: { rows: any[]; loading: boolean; date: string; setDate: (d: string) => void; /** When the row's day counts as missed, in ms. */ deadline: (userId: string) => number | null; tab: string; setTab: (t: string) => void; onNames: (k: "missed" | "added" | "late") => void; onEdit: (l: any) => void; onView: (l: any) => void; viewSelect: ReactNode; /** Replaces the table for drafts, removed and reviewed logs. */ viewList: ReactNode; onFlag: (l: any) => void; onLock: (l: any) => void; onDelete: (id: string) => void; isLate: (l: any) => boolean; onExport: (rows: any[]) => void; sel: Sel }) {
  const nav = useNavigate(), forms = useForms(), people = usePeople(), [open, setOpen] = useState<string | null>(null), { getDepartmentLabel } = useDepartments(), { language } = useLanguage(), today = getPKTDateString(), rules = tab === "rules";
  const u = (r: any) => people.by.get(r.userId), who = (r: any) => loc(u(r)) || r.name, deps = useDepartmentFilter((r) => u(r)?.department);
  const due = (r: any) => date > today || (date === today && Date.now() < (deadline(r.userId) ?? Infinity));
  const status = (r: any) => (r.logStatus === "on_leave" ? "On Leave" : r.logStatus === "none" ? "Day off" : r.logCount && r.unloggedHours <= 0 ? "Complete" : r.logCount ? "Partial" : due(r) ? "Due later" : "Missed");
  const list = rows.map((r) => ({ ...r, id: r.userId })), count = (k: string) => list.filter((r) => status(r) === k).length, day = list.find((r) => r.id === open);
  const entries = (r: any) => <div>
    {r.logs.length ? r.logs.map((l: any) => <div key={l.id} className="list-row"><input type="checkbox" aria-label={tx("Select entry")} checked={sel.ids.has(l.id)} onChange={() => { const s = new Set(sel.ids); if (!s.delete(l.id)) s.add(l.id); sel.set(s); }} /><div className="ico-box orange"><I n="file" /></div>
      <div className="grow"><h4>{loc(l.projects, "name") || "—"} · {tx(cap(l.category))} · {hrs(Number(l.hours))}{l.is_overtime && ` · ${tx("Overtime")}`}</h4><small>{stripHtml(loc(l, "description"))}{l.submitted_at && ` · ${tx("Submitted {{t}}", { t: hm(l.submitted_at) })}`}{l.admin_comment && ` · ${tx("Admin")}: ${loc(l, "admin_comment")}`}</small></div>
      {isLate(l) && <Pill l="Late" />}{l.admin_flagged && <Pill l="Flagged" />}{l.is_locked && <Pill l="Locked" t="blue" />}{l.approval_status === "PENDING" && <Pill l="Pending approval" />}
      <Dots l="Entry actions" items={[{ i: "eye", l: "Details and history", on: () => { setOpen(null); onView(l); } }, { i: "edit", l: "Edit log", on: () => onEdit(l) }, { i: "flag", l: l.admin_flagged ? "Remove flag" : "Flag", on: () => onFlag(l) }, { i: "lock", l: l.is_locked ? "Unlock" : "Lock", on: () => onLock(l) }, { i: "trash", l: "Delete log", on: () => onDelete(l.id), danger: true }]} /></div>) : <span className="muted">{tx("No logs for this day.")}</span>}
    {sel.ids.size > 0 && <Btn l={tx("Delete {{n}} selected", { n: sel.ids.size })} i="trash" c="sm danger" on={sel.del} />}</div>;
  return (
    <div className="z1">
      <Head t="Employee Daily Logs" s="Monitor time submissions, project activity and compliance."><Btn l={rules ? "Back to logs" : "Log settings"} i={rules ? "left" : "settings"} on={() => setTab(rules ? "logs" : "rules")} /><Btn l="Add work log" i="plus" c="primary" on={() => forms.open("log")} /></Head>
      {!rules && viewList && <div className="section-gap"><div className="flex" style={{ marginBottom: 12 }}>{viewSelect}<input className="select" type="date" aria-label={tx("Log date")} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></div>{viewList}</div>}
      {!rules && !viewList && <>
        <Stats mini items={[{ l: "Expected logs", v: list.filter((r) => !["On Leave", "Day off"].includes(status(r))).length, s: "Working day", i: "users", t: "blue" }, { l: "Complete", v: count("Complete"), s: "All expected hours", i: "checkcircle", t: "green", on: () => onNames("added") }, { l: "Partial", v: count("Partial"), s: "Hours outstanding", i: "clock", t: "orange", on: () => onNames("added") }, { l: "Due later", v: count("Due later"), s: "Deadline not passed", i: "calendar", t: "blue", on: () => onNames("missed") }, { l: "Missed", v: count("Missed"), s: "After submission deadline", i: "alert", t: "red", on: () => onNames("missed") }]} />
        <div className="notice section-gap"><I n="info" />{tx("Logs due today are not counted as missed until the submission deadline. Approved leave is excluded from expected compliance.")}</div>
        <div className="section-gap"><Table onExport={onExport} loading={loading} name="logs" ph="Search daily logs..." rows={list} onRow={(r) => setOpen(r.id)}
          filters={[{ all: "All statuses", opts: ["Complete", "Partial", "Due later", "Missed", "On Leave"], f: status }, deps]}
          end={<>{viewSelect}<input type="date" aria-label={tx("Log date")} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></>}
          act={(r) => <Dots l="View log entries" items={[{ i: "list", l: "View log entries", on: () => setOpen(r.id) }, { i: "user", l: "Open profile", on: () => nav(`/employees/${r.userId}`) }]} />}
          cols={[
            { h: "Employee", v: (r) => `${who(r)} ${r.logs.map((l: any) => stripHtml(l.description)).join(" ")}`, c: (r) => <Person n={who(r)} src={u(r)?.avatar_url} sub={getDepartmentLabel(u(r)?.department, language)} /> },
            { h: "Date", v: () => date }, { h: "Expected", v: (r) => r.shiftHours, c: (r) => hrs(r.shiftHours) }, { h: "Logged", v: (r) => r.loggedHours, c: (r) => <strong>{hrs(r.loggedHours)}{r.overtimeHours > 0 && <small> +{hrs(r.overtimeHours)}</small>}</strong> },
            { h: "Entries", v: (r) => r.logCount, c: (r) => <button type="button" className="link">{tx(r.logCount === 1 ? "{{n}} entry" : "{{n}} entries", { n: r.logCount })} <I n="right" sm /></button> },
            { h: "Completion", v: (r) => pc(r.loggedHours, r.shiftHours), c: (r) => <div style={{ minWidth: 88, maxWidth: 120 }}><PBar v={pc(r.loggedHours, r.shiftHours)} t={r.unloggedHours > 0 ? "" : "green"} /></div> },
            { h: "Status", v: (r) => tx(status(r)), c: (r) => <span className="flex" title={r.leaveName || undefined}><Pill l={status(r)} t={status(r) === "On Leave" ? "" : undefined} />{r.logs.some(isLate) && <Pill l="Late" />}{r.hasFlaggedLog && <Pill l="Flagged" />}</span> },
          ]} /></div>
        {day && <Drawer t="Daily work log" onClose={() => setOpen(null)} foot={<><Btn l="Close" on={() => setOpen(null)} /><Btn l="Add entry" i="plus" c="primary" on={() => { setOpen(null); forms.open("log", day.id, date); }} /></>}>
          <div className="drawer-overview"><Avt n={who(day)} src={u(day)?.avatar_url} s="lg" /><div className="grow"><h3>{who(day)}</h3><small>{getDepartmentLabel(u(day)?.department, language)} · {num(date)}</small></div><Pill l={status(day)} t={status(day) === "On Leave" ? "" : undefined} /></div>
          <div className="time-summary section-gap">{([["Expected", day.shiftHours], ["Logged", day.loggedHours], ["Outstanding", Math.max(0, day.unloggedHours)]] as const).map(([l, h]) => <div key={l} className="box"><small>{tx(l)}</small><strong>{hrs(h)}</strong></div>)}</div>
          <h3 style={{ margin: "19px 0 8px" }}>{tx("Work entries")}</h3>{entries(day)}</Drawer>}</>}
    </div>
  );
}
