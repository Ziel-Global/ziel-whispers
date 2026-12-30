// Users, attendance and daily logs of the admin portal. The pages keep their data and actions; these only draw them.
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { attendanceApi } from "@/lib/api/attendance";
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

export function AttendanceView({ users, records, loading, date, setDate, onExport, onEdit, canWaive, waivers, onWaive, stale }: { users: any[]; records: any[]; loading: boolean; date: string; setDate: (d: string) => void; onExport: (rows: any[]) => void; onEdit: (r: any) => void; canWaive: (r: any) => boolean; waivers: Record<string, any>; onWaive: (r: any) => void; stale: any[] }) {
  const people = usePeople(), f = useTenantFeatures(), { getDepartmentLabel } = useDepartments(), { language } = useLanguage();
  const { data: leave = [] } = useQuery({
    queryKey: ["admin-full-leaves", date],
    queryFn: async () => { const res = await attendanceApi.getAdminDay(date); return res.fullDayLeaveUserIds; },
    enabled: f.leave && !!date,
  });
  const seen = new Set(records.map((r) => r.user_id)), rows = [...records, ...users.filter((u) => !seen.has(u.id)).map((u) => ({ id: "absent-" + u.id, user_id: u.id, users: u, date, clock_in: null, clock_out: null }))];
  const status = (r: any) => (r.clock_in ? (r.is_late ? "Late" : "Present") : leave.includes(r.user_id) ? "On Leave" : "Absent"), here = new Map<string, any>(rows.map((r) => [r.user_id, r])), count = (...k: string[]) => [...here.values()].filter((r) => k.includes(status(r))).length;
  const worked = (r: any) => (r.clock_in ? Math.max(0, ((r.clock_out ? +new Date(r.clock_out) : Date.now()) - +new Date(r.clock_in)) / 36e5) : 0), who = (r: any) => loc(people.by.get(r.user_id)) || r.users?.full_name, dep = (r: any) => getDepartmentLabel(r.users?.department, language);
  const correct = (r?: any) => (r?.clock_in ? onEdit(r) : toast.info(tx("There is no clock-in to correct for this day.")));
  return (
    <div className="z1">
      <Head t="Attendance" s="Review daily attendance, working patterns and exceptions."><Btn l="Export attendance" i="download" on={() => onExport(rows)} /><Btn l="Attendance correction" i="plus" c="primary" on={() => correct(records.find((r) => r.clock_in))} /></Head>
      <Stats mini items={[{ l: "Expected", v: here.size, s: "Active workforce", i: "users", t: "blue" }, { l: "Present", v: count("Present", "Late"), s: "Clocked in", i: "checkcircle", t: "green" }, { l: "Remote", v: [...here.values()].filter((r) => r.clock_in && r.work_mode === "remote").length, s: "Working remotely", i: "home", t: "blue" }, { l: "On leave", v: count("On Leave"), s: "Approved leave", i: "calendar", t: "orange" }, { l: "Absent / Late", v: count("Absent", "Late"), s: "Requires review", i: "alert", t: "red" }]} />
      {stale.length > 0 && <div className="alert-box section-gap"><I n="alert" /><div><strong>{tx("Open sessions from earlier days")}</strong>{stale.map((s) => <p key={s.id}>{tx("{{name}}: clocked in {{date}} at {{time}}, no clock out", { name: who(s), date: toArabicDigits(s.date), time: hm(s.clock_in) })}</p>)}</div></div>}
      <div className="section-gap"><Table onExport={onExport} loading={loading} name="attendance" ph="Search records..." rows={rows} onRow={correct} filters={[{ all: "All statuses", opts: ["Present", "Late", "Absent", "On Leave"], f: status }, { all: "All working modes", opts: ["On-site", "Remote"], f: (r) => modeLabel(r.work_mode) }]}
        end={<input type="date" aria-label={tx("Attendance date")} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />}
        act={(r) => (r.clock_in ? <div className="action-row"><IconBtn l="Correct attendance" i="edit" on={() => onEdit(r)} />{canWaive(r) && <Btn c="sm" l={waivers[r.id] ? "Unwaive" : "Waive"} on={() => onWaive(r)} />}</div> : null)}
        cols={[
          { h: "Employee", v: (r) => `${who(r)} ${dep(r)}`, c: (r) => <Person n={who(r)} src={people.by.get(r.user_id)?.avatar_url} sub={<>{dep(r)}{r.notes && ` · ${loc(r, "notes")}`}{r.auto_clocked_out && ` · ${tx("Clocked out automatically")}`}</>} /> },
          { h: "Mode", v: (r) => tx(modeLabel(r.work_mode)), c: (r) => (r.work_mode ? <span className="flex"><I n={r.work_mode === "remote" ? "home" : "building"} />{tx(modeLabel(r.work_mode))}</span> : "—") },
          { h: "Clock in", v: (r) => hm(r.clock_in) }, { h: "Clock out", v: (r) => hm(r.clock_out) }, { h: "Hours", v: worked, c: (r) => hrs(worked(r)) },
          { h: "Status", v: (r) => tx(status(r)), c: (r) => <span className="flex"><Pill t={status(r) === "Late" ? "amber" : undefined} l={status(r) === "Late" ? tx("Late · {{n}}m", { n: r.minutes_late ?? 0 }) : status(r)} />{waivers[r.id] && <span title={[i18n.t(`attendance:waive.reasons.${waivers[r.id].reason}` as any, { defaultValue: cap(waivers[r.id].reason) }), waivers[r.id].waiver?.full_name].filter(Boolean).join(" · ")}><Pill l="Waived" t="blue" /></span>}</span> },
        ]} /></div>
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
