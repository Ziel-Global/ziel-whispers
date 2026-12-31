import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { analyticsApi } from "@/lib/api/analytics";
import { useAuth } from "@/contexts/AuthContext";
import i18n from "@/i18n";
import { useLanguage } from "@/contexts/LanguageContext";
import { getPKTDateString, useWorkSettings } from "@/hooks/useWorkSettings";
import { formatDate, toArabicDigits } from "@/lib/formatters";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { toSlug } from "@/lib/utils";
import { isWorkingDay } from "@/lib/workingDays";
import { formatCompactDuration } from "@/components/employee/attendance/attendanceFormatting";
import { donut, lineChart } from "./art";
import { chartText, Btn, Card, GhostBtn, Head, HealthPill, I, IconBtn, PBar, PIcon, Pill, Row, Seg, Stats, cap, hm, hrs, loc, num, pc, tx, useForms, type Stat } from "./kit";
import { usePeople, useProjectMetrics } from "./useAdminData";

const shift = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const day = (d: string, f: string) => formatDate(new Date(d + "T00:00:00"), f);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const ACTIVITY: Record<string, [string, string]> = { leave: ["calendar", "orange"], wfh: ["home", "blue"], project: ["briefcase", "blue"], user: ["users", "blue"], employee: ["users", "blue"], attendance: ["clock", "orange"], task: ["checkcircle", "orange"], client: ["building", "blue"], log: ["file", "orange"], settings: ["settings", "blue"] };

const auditLabel = (action: string) => {
  const [k, w = ""] = String(action).split("."), text = `${cap(k)} ${cap(w).toLowerCase()}`.trim();
  return i18n.language === "en" ? text : String(i18n.t(`communication:audit.actions.${action}`, { defaultValue: text } as any));
};

