// Tabs of the user profile page: projects, work logs, logged hours, log edit days and access controls.
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PasswordInput } from "@/components/ui/password-input";
import type { useEmployeeProfileData } from "@/hooks/useEmployeeProfileData";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { formatNumber, toArabicDigits } from "@/lib/formatters";
import { MISC_PROJECT_ID, getProjectName, stripHtml } from "@/lib/utils";
import { isWorkingDay, normalizeWorkingDaysOfWeek } from "@/lib/workingDays";
import { CATEGORIES } from "@/utils/logDateUtils";
import { barChart } from "./art";
import { Avt, Btn, Card, Dots, Drawer, Empty, I, IconBtn, Legend, PBar, Pill, Stats, Switch, Table, cap, chartText, hm, hrs, loc, num, pc, tx, useForms } from "./kit";
import { ProjectCard } from "./ProjectViews";
import { useProjectMetrics } from "./useAdminData";

type D = { d: ReturnType<typeof useEmployeeProfileData> };
/** The portal's Title Case labels in the design's sentence case. */
const low = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
const Field = ({ l, children, s }: { l: string; children: ReactNode; s?: ReactNode }) => <div className="field"><label>{tx(l)}</label>{children}{s && <small>{s}</small>}</div>;
const Prop = ({ l, v }: { l: string; v: ReactNode }) => <div className="property"><span className="property-label">{tx(l)}</span><span className="property-value">{v}</span></div>;

export function ProjectsTab({ d }: D) {
  const nav = useNavigate(), pm = useProjectMetrics(), { t } = useTranslation("employees"), list: any[] = d.employeeProjects;
  return (
    <div className="z1">{list.length ? <div className="project-cards">{list.map((p, i) => <ProjectCard key={p.id} p={{ ...pm.projects.find((x: any) => x.id === p.id), ...p }} m={pm.get(p.id)} i={i} client={p.client_name || tx("Internal")} open={() => nav(`/projects/${p.id}`)}
      foot={<><div className="divider" style={{ margin: "12px 0" }} /><div className="between"><small>{p.project_role || t("detail.projectsTab.member")} · {tx("Assigned {{d}}", { d: String(num(p.assigned_at?.slice(0, 10) || "—")) })}</small><small>{tx("{{h}} logged", { h: hrs(Number(p.logged_hours || 0)) })}</small></div></>} />)}</div>
      : <Card t="Project assignments"><Empty t="No assigned projects" s="The employee is not currently assigned to a project." i="briefcase" /></Card>}</div>
  );
}

