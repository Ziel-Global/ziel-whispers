// Leave management of the admin portal: requests, remote work, balances, calendar and late deductions.
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDepartments } from "@/hooks/useDepartments";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import type { useLeaveAdminData } from "@/hooks/useLeaveAdminData";
import { isWorkforceMember } from "@/lib/constants";
import { formatDate, toArabicDigits } from "@/lib/formatters";
import { getLeaveTypeName, getLeaveYearOptions, getLeaveYearRange } from "@/lib/utils";
import { Avt, Btn, Card, Drawer, Head, I, IconBtn, Menu, Person, Pill, Stats, Table, Tabs, cap, loc, num, tx, type Col, type Filter } from "./kit";
import { fetchAll, usePeople } from "./useAdminData";

export const LEAVE_TABS = [{ k: "requests", l: "Leave requests", i: "calendar" }, { k: "wfh", l: "Remote requests", i: "monitor" }, { k: "calendar", l: "Calendar", i: "calendar" }, { k: "balances", l: "Leave balances", i: "clock" }, { k: "late", l: "Late deductions", i: "clock" }, { k: "settings", l: "Leave settings", i: "settings" }];
const STATUS: Filter = { all: "All statuses", opts: [["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"]], f: (r) => r.status };
export const YearSelect = ({ value, on }: { value: number; on: (y: number) => void }) => <select className="select" aria-label={tx("Leave year")} value={value} onChange={(e) => on(Number(e.target.value))}>{getLeaveYearOptions().map((y) => <option key={y.startYear} value={y.startYear}>{toArabicDigits(y.label)}</option>)}</select>;