export function DashboardView() {
  const nav = useNavigate(), forms = useForms(), { profile } = useAuth(), f = useTenantFeatures(), people = usePeople(), pm = useProjectMetrics(f.projects), [period, setPeriod] = useState("Week");
  const { expectedDailyHours } = useWorkSettings();
  useLanguage(); // redraw when the language changes
  const today = getPKTDateString(), monthStart = today.slice(0, 8) + "01", from = shift(today, -45);

  const { data } = useQuery({
    queryKey: ["admin-dashboard", profile?.tenant_id, today, f.logs, f.leave, f.audit],
    queryFn: async () =>
      analyticsApi.getAdminDashboardOverview({
        today,
        from,
        includeLogs: f.logs,
        includeLeave: f.leave,
        includeAudit: f.audit,
      }),
    refetchInterval: 60000,
  });
  const audit = data?.audit || [];
  const live = data?.liveSummary;

  const v = useMemo(() => {
    const staff: any[] = data?.staff || [], ids = new Set(staff.map((u) => u.id)), off = new Set(data?.holidays || []), logs: any[] = (data?.logs || []).filter((l: any) => ids.has(l.user_id));
    const onLeave = (d: string) => new Set((data?.leaves || []).filter((l: any) => l.status === "approved" && !l.hours && l.start_date <= d && l.end_date >= d && ids.has(l.user_id)).map((l: any) => l.user_id));
    /** Hours the team should log that day: joined, a working day for them, not a holiday, not on full-day leave. */
    const expected = (d: string, team = staff) => { if (off.has(d)) return 0; const away = onLeave(d); return team.filter((u) => (!u.join_date || u.join_date <= d) && !away.has(u.id) && isWorkingDay(d, u.working_days_of_week, u.working_days ?? 5)).length * expectedDailyHours; };
    const days: string[] = []; for (let d = today; days.length < (period === "Week" ? 7 : 22) && d >= from; d = shift(d, -1)) if (!off.has(d) && isWorkingDay(d)) days.unshift(d);
    const byDay = new Map<string, number>(); logs.forEach((l) => byDay.set(l.log_date, (byDay.get(l.log_date) || 0) + Number(l.hours)));
    const att = (data?.attendance || []).filter((a: any) => ids.has(a.user_id)), first = new Map<string, any>(); att.forEach((a: any) => { if (!first.has(a.user_id)) first.set(a.user_id, a); });
    const month: string[] = []; for (let d = monthStart; d <= today; d = shift(d, 1)) month.push(d);
    const util = [...new Set(staff.map((u) => u.department).filter(Boolean))].map((dep) => {
      const team = staff.filter((u) => u.department === dep), t = new Set(team.map((u) => u.id));
      return [dep, pc(sum(logs.filter((l) => l.log_date >= monthStart && t.has(l.user_id)).map((l) => Number(l.hours))), sum(month.map((d) => expected(d, team))))] as [string, number];
    });
    const here = [...first.values()], away = [...onLeave(today)].filter((x) => !first.has(x as string)).length;
    return { n: staff.length, days, logged: days.map((d) => byDay.get(d) || 0), exp: days.map((d) => expected(d)), here: here.length, remote: here.filter((a) => a.work_mode === "remote").length, late: att.filter((a: any) => a.is_late).length, away, util, joined: staff.filter((u) => u.join_date >= monthStart).length, pending: (data?.leaves || []).filter((l: any) => l.status === "pending").length + (data?.remote?.length || 0) };
  }, [data, today, from, monthStart, period, expectedDailyHours]);

  const busiest = [...v.util].sort((a, b) => b[1] - a[1])[0]?.[0], project = (p: any, tab = "") => nav(`/projects/${toSlug(p.name)}${tab}`);
  const stats: (Stat | false)[] = [
    { l: "Active workforce", v: v.n, s: "Internal employees", i: "users", t: "orange", d: v.joined ? tx("{{n}} this month", { n: v.joined }) : undefined, on: () => nav("/employees") },
    { l: "Attendance today", v: `${pc(v.here, v.n)}%`, s: tx("{{a}} of {{b}} employees", { a: v.here, b: v.n }), i: "clock", t: "green", on: () => nav("/attendance") },
    f.projects && { l: "Active projects", v: pm.active.length, s: tx("{{n}} require attention", { n: pm.atRisk }), i: "briefcase", t: "blue", on: () => nav("/projects") },
    f.leave && { l: "Pending approvals", v: v.pending, s: "Leave & remote work", i: "calendar", t: "orange", on: () => nav("/leave/requests") },
  ];
  const actions: (string[] | false)[] = [f.logs && ["file", tx("Daily logs"), "Review team submissions", "/logs/all"], f.leave && ["calendar", tx("{{n}} pending", { n: v.pending }), "Approve leave requests", "/leave/requests"]];

  return (
    <div className="z1">
      <Head t="Admin Dashboard" s="People, delivery and operations at a glance."><Btn l={tx("Today, {{d}}", { d: day(today, "d MMM") })} i="calendar" on={() => nav("/attendance")} />
        {f.projects && <Btn l="Create task" i="plus" c="primary" on={() => forms.open("task")} />}</Head>
      <section className="dashboard-hero">
        <div className="hero-summary"><div className="hero-calendar"><span>{day(today, "MMM")}</span><strong>{day(today, "d")}</strong></div><div className="grow"><h2 className="hero-date">{day(today, "EEEE, d MMMM yyyy")}</h2><div className="hero-note"><span className="pulse" /> {tx("System operational")}</div></div></div>
        <div className="hero-actions">{(actions.filter(Boolean) as string[][]).map(([i, a, b, to]) => <button key={to} type="button" className="hero-action" onClick={() => nav(to)}><span className="hero-action-icon"><I n={i} /></span><span className="hero-action-copy"><strong>{a}</strong><small>{tx(b)}</small></span><span className="hero-arrow"><I n="arrowright" sm /></span></button>)}</div>
      </section>
      <Stats link items={stats.filter(Boolean) as Stat[]} />
      {live && (
        <div className="section-gap">
          <Card
            t="Live operations & work status"
            s="Real-time attendance states and separated confirmed vs. unverified work today"
            a={<GhostBtn l="Open Team Activity" on={() => nav("/team-activity")} />}
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
              <div className="box" style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #e6e6e9", background: "#fafafa" }}>
                <small style={{ color: "#707076" }}>Active / Wrap-up</small>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>
                  {num(live.activeCount)} <span style={{ fontSize: 12, fontWeight: 500, color: "#a9720b" }}>/ {num(live.closingCount)} closing</span>
                </div>
                <small style={{ color: "#707076" }}>{num(live.onBreakCount)} on break · {num(live.autoClosedTodayCount)} auto-closed</small>
              </div>
              <div className="box" style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #e6e6e9", background: "#fafafa" }}>
                <small style={{ color: "#707076" }}>Running Timers</small>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>{num(live.runningTimersCount)}</div>
                <small style={{ color: "#707076" }}>Live task captures</small>
              </div>
              <div className="box" style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #d1fae5", background: "#ecfdf5" }}>
                <small style={{ color: "#065f46" }}>Confirmed Work Today</small>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2, color: "#047857" }}>
                  {formatCompactDuration(live.submittedSeconds + live.reconciledSeconds)}
                </div>
                <small style={{ color: "#065f46" }}>
                  Submitted {formatCompactDuration(live.submittedSeconds)} · Reconciled {formatCompactDuration(live.reconciledSeconds)}
                </small>
              </div>
              <div className="box" style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #dbeafe", background: "#eff6ff" }}>
                <small style={{ color: "#1e40af" }}>Saved Drafts</small>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2, color: "#1d4ed8" }}>
                  {num(live.draftLogsCount)} · {formatCompactDuration(live.draftSeconds)}
                </div>
                <small style={{ color: "#1e40af" }}>Awaiting submission</small>
              </div>
              <div className="box" style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #fde68a", background: "#fffbeb" }}>
                <small style={{ color: "#92400e" }}>Pending (Unverified)</small>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2, color: "#b45309" }}>
                  {num(live.pendingObligationsCount)} · {formatCompactDuration(live.pendingUnverifiedSeconds)}
                </div>
                <small style={{ color: "#92400e" }}>Not counted as confirmed</small>
              </div>
              <div
                className="box"
                role="button"
                tabIndex={0}
                onClick={() => nav("/exceptions")}
                onKeyDown={(e) => e.key === "Enter" && nav("/exceptions")}
                style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #fecaca", background: "#fef2f2", cursor: "pointer" }}
              >
                <small style={{ color: "#991b1b" }}>Missed-Log Backlog</small>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2, color: "#b91c1c" }}>
                  {num(live.openReconciliationCount)} open
                </div>
                <small style={{ color: "#991b1b" }}>
                  {num(live.missedObligationsCount)} missed · {formatCompactDuration(live.missedUnverifiedSeconds)} unverified
                </small>
              </div>
            </div>
          </Card>
        </div>
      )}
      <div className={`${f.logs ? "layout-2-1" : ""} section-gap`}>
        {f.logs && <Card t="Workforce activity" s="Hours logged against expected working hours" a={<Seg cur={period} on={setPeriod} items={[{ l: "Week", i: "calendar" }, { l: "Month", i: "calendar" }]} />}>
          <div className="chart-kpis"><div><small>{tx("Hours logged")}</small><strong>{hrs(sum(v.logged))}</strong></div><div><small>{tx("Coverage")}</small><strong className="chart-coverage">{num(`${pc(sum(v.logged), sum(v.exp))}%`)}</strong></div></div>
          {v.days.length > 0 && <div dir="ltr" dangerouslySetInnerHTML={{ __html: chartText(lineChart([{ name: tx("Logged hours"), color: "#ec581f", data: v.logged, area: true }, { name: tx("Expected hours"), color: "#9c9ca2", dashed: true, data: v.exp }], v.days.map((d, i) => (period === "Week" || i % 4 === 0 ? day(d, "d MMM") : "")), { suffix: "h", title: tx("Workforce activity") })) }} />}
          <div className="between"><div className="legend"><span><i className="legend-dot" style={{ background: "#ec581f" }} />{tx("Logged hours")}</span><span><i className="legend-dot" style={{ background: "#9c9ca2" }} />{tx("Expected hours")}</span></div><button type="button" className="link" onClick={() => nav("/reports")}>{tx("View report")} <I n="arrowright" sm /></button></div>
        </Card>}
        <Card t="Attendance breakdown" s="Today · Active workforce" a={<IconBtn l="Open attendance" i="external" on={() => nav("/attendance")} />}>
          <div dangerouslySetInnerHTML={{ __html: chartText(donut([{ name: tx("On-site"), value: v.here - v.remote, color: "#ec581f" }, { name: tx("Remote"), value: v.remote, color: "#94949b" }, { name: tx("On leave"), value: v.away, color: "#bfc0c4" }, { name: tx("Absent"), value: Math.max(0, v.n - v.here - v.away), color: "#dedee2" }], v.n, tx("employees"))) }} />
          <div className="divider" style={{ margin: "14px 0 12px" }} /><div className="between"><span className="muted" style={{ fontSize: 12 }}>{tx("Late arrivals")}</span><Pill t="amber" l={tx("{{n}} late", { n: v.late })} /></div>
        </Card>
      </div>
      {f.projects && <div className="layout-2-1 section-gap">
        <Card t="Project delivery" s="Active projects · Completion by task" a={<GhostBtn l="All projects" on={() => nav("/projects")} />}><div className="stack" style={{ gap: 0 }}>{pm.active.slice(0, 5).map((p: any, i: number) => { const m = pm.get(p.id); return (
          <div key={p.id} className="list-row clickable" role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && project(p)} onClick={() => project(p)}><PIcon n={p.name} i={i} /><div className="grow"><div className="between"><h4 className="truncate">{loc(p, "name")}</h4><strong style={{ fontSize: 11 }}>{num(`${m.pct}%`)}</strong></div><div style={{ marginTop: 7 }}><PBar v={m.pct} t={pm.risky(p.id) ? "amber" : ""} /></div></div><div style={{ width: 96, textAlign: "end" }}><HealthPill k={m.health} /></div></div>); })}</div></Card>
        <Card t="Needs your attention" s="Prioritised operational exceptions" a={<GhostBtn l="View alerts" on={() => nav("/analytics")} />}>
          <Row i="alert" c="red" t={tx("Project timeline at risk")} s={tx(pm.atRisk === 1 ? "{{n}} project requires review" : "{{n}} projects require review", { n: pm.atRisk })} r={<Pill l="High" />} on={() => nav("/projects")} />
          <Row i="calendar" c="orange" t={tx("{{n}} pending approvals", { n: v.pending })} s={tx("Leave and remote working")} r={<Pill l="Pending" />} on={() => nav("/leave/requests")} />
          {live && live.openReconciliationCount > 0 && (
            <Row
              i="shield"
              c="red"
              t={`${live.openReconciliationCount} missed-log exception${live.openReconciliationCount === 1 ? "" : "s"}`}
              s={`${formatCompactDuration(live.missedUnverifiedSeconds)} unverified awaiting manager review`}
              r={<Pill t="red" l="Review" />}
              on={() => nav("/exceptions")}
            />
          )}
          <Row i="clock" c="blue" t={tx("Outstanding daily logs")} s={live ? `${live.pendingObligationsCount} pending · ${live.draftLogsCount} drafts today` : tx("Review only after submission deadline")} r={<I n="right" sm />} on={() => nav("/logs/all")} />
          <Row i="users" c="green" t={tx("Review resource allocation")} s={`${busiest || tx("Teams")} · ${tx("Capacity review")}`} r={<I n="right" sm />} on={() => nav("/analytics/department")} />
        </Card>
      </div>}
      {f.logs && <div className="layout-3-2 section-gap">
        <Card t="Department utilisation" s="Actual allocated hours / available hours"><div className="stack" style={{ gap: 13 }}>{v.util.map(([d, n], i) => <div key={d}><div className="between" style={{ marginBottom: 6 }}><span style={{ fontSize: 12, fontWeight: 550 }}>{d}</span><strong style={{ fontSize: 12 }}>{num(`${n}%`)}</strong></div><PBar v={n} t={["", "blue", "green", "purple", "amber"][i % 5]} /></div>)}</div></Card>
        <Card t="Recent activity" s="Latest changes across your workspace" a={<GhostBtn l="Audit log" on={() => nav("/audit")} />}>{audit.slice(0, 3).map((a: any) => { const [k] = String(a.action).split("."), [i, c] = ACTIVITY[k] || ["file", "orange"]; return <Row key={a.id} i={i} c={c} t={auditLabel(a.action)} s={`${loc(people.by.get(a.actor_id)) || a.users?.full_name || tx("System")} · ${a.created_at?.slice(0, 10) === today ? "" : toArabicDigits(day(a.created_at.slice(0, 10), "d MMM")) + ", "}${hm(a.created_at)}`} r={<I n="right" sm />} on={() => nav("/audit")} />; })}</Card>
      </div>}
    </div>
  );
}
