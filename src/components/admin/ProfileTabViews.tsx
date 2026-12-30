// Tabs of the user profile page: projects, work logs, logged hours, log edit days and access controls.
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PasswordInput } from "@/components/ui/password-input";
import { settingsApi } from "@/lib/api/settings";
import { translateError } from "@/lib/errorTranslator";
import type { useEmployeeProfileData } from "@/hooks/useEmployeeProfileData";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { formatNumber, toArabicDigits } from "@/lib/formatters";
import { getProjectName, stripHtml } from "@/lib/utils";
import { isWorkingDay, normalizeWorkingDaysOfWeek } from "@/lib/workingDays";
import { barChart } from "./art";
import { Avt, Btn, Card, Dots, Drawer, Empty, I, IconBtn, Legend, PBar, Pill, Stats, Switch, Table, cap, chartText, hm, hrs, loc, num, pc, tx, useForms } from "./kit";
import { ProjectCard } from "./ProjectViews";
import { useProjectMetrics } from "./useAdminData";

type D = { d: ReturnType<typeof useEmployeeProfileData> };
/** The portal's Title Case labels in the design's sentence case. */
const low = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
const Field = ({ l, children, s }: { l: string; children: ReactNode; s?: ReactNode }) => <div className="field"><label>{tx(l)}</label>{children}{s && <small>{s}</small>}</div>;
const Prop = ({ l, v }: { l: string; v: any }) => <div className="property"><span className="property-label">{tx(l)}</span><span className="property-value">{num(v || "—")}</span></div>;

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
  const bars = new Map(d.monthlyStats.dailyBars.map((b) => [b.date, b.status])), week = normalizeWorkingDaysOfWeek(e.working_days_of_week, e.working_days || 5);
  const byDay = new Map<string, any[]>();
  d.workLogs.forEach((l: any) => byDay.set(l.log_date, [...(byDay.get(l.log_date) || []), l]));
  // days without a log are only known for the month loaded for Logged Hours
  bars.forEach((_, day) => { if (day <= today && day >= (e.join_date || "") && !byDay.has(day)) byDay.set(day, []); });
  const rows = [...byDay].map(([id, logs]) => {
    const hours = logs.reduce((s, l) => s + Number(l.hours), 0), leave = bars.get(id) === "leave", exp = leave || !isWorkingDay(id, week) ? 0 : daily;
    return { id, logs, hours, exp, late: logs.some((l) => l.is_late), st: !logs.length ? (leave ? "On Leave" : id === today ? "Due later" : "Missed") : hours >= exp ? "Complete" : "Partial" };
  }).sort((a, b) => (a.id < b.id ? 1 : -1));
  const sel = d.selectedLogIds, day = rows.find((r) => r.id === open);
  const pickLog = (id: string) => { const s = new Set(sel); if (!s.delete(id)) s.add(id); d.setSelectedLogIds(s); };
  return (
    <div className="z1">
      <Table name="logs" ph="Search daily logs..." rows={rows} onRow={(r) => setOpen(r.id)} onExport={d.exportWorkLogs}
        filters={[{ all: "All statuses", opts: ["Complete", "Partial", "Due later", "Missed", "On Leave"], f: (r) => r.st }]}
        act={(r) => <Dots l="View log entries" items={[{ i: "list", l: "View log entries", on: () => setOpen(r.id) }, { i: "plus", l: "Add entry", on: () => forms.open("log", e.id, r.id) }]} />}
        cols={[
          { h: "Date", v: (r) => `${r.id} ${r.logs.map((l: any) => `${getProjectName(l)} ${l.tasks?.title || ""} ${stripHtml(l.description)}`).join(" ")}`, c: (r) => num(r.id) },
          { h: "Expected", v: (r) => r.exp, c: (r) => hrs(r.exp) }, { h: "Logged", v: (r) => r.hours, c: (r) => <strong>{hrs(r.hours)}</strong> },
          { h: "Entries", v: (r) => r.logs.length, c: (r) => <button type="button" className="link">{tx(r.logs.length === 1 ? "{{n}} entry" : "{{n}} entries", { n: r.logs.length })} <I n="right" sm /></button> },
          { h: "Completion", v: (r) => (r.exp ? pc(r.hours, r.exp) : 100), c: (r) => <div style={{ minWidth: 88, maxWidth: 120 }}><PBar v={r.exp ? pc(r.hours, r.exp) : 100} t={r.hours >= r.exp ? "green" : ""} /></div> },
          { h: "Status", v: (r) => tx(r.st), c: (r) => <span className="flex"><Pill l={r.st} t={r.st === "On Leave" ? "" : undefined} />{r.late && <Pill l="Late" />}</span> },
        ]} />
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
  const { t } = useTranslation(["employees", "common"]), k = "employees:detail.logEditDaysTab.", v = d.logEditDays;
  return (
    <div className="z1">
      <Card t="Log editing permissions" s="Authorise exceptions to the normal submission policy"><div className="notice"><I n="info" />{tx("Exceptions should be time-limited and recorded in the audit history.")}</div>
        <div className="form-grid section-gap"><Field l="Allowed editing days" s={v === "" ? t(`${k}helpBlank`) : String(t(`${k}helpSet`, { days: formatNumber(Number(v) || 0) } as any))}><input type="number" min={0} max={30} aria-label={tx("Allowed editing days")} placeholder={t(`${k}placeholder`)} value={v} onChange={(e) => d.setLogEditDays(e.target.value)} /></Field></div>
        <div style={{ marginTop: 15 }}><Btn l={d.savingLogEditDays ? t("common:saving") : "Save exception"} i="check" c="primary" disabled={d.savingLogEditDays} on={d.handleSaveLogEditDays} /></div></Card>
    </div>
  );
}

