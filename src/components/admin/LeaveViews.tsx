// Leave management of the admin portal: requests, remote work, balances, calendar and late deductions.
import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDepartments } from "@/hooks/useDepartments";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { LEAVE_CATEGORIES, type useLeaveAdminData } from "@/hooks/useLeaveAdminData";
import { isWorkforceMember } from "@/lib/constants";
import { translateError } from "@/lib/errorTranslator";
import { formatDate, toArabicDigits } from "@/lib/formatters";
import { buildTranslationsPayload, validateLocalizedField } from "@/lib/localizedContent";
import { getLeaveTypeName, getLeaveYearOptions, getLeaveYearRange } from "@/lib/utils";
import { countWorkingDaysInRange } from "@/lib/workingDays";
import { Avt, Btn, Card, Drawer, Head, IconBtn, Person, Pill, Stats, Table, Tabs, cap, loc, num, tx, type Col, type Filter } from "./kit";
import { fetchAll, usePeople } from "./useAdminData";

export const LEAVE_TABS = [{ k: "requests", l: "Leave requests", i: "calendar" }, { k: "wfh", l: "Remote requests", i: "monitor" }, { k: "calendar", l: "Calendar", i: "calendar" }, { k: "balances", l: "Leave balances", i: "clock" }, { k: "late", l: "Late deductions", i: "clock" }, { k: "settings", l: "Leave settings", i: "settings" }];
const STATUS: Filter = { all: "All statuses", opts: [["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"]], f: (r) => r.status };
export const YearSelect = ({ value, on }: { value: number; on: (y: number) => void }) => <select className="select" aria-label={tx("Leave year")} value={value} onChange={(e) => on(Number(e.target.value))}>{getLeaveYearOptions().map((y) => <option key={y.startYear} value={y.startYear}>{toArabicDigits(y.label)}</option>)}</select>;

/** The review note in the second language, and saving a leave decision. True = saved. */
type Review = { noteLoc: string; setNoteLoc: (v: string) => void; decide: (modal: { type: "approve" | "reject"; request: any }) => Promise<boolean> };