export function LeaveView({ d, tab, setTab }: { d: ReturnType<typeof useLeaveAdminData>; tab: string; setTab: (t: string) => void }) {
  const nav = useNavigate(), people = usePeople(), [open, setOpen] = useState<string | null>(null), { departments, getDepartmentLabel } = useDepartments(), { language } = useLanguage(), today = getPKTDateString(), month = today.slice(0, 7);
  const all: any[] = [...d.requests, ...d.wfhRequests], remote: any[] = d.wfhRequests, person = (id: string) => people.by.get(id), dep = (id: string) => getDepartmentLabel(person(id)?.department, language), type = (r: any) => (r.leave_types ? tx(getLeaveTypeName(r)) : tx("Remote work"));
  const year = getLeaveYearRange(Number(d.selectedYear)), requests = (d.requests as any[]).filter((r) => r.start_date >= year.start && r.start_date <= year.end && (!d.submittedDate || r.created_at?.startsWith(d.submittedDate))).sort((a, b) => (a.start_date < b.start_date ? 1 : -1));
  const who: Col = { h: "Employee", v: (r) => `${loc(person(r.user_id)) || r.users?.full_name} ${dep(r.user_id)}`, c: (r) => <Person n={loc(person(r.user_id)) || r.users?.full_name} src={person(r.user_id)?.avatar_url} sub={dep(r.user_id)} /> };
  const cols = (kind: "leave" | "remote"): Col[] => [who, ...(kind === "leave" ? [{ h: "Leave type", v: (r: any) => (r.hours && r.start_time ? tx("Hourly leave · {{a}}–{{b}}", { a: toArabicDigits(r.start_time.slice(0, 5)), b: toArabicDigits((r.end_time || "").slice(0, 5)) }) : type(r)) }] : []),
    { h: "From", v: (r) => r.start_date }, { h: "To", v: (r) => r.end_date }, { h: "Days", v: (r) => (r.hours ? tx("{{n}} hrs", { n: Number(r.hours) }) : String(r.days_count ?? 0)) }, { h: "Status", v: (r) => tx(cap(r.status)), c: (r) => <Pill l={cap(r.status)} /> },
    { h: "Reason", v: (r) => loc(r, "reason"), c: (r) => <><div className="main-cell" style={{ fontWeight: 400, maxWidth: 190 }} title={loc(r, "reason")}>{loc(r, "reason") || "—"}</div>{r.admin_comment && <div className="cell-sub" title={loc(r, "admin_comment")}>{tx("Admin")}: {loc(r, "admin_comment")}</div>}{kind === "remote" && r.reviewed_at && <div className="cell-sub">{tx("Reviewed {{d}} by {{name}}", { d: toArabicDigits(r.reviewed_at.slice(0, 10)), name: r.reviewer?.full_name || tx("Admin") })}</div>}</> }];
  const show = (r: any) => setOpen(r.id), review = (r: any) => <Btn l="Review" i="eye" c="sm" on={() => show(r)} />;
  const field = (l: string, v: any, long = false) => <div className={`field ${long ? "full" : ""}`}><label>{tx(l)}</label>{long ? <textarea readOnly aria-label={tx(l)} value={String(v || "—")} /> : <input readOnly aria-label={tx(l)} value={String(num(v || "—"))} />}</div>;
  const drawer = (list: any[], kind: "leave" | "remote") => {
    const r = list.find((x) => x.id === open), more = all.filter((h) => r && h.user_id === r.user_id && h.id !== r.id);
    const decide = (k: "approve" | "reject") => () => (kind === "leave" ? d.setActionModal({ type: k, request: r }) : d.handleWfhAction(r.id, k, r.user_id));
    return r && <Drawer t={kind === "leave" ? "Leave request" : "Remote request"} s="Review and record a decision." onClose={() => setOpen(null)}
      foot={<>{kind === "remote" && <><Btn l="Delete" i="trash" c="danger" on={() => d.setWfhDeleteId(r.id)} /><span className="spacer" /></>}<Btn l="Close" on={() => setOpen(null)} />{r.status === "pending" && <><Btn l="Reject" i="close" c="danger" on={decide("reject")} /><Btn l="Approve" i="check" c="primary" on={decide("approve")} /></>}</>}>
      <div className="drawer-overview"><Avt n={loc(person(r.user_id)) || r.users?.full_name} src={person(r.user_id)?.avatar_url} s="lg" /><div className="grow"><h3>{loc(person(r.user_id)) || r.users?.full_name}</h3><small>{dep(r.user_id)}</small></div><Btn l="Open profile" i="user" c="sm" on={() => nav(`/employees/${r.user_id}`)} /><Pill l={cap(r.status)} /></div>
      <div className="form-grid section-gap">{field("Leave type", type(r))}{field("Duration", r.hours ? tx("{{n}} hrs", { n: Number(r.hours) }) + (r.start_time ? ` · ${r.start_time.slice(0, 5)}–${(r.end_time || "").slice(0, 5)}` : "") : tx("{{n}} days", { n: r.days_count ?? 0 }))}{field("From", r.start_date)}{field("To", r.end_date)}{field("Reason", loc(r, "reason"), true)}{r.admin_comment && field("Review note", loc(r, "admin_comment"), true)}{r.created_at && field("Submitted", r.created_at.slice(0, 10))}</div>
      <h3 style={{ margin: "19px 0 8px" }}>{tx("Earlier requests")}</h3>
      {more.length ? more.map((h) => <div key={h.id} className="list-row"><div className="ico-box"><I n="calendar" /></div><div className="grow"><h4>{type(h)} · {num(h.start_date)} – {num(h.end_date)}</h4><small>{loc(h, "reason") || tx("No reason")}</small></div><Pill l={cap(h.status)} /></div>) : <span className="muted">{tx("No other requests")}</span>}
    </Drawer>;
  };
  const n = (l: any[], s: string) => l.filter((r) => r.status === s).length, thisMonth = (r: any) => r.start_date?.slice(0, 7) === month;
  const staff = people.list.filter((u: any) => u.status === "active" && isWorkforceMember(u)).sort((a: any, b: any) => loc(a).localeCompare(loc(b)));
  return (
    <div className="z1">
      <Head t="Leave Management" s="Manage approvals, balances, remote working and leave policies."><Btn l="Leave balances" i="users" on={() => setTab("balances")} /><Menu cls="btn primary" items={staff.map((u: any) => ({ i: "user", l: loc(u), on: () => nav(`/employees/${u.id}?tab=access-controls`) }))}><I n="plus" />{tx("New request")}</Menu></Head>
      <Stats items={[{ l: "Pending requests", v: n(all, "pending"), s: "Awaiting a decision", i: "calendar", t: "orange", on: () => setTab(n(d.requests, "pending") || !n(remote, "pending") ? "requests" : "wfh") }, { l: "On leave today", v: d.summaryStats.employeesOnLeaveToday, s: "Approved leave", i: "users", t: "blue" }, { l: "Approved this month", v: all.filter((r) => r.status === "approved" && thisMonth(r)).length, s: "Leave and remote requests", i: "checkcircle", t: "green" }, { l: "Remote requests", v: remote.filter(thisMonth).length, s: "This month", i: "home", t: "purple" }]} />
      <div className="section-gap"><Tabs cur={tab} on={setTab} items={LEAVE_TABS} />
        {tab === "requests" && <Table key="l" name="leave_requests" ph="Search records..." rows={requests} check={{ ids: d.selectedLeaveIds, set: d.setSelectedLeaveIds, del: () => d.setBulkDeleteLeaveOpen(true) }} cols={cols("leave")} onRow={show} act={review} filters={[STATUS, { all: "All types", opts: [...new Set((d.requests as any[]).map((r) => r.leave_types?.name).filter(Boolean))] as string[], f: (r) => r.leave_types?.name }]}
          tools={<><YearSelect value={Number(d.selectedYear)} on={d.setSelectedYear} /><input type="date" aria-label={tx("Submitted date")} title={tx("Submitted date")} value={d.submittedDate} onChange={(e) => d.setSubmittedDate(e.target.value)} /></>} />}
        {tab === "wfh" && <Table key="w" name="remote_requests" ph="Search records..." rows={remote} check={{ ids: d.selectedWfhIds, set: d.setSelectedWfhIds, del: () => d.setBulkDeleteWfhOpen(true) }} cols={cols("remote")} onRow={show} act={review} filters={[STATUS]}
          foot={<span className="page-info">{tx("Approved {{a}} · Rejected {{b}} · Remote today {{c}}", { a: n(remote, "approved"), b: n(remote, "rejected"), c: remote.filter((r) => r.status === "approved" && r.start_date <= today && r.end_date >= today).length })}</span>} />}
        {tab === "requests" && drawer(requests, "leave")}{tab === "wfh" && drawer(remote, "remote")}
        {tab === "balances" && <Table key="b" name="leave_balances" ph="Search records..." rows={d.employeeBalanceData} tools={<YearSelect value={Number(d.selectedYear)} on={d.setSelectedYear} />} filters={[{ all: "All departments", opts: departments.map((x) => [x.name, getDepartmentLabel(x.name, language)] as [string, string]), f: (r) => person(r.id)?.department }]}
          cols={[{ h: "Employee", v: (r) => loc(person(r.id)) || r.name, c: (r) => <Person n={loc(person(r.id)) || r.name} src={person(r.id)?.avatar_url} sub={dep(r.id)} /> }, { h: "Entitlement", v: (r) => r.total }, { h: "Used days", v: (r) => r.used, c: (r) => num(r.used) }, { h: "Remaining", v: (r) => r.remaining, c: (r) => <Pill l={tx("{{n}} days", { n: r.remaining })} t={r.remaining > 0 ? "green" : "red"} dot={false} /> }]} />}
      </div>
    </div>
  );
}