const Toggle = ({ l, s, v, on, right, children }: { l: string; s: string; v?: boolean; on?: (v: boolean) => void; right?: ReactNode; children?: ReactNode }) => <><div className="toggle-row"><div><strong>{l}</strong><p>{s}</p></div>{on ? <Switch l={l} v={!!v} on={on} /> : right}</div>{v && children && <div className="form-grid" style={{ padding: "13px 0" }}>{children}</div>}</>;

function sourceLabel(src?: string) {
  if (src === "employee_override") return "Employee override";
  if (src === "group") return "Department group";
  if (src === "org_default") return "Organisation default";
  return "Default";
}

function WorkingPolicyOverrideCard({ employeeId, isAdmin }: { employeeId: string; isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const [selectedOverrideId, setSelectedOverrideId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data: catalog } = useQuery({
    queryKey: ["working-policies"],
    queryFn: () => settingsApi.listWorkingPolicies(),
    enabled: isAdmin && Boolean(employeeId),
  });

  const { data: resolved, isLoading } = useQuery({
    queryKey: ["working-policy-resolve", employeeId],
    queryFn: () => settingsApi.resolveWorkingPolicyForUser(employeeId),
    enabled: Boolean(employeeId),
  });

  const activePolicies = (catalog?.policies ?? []).filter((p) => p.is_active);
  const currentOverride = (catalog?.assignments ?? []).find(
    (a) => a.target_type === "employee" && a.target_user_id === employeeId
  );
  const dropdownValue = selectedOverrideId ?? currentOverride?.policy_id ?? "__inherit__";
  const resolution = resolved?.resolution;
  const resolvedPolicy = resolution?.policy;

  const handleSaveOverride = async () => {
    setSaving(true);
    try {
      if (dropdownValue === "__inherit__") {
        await settingsApi.assignWorkingPolicy({
          policy_id: currentOverride?.policy_id || activePolicies[0]?.id || "",
          target_type: "employee",
          target_user_id: employeeId,
          remove: true,
        });
        toast.success("Employee policy override cleared. Inheriting department or organisation policy.");
      } else {
        await settingsApi.assignWorkingPolicy({
          policy_id: dropdownValue,
          target_type: "employee",
          target_user_id: employeeId,
        });
        toast.success("Employee working policy override saved.");
      }
      setSelectedOverrideId(null);
      queryClient.invalidateQueries({ queryKey: ["working-policies"] });
      queryClient.invalidateQueries({ queryKey: ["working-policy-resolve", employeeId] });
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="section-gap">
      <Card
        t="Working arrangement policy"
        s="Precedence: Employee override > Department group > Organisation default"
        a={
          isAdmin ? (
            <Btn
              l={saving ? "Saving..." : "Save override"}
              i="check"
              c="primary sm"
              disabled={saving || isLoading}
              on={handleSaveOverride}
            />
          ) : undefined
        }
      >
        {resolution?.conflict ? (
          <div
            className="notice"
            style={{
              background: "#fef2f2",
              borderColor: "#fecaca",
              color: "#991b1b",
              marginBottom: 14,
            }}
          >
            <I n="alert" />
            <div>
              <strong>Policy conflict detected:</strong> {resolution.message || "Multiple group policies apply to this employee's department."}
              {Array.isArray(resolution.conflicting_policies) && resolution.conflicting_policies.length > 0 && (
                <div style={{ marginTop: 4 }}>
                  Conflicting policies: {resolution.conflicting_policies.map((cp) => cp.name).join(", ")}. Select an explicit override below or remove the duplicate department assignment in Settings.
                </div>
              )}
            </div>
          </div>
        ) : resolvedPolicy ? (
          <div className="task-details-card" style={{ marginBottom: 14 }}>
            <Prop l="Effective policy" v={`${resolvedPolicy.name} (v${resolvedPolicy.version})`} />
            <Prop l="Resolved via" v={sourceLabel(resolution?.source)} />
            <Prop l="Time zone" v={resolvedPolicy.iana_timezone} />
            <Prop
              l="Planned / Max cap"
              v={`${Math.round((resolvedPolicy.planned_duration_seconds / 3600) * 10) / 10}h / ${Math.round((resolvedPolicy.max_continuous_seconds / 3600) * 10) / 10}h (Grace ${resolvedPolicy.log_grace_minutes}m)`}
            />
          </div>
        ) : isLoading ? (
          <small style={{ display: "block", marginBottom: 12 }}>Loading effective policy...</small>
        ) : null}

        {isAdmin && (
          <div className="form-grid">
            <Field
              l="Employee policy override"
              s="Choose a specific policy for this person, or keep 'Inherit' to follow their department or organisation default."
            >
              <select
                aria-label="Employee policy override"
                value={dropdownValue}
                onChange={(ev) => setSelectedOverrideId(ev.target.value)}
                style={{
                  width: "100%",
                  height: 38,
                  padding: "0 10px",
                  borderRadius: 8,
                  border: "1px solid #dcdcde",
                  background: "#fff",
                  fontSize: 13,
                }}
              >
                <option value="__inherit__">Inherit from Department / Organisation Default</option>
                {activePolicies.map((pol) => (
                  <option key={pol.id} value={pol.id}>
                    {pol.name} ({pol.iana_timezone})
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
      </Card>
    </div>
  );
}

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
      {e?.id && e.role !== "client" && (
        <WorkingPolicyOverrideCard employeeId={e.id} isAdmin={Boolean(d.isAdmin)} />
      )}
      <div className="grid2 section-gap">
        <Card t={low(t(`${k}summaryTitle`))} s={t(`${k}governanceSub`)}><div className="task-details-card"><Prop l={t(`${k}accountStatus`)} v={tx(cap(e.status))} /><Prop l={low(t(`${k}appRole`))} v={tx(e.role === "hr_manager" ? "HR Manager" : cap(e.role))} /><Prop l={t(`${k}remote`)} v={onOff(d.employeeRemoteAccess)} />{timerEligible && <Prop l={low(t(`${k}loggingMode`))} v={t(`${k}${d.employeeTaskTimerEnabled ? "taskTimer" : "manualLoggedHours"}`)} />}{showRequireAssignedTasks && <Prop l={low(t(`${k}requireAssignedTasks`))} v={onOff(d.employeeRestrictLogs)} />}<Prop l={low(t(`${k}leaveOverride`))} v={t(`${k}${d.employeeIsOnLeave ? "onLeave" : "working"}`)} /></div>
          <div className="notice section-gap"><I n="info" />{t(`${k}governanceNotice`)}</div></Card>
        {d.isAdmin && !d.isOwnProfile && <div className="section-gap"><Card t={low(t(`${p}securityTitle`))} s={t(`${p}securitySub`)}><div className="form-grid">
          <Field l={low(t(`${p}newPassword`))}><PasswordInput value={d.adminNewPassword} onChange={(x) => d.setAdminNewPassword(x.target.value)} placeholder={t(`${p}newPasswordPlaceholder`)} aria-label={t(`${p}newPassword`)} autoComplete="new-password" showStrength /></Field>
          <Field l={low(t(`${p}confirmPassword`))}><PasswordInput value={d.adminConfirmPassword} onChange={(x) => d.setAdminConfirmPassword(x.target.value)} placeholder={t(`${p}confirmPasswordPlaceholder`)} aria-label={t(`${p}confirmPassword`)} autoComplete="new-password" /></Field></div>
          {d.adminPwError && <p className="danger" style={{ marginTop: 10 }}>{d.adminPwError}</p>}
          <div style={{ marginTop: 15 }}><Btn l={low(t(`${p}${d.settingPassword ? "updating" : "updatePassword"}`))} i="shield" c="primary" disabled={d.settingPassword} on={d.handleUpdatePassword} /></div></Card></div>}
      </div>
    </div>
  );
}