export function LeaveView({ d, tab, setTab, review }: { d: ReturnType<typeof useLeaveAdminData>; tab: string; setTab: (t: string) => void; review: Review }) {
  const { t } = useTranslation("leave"), people = usePeople(), [open, setOpen] = useState<string | null>(null), [adding, setAdding] = useState(false), [busy, setBusy] = useState(false), { departments, getDepartmentLabel } = useDepartments(), { language } = useLanguage(), today = getPKTDateString(), month = today.slice(0, 7);
  const waiting = (r: any) => Number(r.status === "pending"), all: any[] = [...d.requests, ...d.wfhRequests], remote: any[] = [...d.wfhRequests].sort((a, b) => waiting(b) - waiting(a)), person = (id: string) => people.by.get(id), dep = (id: string) => getDepartmentLabel(person(id)?.department, language);
  // a leave request can have no leave type row: its name then stands at the start of the reason, and anything else is "Others"
  const typeKey = (r: any) => (r.hours ? "Hourly Leave" : LEAVE_CATEGORIES.find((c) => getLeaveTypeName(r).startsWith(c)) || "Others"), typeName = (k: string) => t(`categories.${k}`, { defaultValue: tx(k) }), type = (r: any, kind: "leave" | "remote") => (kind === "remote" ? tx("Remote access") : typeName((!r.hours && r.leave_types?.name) || typeKey(r)));
  const year = getLeaveYearRange(Number(d.selectedYear)), requests = (d.requests as any[]).filter((r) => r.start_date >= year.start && r.start_date <= year.end && (!d.submittedDate || r.created_at?.startsWith(d.submittedDate))).sort((a, b) => waiting(b) - waiting(a) || (a.start_date < b.start_date ? 1 : -1));
  const who: Col = { h: "Employee", v: (r) => `${loc(person(r.user_id)) || r.users?.full_name} ${dep(r.user_id)}`, c: (r) => <Person n={loc(person(r.user_id)) || r.users?.full_name} src={person(r.user_id)?.avatar_url} sub={dep(r.user_id)} /> };
  const cols = (kind: "leave" | "remote"): Col[] => [who, ...(kind === "remote" ? [] : [{ h: "Leave type", v: (r: any) => (r.hours && r.start_time ? tx("Hourly leave · {{a}}–{{b}}", { a: toArabicDigits(r.start_time.slice(0, 5)), b: toArabicDigits((r.end_time || "").slice(0, 5)) }) : type(r, kind)) }]),
    { h: "From", v: (r) => r.start_date }, { h: "To", v: (r) => r.end_date }, { h: "Days", v: (r) => (r.hours ? tx("{{n}} hrs", { n: Number(r.hours) }) : String(r.days_count ?? 0)) }, { h: "Status", v: (r) => tx(cap(r.status)), c: (r) => <Pill l={cap(r.status)} /> }];
  const show = (r: any) => { d.setAdminComment(""); review.setNoteLoc(""); setOpen(r.id); }, reviewBtn = (r: any) => <Btn l="Review" i="eye" c="sm" on={() => show(r)} />;
  const field = (l: string, v: any, as: "text" | "date" | "long" = "text", help = "") => <div className={`field ${as === "long" ? "full" : ""}`}><label>{tx(l)}</label>{as === "long" ? <textarea readOnly aria-label={tx(l)} value={String(v || "")} /> : <input type={as} readOnly aria-label={tx(l)} value={as === "date" ? v || "" : String(num(v || "—"))} />}{help && <small>{tx(help)}</small>}</div>;
  const drawer = (list: any[], kind: "leave" | "remote") => {
    const r = list.find((x) => x.id === open), pending = r?.status === "pending";
    const decide = (k: "approve" | "reject") => async () => { setBusy(true); const ok = await (kind === "leave" ? review.decide({ type: k, request: r }) : d.handleWfhAction(r.id, k, r.user_id)); setBusy(false); if (ok) setOpen(null); };
    return r && <Drawer t={kind === "leave" ? "Leave request" : "Remote request"} s="Review and record a decision." onClose={() => setOpen(null)}
      foot={<><Btn l="Close" on={() => setOpen(null)} />{pending && <><Btn l="Reject" i="close" c="danger" disabled={busy} on={decide("reject")} /><Btn l="Approve" i="check" c="primary" disabled={busy} on={decide("approve")} /></>}</>}>
      <div className="drawer-overview"><Avt n={loc(person(r.user_id)) || r.users?.full_name} src={person(r.user_id)?.avatar_url} s="lg" /><div className="grow"><h3>{loc(person(r.user_id)) || r.users?.full_name}</h3><small>{dep(r.user_id)}</small></div><Pill l={cap(r.status)} /></div>
      <div className="form-grid section-gap">{field("Leave type", type(r, kind))}{field("Duration", r.hours ? tx("{{n}} hrs", { n: Number(r.hours) }) + (r.start_time ? ` · ${r.start_time.slice(0, 5)}–${(r.end_time || "").slice(0, 5)}` : "") : tx("{{n}} days", { n: r.days_count ?? 0 }))}{field("From", r.start_date, "date")}{field("To", r.end_date, "date")}{field("Reason", loc(r, "reason"), "long")}
        {kind === "leave" && (pending ? <div className="field full"><label>{tx("Review note")}</label><LocalizedTextarea aria-label={tx("Review note")} value={d.adminComment} onChange={d.setAdminComment} translatedValue={review.noteLoc} onTranslatedChange={review.setNoteLoc} /><small>{tx("The employee sees this note. Required to reject.")}</small></div> : field("Review note", loc(r, "admin_comment"), "long", "Optional internal note."))}</div>
    </Drawer>;
  };
  const n = (l: any[], s: string) => l.filter((r) => r.status === s).length, thisMonth = (r: any) => r.start_date?.slice(0, 7) === month;
  const staff = people.list.filter((u: any) => u.status === "active" && isWorkforceMember(u)).sort((a: any, b: any) => loc(a).localeCompare(loc(b)));
  return (
    <div className="z1">
      <Head t="Leave Management" s="Manage approvals, balances, remote working and leave policies."><Btn l="Leave balances" i="users" on={() => setTab("balances")} /><Btn l="New request" i="plus" c="primary" on={() => setAdding(true)} /></Head>
      <Stats items={[{ l: "Pending requests", v: n(all, "pending"), s: "Awaiting a decision", i: "calendar", t: "orange", on: () => setTab(n(d.requests, "pending") || !n(remote, "pending") ? "requests" : "wfh") }, { l: "On leave today", v: d.summaryStats.employeesOnLeaveToday, s: "Approved leave", i: "users", t: "blue" }, { l: "Approved this month", v: all.filter((r) => r.status === "approved" && thisMonth(r)).length, s: "Leave and remote requests", i: "checkcircle", t: "green" }, { l: "Remote requests", v: remote.filter(thisMonth).length, s: "This month", i: "home", t: "purple" }]} />
      <div className="section-gap"><Tabs cur={tab} on={setTab} items={LEAVE_TABS.map((x) => ({ ...x, n: (x.k === "requests" ? n(d.requests, "pending") : x.k === "wfh" ? n(remote, "pending") : 0) || undefined, hot: true }))} />
        {tab === "requests" && <Table key="l" name="leave_requests" ph="Search records..." rows={requests} check={{ ids: d.selectedLeaveIds, set: d.setSelectedLeaveIds, del: () => d.setBulkDeleteLeaveOpen(true) }} cols={cols("leave")} rowCls={(r) => (waiting(r) ? "new" : "")} onRow={show} act={reviewBtn} filters={[STATUS, { all: "All types", opts: LEAVE_CATEGORIES.map((k) => [k, typeName(k)] as [string, string]), f: typeKey }]}
          tools={<><YearSelect value={Number(d.selectedYear)} on={d.setSelectedYear} /><input type="date" aria-label={tx("Submitted date")} title={tx("Submitted date")} value={d.submittedDate} onChange={(e) => d.setSubmittedDate(e.target.value)} /></>} />}
        {tab === "wfh" && <Table key="w" name="remote_requests" ph="Search records..." rows={remote} check={{ ids: d.selectedWfhIds, set: d.setSelectedWfhIds, del: () => d.setBulkDeleteWfhOpen(true) }} cols={cols("remote")} rowCls={(r) => (waiting(r) ? "new" : "")} onRow={show} act={reviewBtn} filters={[STATUS]}
          foot={<span className="page-info">{tx("Approved {{a}} · Rejected {{b}} · Remote today {{c}}", { a: n(remote, "approved"), b: n(remote, "rejected"), c: remote.filter((r) => r.status === "approved" && r.start_date <= today && r.end_date >= today).length })}</span>} />}
        {tab === "requests" && drawer(requests, "leave")}{tab === "wfh" && drawer(remote, "remote")}
        {tab === "balances" && <Table key="b" name="leave_balances" ph="Search records..." rows={d.employeeBalanceData} tools={<YearSelect value={Number(d.selectedYear)} on={d.setSelectedYear} />} filters={[{ all: "All departments", opts: departments.map((x) => [x.name, getDepartmentLabel(x.name, language)] as [string, string]), f: (r) => person(r.id)?.department }]}
          cols={[{ h: "Employee", v: (r) => loc(person(r.id)) || r.name, c: (r) => <Person n={loc(person(r.id)) || r.name} src={person(r.id)?.avatar_url} sub={dep(r.id)} /> }, { h: "Entitlement", v: (r) => r.total }, { h: "Used days", v: (r) => r.used, c: (r) => num(r.used) }, { h: "Remaining", v: (r) => r.remaining, c: (r) => <Pill l={tx("{{n}} days", { n: r.remaining })} t={r.remaining > 0 ? "green" : "red"} dot={false} /> }]} />}
      </div>
      {adding && <NewRequest staff={staff} onClose={() => setAdding(false)} onSaved={(remote) => { setAdding(false); setTab(remote ? "wfh" : "requests"); }} />}
    </div>
  );
}