export function LeaveCalendarView({ month, setMonth, requests, remote, onDay }: { month: Date; setMonth: (d: Date) => void; requests: any[]; remote: any[]; onDay: (date: string, leaves: any[]) => void }) {
  const people = usePeople(), today = getPKTDateString(), y = month.getFullYear(), m = month.getMonth(), pad = (new Date(y, m, 1).getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate();
  const live = [...requests, ...remote.map((r) => ({ ...r, remote: true, leave_types: { name: "Remote work" } }))].filter((r) => ["approved", "pending"].includes(r.status));
  const first = (r: any) => (loc(people.by.get(r.user_id)) || r.users?.full_name || "").split(" ")[0];
  return (
    <div className="z1"><Card t="Leave calendar" s="Approved and pending leave by day" a={<Btn l="Today" i="calendar" c="sm" on={() => setMonth(new Date(today + "T00:00:00"))} />}>
      <div className="between" style={{ marginBottom: 14 }}><div className="flex"><IconBtn l="Previous month" i="left" on={() => setMonth(new Date(y, m - 1, 1))} /><strong>{formatDate(month, "MMMM yyyy")}</strong><IconBtn l="Next month" i="right" on={() => setMonth(new Date(y, m + 1, 1))} /></div>
        <div className="legend"><span><i className="legend-dot" style={{ background: "#777b7a" }} />{tx("Leave")}</span><span><i className="legend-dot" style={{ background: "#898991" }} />{tx("Remote")}</span></div></div>
      <div style={{ overflowX: "auto" }}><div className="calendar">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="cal-weekday">{tx(d)}</div>)}
        {Array.from({ length: Math.ceil((pad + n) / 7) * 7 }, (_, i) => {
          const k = i - pad + 1; if (k < 1 || k > n) return <div key={i} className="cal-day inactive" />;
          const d = `${y}-${String(m + 1).padStart(2, "0")}-${String(k).padStart(2, "0")}`, l = live.filter((r) => r.start_date <= d && r.end_date >= d);
          return <div key={i} className={`cal-day ${d === today ? "today" : ""}`} role={l.length ? "button" : undefined} tabIndex={l.length ? 0 : undefined} onKeyDown={(e) => e.key === "Enter" && l.length && onDay(d, l)} onClick={() => l.length && onDay(d, l)}><div className="date">{num(k)}</div>
            {l.slice(0, 3).map((e) => <span key={e.id} className={`cal-event ${e.remote ? "remote" : ""}`} title={`${e.users?.full_name} · ${tx(getLeaveTypeName(e))}`}>{first(e)} · {tx(e.remote && e.status === "approved" ? "Remote" : cap(e.status))}</span>)}{l.length > 3 && <small>{tx("+{{n}} more", { n: l.length - 3 })}</small>}</div>;
        })}</div></div>
    </Card></div>
  );
}