export function WorkLogsTab({ d }: D) {
  const { t } = useTranslation(["employees", "common"]), k = "employees:detail.workLogsTab.", forms = useForms(), [open, setOpen] = useState<string | null>(null), today = getPKTDateString(), e: any = d.employee, daily = d.monthlyStats.expectedDailyHours;
  const everyKind = d.logProjectFilter === "all" && d.logActivityFilter === "all", bars = new Map(d.monthlyStats.dailyBars.map((b) => [b.date, b.status])), week = normalizeWorkingDaysOfWeek(e.working_days_of_week, e.working_days || 5);
  const byDay = new Map<string, any[]>();
  d.workLogs.forEach((l: any) => byDay.set(l.log_date, [...(byDay.get(l.log_date) || []), l]));
  // days without a log are only known for the month loaded for Logged Hours
  if (everyKind && !d.logDateFilter) bars.forEach((_, day) => { if (day <= today && day >= (e.join_date || "") && !byDay.has(day)) byDay.set(day, []); });
  const rows = [...byDay].map(([id, logs]) => {
    const hours = logs.reduce((s, l) => s + Number(l.hours), 0), leave = bars.get(id) === "leave", exp = leave || !isWorkingDay(id, week) ? 0 : daily;
    return { id, logs, hours, exp, late: logs.some((l) => l.is_late), st: !everyKind ? "Submitted" : !logs.length ? (leave ? "On Leave" : id === today ? "Due later" : "Missed") : hours >= exp ? "Complete" : "Partial" };
  }).sort((a, b) => (a.id < b.id ? 1 : -1));
  const sel = d.selectedLogIds, full = (r: any) => r.logs.length > 0 && r.logs.every((l: any) => sel.has(l.id)), day = rows.find((r) => r.id === open), late = d.workLogs.filter((l: any) => l.is_late).length, n = d.workLogs.length;
  const pickDays = (ids: Set<string>) => d.setSelectedLogIds(new Set(rows.flatMap((r) => r.logs.filter((l) => ids.has(r.id) || (!full(r) && sel.has(l.id))).map((l) => l.id))));
  const pickLog = (id: string) => { const s = new Set(sel); if (!s.delete(id)) s.add(id); d.setSelectedLogIds(s); };
  return (
    <div className="z1">
      <Stats mini items={[{ l: low(t(`${k}filteredHours`)), v: hrs(d.totalLoggedHours), s: String(t(`${k}${n === 1 ? "entries" : "entriesPlural"}`, { count: formatNumber(n) } as any)), i: "clock", t: "orange" }, { l: low(t(`${k}avgPerLog`)), v: n ? hrs(d.totalLoggedHours / n) : "—", s: t(`${k}acrossFiltered`), i: "chart", t: "blue" }, { l: t(`${k}projects`), v: new Set(d.workLogs.map((l: any) => l.project_id || MISC_PROJECT_ID)).size, s: t(`${k}withSubmittedWork`), i: "briefcase", t: "green" }, { l: low(t(`${k}lateLogs`)), v: late, s: t(`${k}${late ? "requiresReview" : "noneLate"}`), i: "alert", t: late ? "red" : "blue" }]} />
      <div className="section-gap"><Table name="logs" ph="Search daily logs..." rows={rows} onRow={(r) => setOpen(r.id)} onExport={d.exportWorkLogs}
        filters={[{ all: "All statuses", opts: ["Complete", "Partial", "Due later", "Missed", "On Leave"], f: (r) => r.st }]}
        tools={<>
          <select className="select" aria-label={t(`${k}allProjects`)} value={d.logProjectFilter} onChange={(x) => d.setLogProjectFilter(x.target.value)}><option value="all">{low(t(`${k}allProjects`))}</option>{d.employeeProjects.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}<option value={MISC_PROJECT_ID}>{t(`${k}miscellaneous`)}</option></select>
          <select className="select" aria-label={t(`${k}allActivityTypes`)} value={d.logActivityFilter} onChange={(x) => d.setLogActivityFilter(x.target.value)}><option value="all">{low(t(`${k}allActivityTypes`))}</option>{CATEGORIES.map((c) => <option key={c} value={c}>{tx(cap(c))}</option>)}</select>
          <input type="date" aria-label={tx("Log date")} value={d.logDateFilter} onChange={(x) => d.setLogDateFilter(x.target.value)} />{d.logDateFilter && <IconBtn l="Clear" i="close" on={() => d.setLogDateFilter("")} />}</>}
        check={{ ids: new Set(rows.filter(full).map((r) => r.id)), set: pickDays, del: () => d.setBulkDeleteLogOpen(true) }}
        act={(r) => <Dots l="View log entries" items={[{ i: "list", l: "View log entries", on: () => setOpen(r.id) }, { i: "plus", l: "Add entry", on: () => forms.open("log", e.id, r.id) }]} />}
        cols={[
          { h: "Date", v: (r) => `${r.id} ${r.logs.map((l: any) => `${getProjectName(l)} ${l.tasks?.title || ""} ${stripHtml(l.description)}`).join(" ")}`, c: (r) => num(r.id) },
          { h: "Expected", v: (r) => r.exp, c: (r) => hrs(r.exp) }, { h: "Logged", v: (r) => r.hours, c: (r) => <strong>{hrs(r.hours)}</strong> },
          { h: "Entries", v: (r) => r.logs.length, c: (r) => <button type="button" className="link">{tx(r.logs.length === 1 ? "{{n}} entry" : "{{n}} entries", { n: r.logs.length })} <I n="right" sm /></button> },
          { h: "Completion", v: (r) => (r.exp ? pc(r.hours, r.exp) : 100), c: (r) => <div style={{ minWidth: 88, maxWidth: 120 }}><PBar v={r.exp ? pc(r.hours, r.exp) : 100} t={r.hours >= r.exp ? "green" : ""} /></div> },
          { h: "Status", v: (r) => tx(r.st), c: (r) => <span className="flex"><Pill l={r.st} t={r.st === "On Leave" ? "" : undefined} />{r.late && <Pill l="Late" />}</span> },
        ]} /></div>
      {day && <Drawer t="Daily work log" onClose={() => setOpen(null)} foot={<><Btn l="Close" on={() => setOpen(null)} /><Btn l="Add entry" i="plus" c="primary" on={() => { setOpen(null); forms.open("log", e.id, day.id); }} /></>}>
        <div className="drawer-overview"><Avt n={loc(e)} src={e.avatar_url} s="lg" /><div className="grow"><h3>{loc(e)}</h3><small>{num(day.id)}</small></div><Pill l={day.st} t={day.st === "On Leave" ? "" : undefined} /></div>
        <div className="time-summary section-gap">{([["Expected", day.exp], ["Logged", day.hours], ["Outstanding", Math.max(0, day.exp - day.hours)]] as const).map(([l, h]) => <div key={l} className="box"><small>{tx(l)}</small><strong>{hrs(h)}</strong></div>)}</div>
        <h3 style={{ margin: "19px 0 8px" }}>{tx("Work entries")}</h3>
        {day.logs.length ? day.logs.map((l: any) => <div key={l.id} className="list-row"><input type="checkbox" aria-label={tx("Select entry")} checked={sel.has(l.id)} onChange={() => pickLog(l.id)} /><div className="ico-box orange"><I n="file" /></div><div className="grow"><h4>{getProjectName(l)} · {tx(cap(l.category))} · {hrs(Number(l.hours))}</h4><small>{[l.tasks?.title, stripHtml(loc(l, "description")), l.submitted_at && tx("Submitted {{t}}", { t: hm(l.submitted_at) })].filter(Boolean).join(" · ")}</small></div>{l.is_late && <Pill l="Late" />}<IconBtn l="Delete log" i="trash" on={() => d.setDeleteLogId(l.id)} /></div>)
          : <Empty t="No entries yet" s="No work entries have been submitted for this date." i="clock" />}
        {day.logs.some((l: any) => sel.has(l.id)) && <Btn l={tx("Delete {{n}} selected", { n: sel.size })} i="trash" c="sm danger" on={() => d.setBulkDeleteLogOpen(true)} />}</Drawer>}
      <ConfirmDialog open={!!d.deleteLogId} onOpenChange={(o) => !o && d.setDeleteLogId(null)} title={t(`${k}deleteTitle`)} description={t(`${k}deleteDesc`)} confirmLabel={t(`${k}yesDelete`)} onConfirm={async () => { if (d.deleteLogId) await d.handleDeleteLog(d.deleteLogId); }} />
      <ConfirmDialog open={d.bulkDeleteLogOpen} onOpenChange={d.setBulkDeleteLogOpen} title={String(t(`${k}${sel.size === 1 ? "bulkDeleteTitle" : "bulkDeleteTitlePlural"}`, { count: formatNumber(sel.size) } as any))} description={t(`${k}bulkDeleteDesc`)} confirmLabel={t("employees:list.bulkDelete.deleteAll")} onConfirm={d.handleBulkDeleteLogs} />
    </div>
  );
}