/** Same choices as the employee's own form. Hourly leave needs times, which this form does not have. */
const TYPES = { sick: "Sick Leave", casual: "Casual Leave", other: "Others", remote: "Remote Work" };

/** A request made by an admin for someone else. It starts as pending; the database refuses overlaps and full days. */
function NewRequest({ staff, onClose, onSaved }: { staff: any[]; onClose: () => void; onSaved: (remote: boolean) => void }) {
  const { user } = useAuth(), { language } = useLanguage(), { t } = useTranslation("leave"), qc = useQueryClient(), today = getPKTDateString();
  const [v, setV] = useState({ user: "", type: "sick" as keyof typeof TYPES, from: today, to: today }), [reason, setReason] = useState(""), [reasonLoc, setReasonLoc] = useState(""), [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }), typeName = (k: string) => (k === "remote" ? tx("Remote access") : t(`categories.${k}`));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (v.to < v.from) { toast.error(tx("End date must be on or after the start date.")); return; }
    const check = validateLocalizedField(reason, reasonLoc, language, { required: true });
    if (!check.valid) { toast.error(check.error); return; }
    setBusy(true);
    try {
      const who = await supabase.from("users").select("working_days, working_days_of_week" as any).eq("id", v.user).single();
      if (who.error) throw who.error;
      const { working_days, working_days_of_week } = who.data as any, days = countWorkingDaysInRange(v.from, v.to, working_days_of_week, { fallbackCount: working_days });
      if (!days) throw new Error(tx("This employee does not work on these dates."));
      const remote = v.type === "remote", table = remote ? "remote_work_requests" : "leave_requests", row: any = { user_id: v.user, start_date: v.from, end_date: v.to, days_count: days, status: "pending" };
      if (remote) {
        const same = await supabase.from("remote_work_requests").select("id").eq("user_id", v.user).in("status", ["pending", "approved"]).lte("start_date", v.to).gte("end_date", v.from).limit(1);
        if (same.error) throw same.error;
        if (same.data.length) throw new Error(tx("This employee already has a remote request for these dates."));
        Object.assign(row, { reason: reason.trim(), translations: buildTranslationsPayload(null, language, { reason: reasonLoc }) });
      } else {
        // the type's name stands in front of the reason, as in the employee's own form
        const named = (name: string, text: string) => `${name}${v.type === "other" ? ":" : " -"} ${text.trim()}`, type = await supabase.from("leave_types").select("id").ilike("name", `%${TYPES[v.type]}%`).limit(1);
        if (type.error) throw type.error;
        Object.assign(row, { leave_type_id: type.data[0]?.id || null, reason: named(TYPES[v.type], reason), translations: buildTranslationsPayload(null, language, { reason: language === "en" ? "" : named(typeName(v.type), reasonLoc) }) });
      }
      const made = await supabase.from(table).insert(row).select("id").single();
      if (made.error) throw made.error;
      await supabase.from("audit_logs").insert({ actor_id: user!.id, action: remote ? "wfh.requested" : "leave.requested", target_entity: table, target_id: made.data.id, metadata: { employee_id: v.user } });
      for (const k of ["admin-leave-requests", "admin-wfh-requests", "pending-leave-count", "dashboard-pending-leaves", "dashboard-stats"]) qc.invalidateQueries({ queryKey: [k] });
      toast.success(tx("Request created"));
      onSaved(remote);
    } catch (err) { toast.error(translateError(err)); setBusy(false); }
  };
  return (
    <Drawer t="New leave request" onClose={onClose} foot={<><Btn l="Cancel" on={onClose} /><button type="submit" form="leave-form" className="btn primary" disabled={busy}>{tx("Create request")}</button></>}>
      <form id="leave-form" onSubmit={submit}><div className="form-grid">
        <div className="field"><label htmlFor="lr-user">{tx("Employee")}</label><select id="lr-user" className="select" required value={v.user} onChange={set("user")}><option value="">{tx("Select an employee")}</option>{staff.map((u) => <option key={u.id} value={u.id}>{loc(u)}</option>)}</select></div>
        <div className="field"><label htmlFor="lr-type">{tx("Type")}</label><select id="lr-type" className="select" value={v.type} onChange={set("type")}>{Object.keys(TYPES).map((k) => <option key={k} value={k}>{typeName(k)}</option>)}</select></div>
        <div className="field"><label htmlFor="lr-from">{tx("From")}</label><input id="lr-from" type="date" required value={v.from} onChange={set("from")} /></div>
        <div className="field"><label htmlFor="lr-to">{tx("To")}</label><input id="lr-to" type="date" required min={v.from} value={v.to} onChange={set("to")} /></div>
        <div className="field full"><label>{tx("Reason")} <span className="required">*</span></label><LocalizedTextarea required aria-label={tx("Reason")} value={reason} onChange={setReason} translatedValue={reasonLoc} onTranslatedChange={setReasonLoc} /></div>
      </div></form>
    </Drawer>
  );
}

export function LeaveCalendarView({ month, setMonth, requests, remote, onDay }: { month: Date; setMonth: (d: Date) => void; requests: any[]; remote: any[]; onDay: (date: string, leaves: any[]) => void }) {
  const people = usePeople(), today = getPKTDateString(), y = month.getFullYear(), m = month.getMonth(), pad = (new Date(y, m, 1).getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate();
  const live = [...requests, ...remote.map((r) => ({ ...r, remote: true, leave_types: { name: "Remote access" } }))].filter((r) => ["approved", "pending"].includes(r.status));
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
      cols={[{ h: "Employee", v: (r) => loc(people.by.get(r.id)) || r.full_name, c: (r) => <Person n={loc(people.by.get(r.id)) || r.full_name} src={people.by.get(r.id)?.avatar_url} sub={getDepartmentLabel(r.department, language)} /> }, { h: "Late occurrences", v: (r) => late[r.id] || 0, c: (r) => num(late[r.id] || 0) }, { h: "Waived", v: (r) => r.waived_minutes, c: (r) => fmt(r.waived_minutes) }, { h: "Days deducted", v: (r) => r.days_deducted, c: (r) => num(r.days_deducted) }]} /></div>
  );
}