export function LateDeductionsView({ rows, loading, year, from, to, fmt, tools, onExport, onRow }: { rows: any[]; loading: boolean; year: number; from: string; to: string; fmt: (m: number) => string; tools: ReactNode; onExport: () => void; onRow: (r: any) => void }) {
  const people = usePeople(), { getDepartmentLabel } = useDepartments(), { language } = useLanguage(), span = getLeaveYearRange(year), a = from || span.start, b = to || span.end;
  const { data: late = {} } = useQuery({
    queryKey: ["admin-late-counts", a, b],
    queryFn: async () => { const c: Record<string, number> = {}; (await fetchAll(() => supabase.from("attendance").select("id, user_id").eq("is_late", true).gte("date", a).lte("date", b))).forEach((r) => { c[r.user_id] = (c[r.user_id] || 0) + 1; }); return c; },
  });
  return (
    <div className="z1"><Table name="late_deductions" loading={loading} ph="Search records..." rows={rows.map((r) => ({ ...r, id: r.user_id }))} tools={tools} onExport={onExport} onRow={onRow} act={(r) => <Btn l="Review" i="eye" c="sm" on={() => onRow(r)} />}
      cols={[{ h: "Employee", v: (r) => loc(people.by.get(r.id)) || r.full_name, c: (r) => <Person n={loc(people.by.get(r.id)) || r.full_name} src={people.by.get(r.id)?.avatar_url} sub={getDepartmentLabel(r.department, language)} /> }, { h: "Late occurrences", v: (r) => late[r.id] || 0, c: (r) => num(late[r.id] || 0) }, { h: "Waived", v: (r) => r.waived_minutes, c: (r) => fmt(r.waived_minutes) }, { h: "Days deducted", v: (r) => r.days_deducted, c: (r) => num(r.days_deducted) }, { h: "Time counted", v: (r) => r.counted_minutes, c: (r) => fmt(r.counted_minutes) }, { h: "Restored", v: (r) => r.days_restored, c: (r) => num(r.days_restored) }, { h: "Uncovered", v: (r) => r.days_uncovered, c: (r) => num(r.days_uncovered) }]} /></div>
  );
}