export function LoggedHoursTab({ d }: D) {
  const m = d.monthlyStats, { t } = useTranslation("employees"), today = getPKTDateString(), past = m.dailyBars.filter((b) => b.date <= today), due = past.filter((b) => b.status !== "leave").length * m.expectedDailyHours, series = [["Expected", "#dddde1"], ["Logged", "#ec581f"]] as [string, string][];
  const plan = past.map((b) => (b.status === "leave" ? 0 : m.expectedDailyHours)), real = past.map((b) => b.hours);
  return (
    <div className="z1">
      <Stats items={[{ l: "Expected elapsed hours", v: hrs(due), s: "Working days elapsed", i: "clock", t: "blue" }, { l: "Logged hours", v: hrs(m.loggedHours), s: "Verified entries", i: "checkcircle", t: "green" }, { l: "Remaining elapsed hours", v: hrs(Math.max(0, due - m.loggedHours)), s: "Future days excluded", i: "alert", t: "orange" }, ...(m.overtimeEnabled || m.overtimeHours > 0 ? [{ l: t("detail.loggedHoursTab.overtime"), v: hrs(m.overtimeHours), s: String(t(`detail.loggedHoursTab.${m.overtimeEntryCount === 1 ? "overtimeEntries" : "overtimeEntriesPlural"}`, { count: formatNumber(m.overtimeEntryCount) } as any)), i: "plus", t: "purple" }] : [])]} />
      <div className="section-gap"><Card t="Monthly work hours" s="Expected versus logged hours by working day" a={<input type="month" aria-label={tx("Month")} value={d.loggedHoursMonth} onChange={(e) => e.target.value && d.setLoggedHoursMonth(e.target.value)} />}>
        {past.length ? <div dangerouslySetInnerHTML={{ __html: chartText(barChart([{ name: tx("Expected"), data: plan, color: series[0][1] }, { name: tx("Logged"), data: real, color: series[1][1] }], past.map((b) => b.dayLabel), { max: Math.max(10, Math.ceil(Math.max(...real) / 2) * 2), suffix: "h", width: 1160, height: 300, tips: past.map((b) => toArabicDigits(b.tooltip)) })) }} />
          : <Empty t={t("detail.loggedHoursTab.noWorkingDaysTitle")} s={t("detail.loggedHoursTab.noWorkingDaysSub")} i="calendar" />}
        <div className="between"><Legend items={series} /><small>{tx("Full month: {{a}} expected over {{b}} working days, {{c}}% logged", { a: hrs(m.expectedHours), b: m.workingDayCount, c: m.coveragePct })}</small></div></Card></div>
    </div>
  );
}

export function LogEditDaysTab({ d }: D) {
  const { t } = useTranslation(["employees", "common"]), k = "employees:detail.logEditDaysTab.", v = d.logEditDays, n = v === "" || Number.isNaN(Number(v)) ? 1 : Math.min(30, Math.max(0, Number(v))), days = t(`${k}days`, { returnObjects: true }) as unknown as string[];
  return (
    <div className="z1">
      <Card t="Log editing permissions" s="Authorise exceptions to the normal submission policy"><div className="notice"><I n="info" />{tx("Exceptions should be time-limited and recorded in the audit history.")}</div>
        <div className="form-grid section-gap"><Field l="Allowed editing days" s={v === "" ? t(`${k}helpBlank`) : String(t(`${k}helpSet`, { days: formatNumber(Number(v) || 0) } as any))}><input type="number" min={0} max={30} aria-label={tx("Allowed editing days")} placeholder={t(`${k}placeholder`)} value={v} onChange={(e) => d.setLogEditDays(e.target.value)} /></Field></div>
        <div style={{ marginTop: 15 }}><Btn l={d.savingLogEditDays ? t("common:saving") : "Save exception"} i="check" c="primary" disabled={d.savingLogEditDays} on={d.handleSaveLogEditDays} /></div></Card>
      <div className="section-gap"><Card t={low(t(`${k}currentEffectTitle`))} s={t(`${k}currentEffectSub`)}><div className="task-details-card">{(Array.isArray(days) ? days : []).map((l, i) => <Prop key={l} l={l} v={<span className={`pill ${i <= n ? "green" : ""}`}><i className="status-dot" />{t(i <= n ? `${k}editable` : `${k}locked`)}</span>} />)}<Prop l={low(t(`${k}auditTrail`))} v={t(`${k}alwaysRecorded`)} /></div></Card></div>
    </div>
  );
}

const Toggle = ({ l, s, v, on, right, children }: { l: string; s: string; v?: boolean; on?: (v: boolean) => void; right?: ReactNode; children?: ReactNode }) => <><div className="toggle-row"><div><strong>{l}</strong><p>{s}</p></div>{on ? <Switch l={l} v={!!v} on={on} /> : right}</div>{v && children && <div className="form-grid" style={{ padding: "13px 0" }}>{children}</div>}</>;

export function AccessTab({ d }: D) {
  const { t } = useTranslation(["employees", "common"]), k = "employees:detail.accessControlsTab.", p = "employees:detail.profileTab.", e: any = d.employee, staff = ["employee", "project_manager", "hr_manager", "manager"].includes(e.role), timerEligible = ["employee", "project_manager", "hr_manager"].includes(e.role), showRequireAssignedTasks = staff && (!timerEligible || !d.employeeTaskTimerEnabled), edit = d.logEditDays === "" ? 1 : Number(d.logEditDays) || 0;
  const dates = (from: string, setFrom: (v: string) => void, to: string, setTo: (v: string) => void) => <>{([["From", from, setFrom], ["To", to, setTo]] as const).map(([l, v, set]) => <Field key={l} l={l}><input type="date" aria-label={tx(l)} value={v} onChange={(x) => set(x.target.value)} /></Field>)}</>;
  const onOff = (v: boolean) => t(`${k}${v ? "enabled" : "disabled"}`);
  return (
    <div className="z1">
      <Card t="Account access" s="Manage this account’s permission scope" a={<Btn l={d.savingAccessControls ? t("common:saving") : "Save permissions"} i="check" c="primary sm" disabled={d.savingAccessControls} on={d.handleSaveAccessControls} />}>
        <Toggle l={low(t(`${k}remoteAccess`))} s={t(`${k}remoteAccessDesc`)} v={d.employeeRemoteAccess} on={d.setEmployeeRemoteAccess}>{dates(d.employeeRemoteAccessFrom, d.setEmployeeRemoteAccessFrom, d.employeeRemoteAccessTo, d.setEmployeeRemoteAccessTo)}</Toggle>
        <Toggle l={low(t(`${k}markOnLeave`))} s={t(`${k}markOnLeaveDesc`)} v={d.employeeIsOnLeave} on={d.setEmployeeIsOnLeave}>{dates(d.employeeIsOnLeaveFrom, d.setEmployeeIsOnLeaveFrom, d.employeeIsOnLeaveTo, d.setEmployeeIsOnLeaveTo)}</Toggle>
        {timerEligible && <Toggle l={low(t(`${k}taskTimer`))} s={t(`${k}taskTimerDesc`)} v={d.employeeTaskTimerEnabled} on={(next) => d.setEmployeeTaskTimerEnabled(next)} />}
        {timerEligible && <Toggle l={low(t(`${k}manualLoggedHours`))} s={t(`${k}manualLoggedHoursDesc`)} v={!d.employeeTaskTimerEnabled} on={(next) => d.setEmployeeTaskTimerEnabled(!next)} />}
        {showRequireAssignedTasks && <Toggle l={low(t(`${k}requireAssignedTasks`))} s={t(`${k}requireAssignedTasksDesc`)} v={d.employeeRestrictLogs} on={d.setEmployeeRestrictLogs} />}
        <Toggle l={low(t(`${k}overtimeLogging`))} s={t(`${k}overtimeLoggingDesc`)} right={<span className={`pill ${e.overtime_enabled ? "green" : ""}`}><i className="status-dot" />{t(`${k}${e.overtime_enabled ? "allowed" : "disabled"}`)}</span>} />
        <Toggle l={low(t(`${k}historicalLogEditing`))} s={String(t(`${k}historicalLogEditingDesc`, { days: formatNumber(edit) } as any))} right={<span className="pill"><i className="status-dot" />{t(`${k}configured`)}</span>} />
      </Card>
      <div className="grid2 section-gap">
        <Card t={low(t(`${k}summaryTitle`))} s={t(`${k}governanceSub`)}><div className="task-details-card"><Prop l={t(`${k}accountStatus`)} v={tx(cap(e.status))} /><Prop l={low(t(`${k}appRole`))} v={tx(e.role === "hr_manager" ? "HR Manager" : cap(e.role))} /><Prop l={t(`${k}remote`)} v={onOff(d.employeeRemoteAccess)} />{timerEligible && <Prop l={low(t(`${k}loggingMode`))} v={t(`${k}${d.employeeTaskTimerEnabled ? "taskTimer" : "manualLoggedHours"}`)} />}{showRequireAssignedTasks && <Prop l={low(t(`${k}requireAssignedTasks`))} v={onOff(d.employeeRestrictLogs)} />}<Prop l={low(t(`${k}leaveOverride`))} v={t(`${k}${d.employeeIsOnLeave ? "onLeave" : "working"}`)} /></div>
          <div className="notice section-gap"><I n="info" />{t(`${k}governanceNotice`)}</div></Card>
        {d.isAdmin && !d.isOwnProfile && <Card t={low(t(`${p}securityTitle`))} s={t(`${p}securitySub`)}><div className="form-grid">
          <Field l={low(t(`${p}newPassword`))}><PasswordInput value={d.adminNewPassword} onChange={(x) => d.setAdminNewPassword(x.target.value)} placeholder={t(`${p}newPasswordPlaceholder`)} aria-label={t(`${p}newPassword`)} autoComplete="new-password" showStrength /></Field>
          <Field l={low(t(`${p}confirmPassword`))}><PasswordInput value={d.adminConfirmPassword} onChange={(x) => d.setAdminConfirmPassword(x.target.value)} placeholder={t(`${p}confirmPasswordPlaceholder`)} aria-label={t(`${p}confirmPassword`)} autoComplete="new-password" /></Field></div>
          {d.adminPwError && <p className="danger" style={{ marginTop: 10 }}>{d.adminPwError}</p>}
          <div style={{ marginTop: 15 }}><Btn l={low(t(`${p}${d.settingPassword ? "updating" : "updatePassword"}`))} i="shield" c="primary" disabled={d.settingPassword} on={d.handleUpdatePassword} /></div></Card>}
      </div>
    </div>
  );
}
