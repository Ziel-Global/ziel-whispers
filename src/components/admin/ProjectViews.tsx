// Projects, clients and the project page of the admin portal. Pages keep their data and actions; these only draw them.
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { addDays, format, startOfWeek } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { translateError } from "@/lib/errorTranslator";
import { formatDate } from "@/lib/formatters";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { hasRichContent, stripHtml, toSlug } from "@/lib/utils";
import { Avt, Btn, Card, Dots, Empty, GhostBtn, HEALTH, Head, HealthPill, I, IconBtn, Menu, PBar, PIcon, Pill, RecordHead, RecordTop, Row, Seg, StatCard, Stats, Switch, Legend, Table, Tabs, cap, chartText, csv, hrs, loc, num, pc, tx, useForms, type Item } from "./kit";
import { barChart, donut } from "./art";
import { useProjectMetrics, type ProjectMetric } from "./useAdminData";

const url = (p: any, q = "") => `/projects/${toSlug(p.name)}${q}`;
const health = (k?: string | null) => HEALTH[k || ""] || "Not assessed";
const day = (d?: string | null, f = "d MMM") => (d ? formatDate(new Date(d.slice(0, 10) + "T00:00:00"), f) : "—");
const hoursOf = (logs: any[]) => logs.reduce((s, l) => s + Number(l.hours || 0), 0);
const Team = ({ l }: { l: any[] }) => <div className="avatars">{l.slice(0, 3).map((u, i) => <Avt key={u.id} n={loc(u)} src={u.avatar_url} s="sm" k={i} />)}{l.length > 3 && <span className="avatar sm">+{num(l.length - 3)}</span>}</div>;

export const ProjectCard = ({ p, m, i, client, open, foot }: { p: any; m: ProjectMetric; i?: number; client: string; open: () => void; foot?: ReactNode }) => (
  <div className="card project-card" role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && open()} onClick={open}><div className="between"><PIcon n={p.name} i={i} /><HealthPill k={m.health} /></div><h3>{loc(p, "name")}</h3><p>{[client, loc(m.manager)].filter(Boolean).join(" · ")}</p>
    <div className="between" style={{ margin: "17px 0 7px" }}><small>{tx("Task progress")}</small><strong>{num(`${m.pct}%`)}</strong></div><PBar v={m.pct} t={m.health === "at_risk" ? "amber" : ""} />
    <div className="between" style={{ marginTop: 14 }}><Team l={m.all} /><span className="muted" style={{ fontSize: 11 }}><I n="calendar" sm /> {num(p.end_date || "—")}</span></div>{foot}</div>
);

export function ProjectsView({ projects, loading, onEdit, onDelete }: { projects: any[]; loading: boolean; onEdit: (p: any) => void; onDelete: (id: string) => void }) {
  const nav = useNavigate(), pm = useProjectMetrics(), forms = useForms(), [tab, setTab] = useState("all"), [view, setView] = useState("List");
  useLanguage();
  const at = (...k: string[]) => pm.active.filter((p: any) => k.includes(pm.get(p.id).health || "")).length, open = (p: any) => nav(url(p)), index = new Map(projects.map((p, i) => [p.id, i])), client = (p: any) => loc(p.clients, "name") || tx("Internal");
  const rows = projects.filter((p) => tab === "all" || p.status === tab), clients = [...new Set(projects.map((p) => p.clients?.name).filter(Boolean))] as string[];
  return (
    <div className="z1">
      <Head t="Projects" s="Manage your delivery portfolio, teams and project health."><Btn l="New project" i="plus" c="primary" on={() => forms.open("project")} /></Head>
      <Stats items={[{ l: "Active projects", v: pm.active.length, s: "In delivery", i: "briefcase", t: "orange" }, { l: "On track", v: at("on_track"), s: "Healthy delivery", i: "checkcircle", t: "green" }, { l: "At risk", v: at("at_risk", "delayed"), s: "Requires review", i: "alert", t: "red" }, { l: "Completed", v: projects.filter((p) => p.status === "completed").length, s: "Delivered projects", i: "target", t: "blue" }]} />
      <div className="section-gap">
        <div className="between"><Tabs cur={tab} on={setTab} items={[{ k: "all", l: "All projects", i: "layers" }, { k: "active", l: "Active", i: "play" }, { k: "on_hold", l: "On Hold", i: "pause" }, { k: "completed", l: "Completed", i: "checkcircle" }, { k: "archived", l: "Archived", i: "folder" }]} /><Seg cur={view} on={setView} items={[{ l: "List", i: "list" }, { l: "Grid", i: "dashboard" }]} /></div>
        {view === "Grid" ? (rows.length ? <div className="project-cards">{rows.map((p) => <ProjectCard key={p.id} p={p} m={pm.get(p.id)} i={index.get(p.id)} client={client(p)} open={() => open(p)} />)}</div> : <Empty t="No matching projects" s="Try another filter." i="briefcase" />)
          : <Table name="projects" loading={loading} ph="Search projects..." rows={rows} onRow={open}
            act={(p) => <Dots l="Project actions" items={[{ i: "briefcase", l: "Open project", on: () => open(p) }, { i: "list", l: "View tasks", on: () => nav(url(p, "?tab=tasks")) }, { i: "edit", l: "Edit project", on: () => onEdit(p) }, { i: "plus", l: "Add task", on: () => forms.open("task", p.id) }, { i: "trash", l: "Delete project", on: () => onDelete(p.id), danger: true }]} />}
            filters={[{ all: "All health", opts: [...Object.values(HEALTH), "Not assessed"], f: (p) => health(pm.get(p.id).health) }, { all: "All clients", opts: clients, f: (p) => p.clients?.name }]}
            cols={[
              { h: "Project", v: (p) => `${loc(p, "name")} ${client(p)}`, c: (p) => <div className="flex"><PIcon n={p.name} i={index.get(p.id)} /><div className="grow"><div className="main-cell">{loc(p, "name")}</div><div className="cell-sub">{client(p)}</div></div></div> },
              { h: "Project manager", v: (p) => loc(pm.get(p.id).manager), c: (p) => { const m = pm.get(p.id).manager; return m ? <div className="flex"><Avt n={loc(m)} src={m.avatar_url} s="sm" />{loc(m)}</div> : "—"; } },
              { h: "Team", flat: true, v: (p) => pm.get(p.id).all.map((u) => loc(u)).join(", "), c: (p) => <Team l={pm.get(p.id).all} /> },
              { h: "Progress", v: (p) => pm.get(p.id).pct, c: (p) => <div style={{ minWidth: 95 }}><div className="between" style={{ marginBottom: 5 }}><small>{tx("Tasks")}</small><strong>{num(`${pm.get(p.id).pct}%`)}</strong></div><PBar v={pm.get(p.id).pct} /></div> },
              { h: "Due date", v: (p) => p.end_date }, { h: "Health", v: (p) => tx(health(pm.get(p.id).health)), c: (p) => <HealthPill k={pm.get(p.id).health} /> }, { h: "Status", v: (p) => tx(cap(p.status)), c: (p) => <Pill l={cap(p.status)} /> }, { h: "Created", v: (p) => p.created_at?.slice(0, 10) },
            ]} />}
      </div>
    </div>
  );
}

const WORST = ["delayed", "at_risk", "on_track"];
export function ClientsView({ clients, loading, counts, onAdd, onOpen, onEdit, onArchive, onDelete, sel }: { clients: any[]; loading: boolean; counts?: Record<string, number>; onAdd: () => void; onOpen: (c: any) => void; onEdit: (c: any) => void; onArchive: (id: string, status: string) => void; onDelete: (id: string) => void; sel: { ids: Set<string>; set: (s: Set<string>) => void; del?: () => void } }) {
  const pm = useProjectMetrics(), index = new Map(clients.map((c, i) => [c.id, i]));
  useLanguage();
  /** A client is as healthy as its worst active project. */
  const state = (id: string) => WORST.find((k) => pm.active.some((p: any) => p.client_id === id && pm.get(p.id).health === k)) || null;
  return (
    <div className="z1">
      <Head t="Clients" s="Manage client relationships, contacts and delivery portfolios."><Btn l="New client" i="plus" c="primary" on={onAdd} /></Head>
      <Stats items={[{ l: "Total clients", v: clients.length, s: "Client organisations", i: "building", t: "orange" }, { l: "Active relationships", v: clients.filter((c) => c.status === "active").length, s: "Engaged accounts", i: "checkcircle", t: "green" }, { l: "Client projects", v: pm.projects.filter((p: any) => p.client_id).length, s: "Across all clients", i: "briefcase", t: "blue" }, { l: "At-risk projects", v: pm.atRisk, s: "Review required", i: "alert", t: "red" }]} />
      <div className="section-gap"><Table name="clients" loading={loading} ph="Search clients or contacts..." rows={clients} check={sel} filters={[{ all: "All statuses", opts: [["active", "Active"], ["inactive", "Inactive"], ["archived", "Archived"]], f: (c) => c.status }]}
        onRow={onOpen} act={(c) => <Dots l="Client actions" items={[{ i: "external", l: "View client", on: () => onOpen(c) }, { i: "edit", l: "Edit client", on: () => onEdit(c) }, { i: "folder", l: c.status === "archived" ? "Restore client" : "Archive client", on: () => onArchive(c.id, c.status) }, { i: "trash", l: "Delete client", on: () => onDelete(c.id), danger: true }]} />}
        cols={[
          { h: "Client", v: (c) => `${loc(c, "name")} ${loc(c, "industry")}`, c: (c) => <div className="flex"><PIcon n={c.name} i={index.get(c.id)} /><div><div className="main-cell">{loc(c, "name")}</div><div className="cell-sub">{loc(c, "industry")}</div></div></div> },
          { h: "Contact", v: (c) => `${loc(c, "contact_name")} ${c.contact_email || ""}`, c: (c) => (c.contact_name || c.contact_email ? <div className="flex"><Avt n={c.contact_name || c.contact_email} s="sm" /><div><div>{loc(c, "contact_name")}</div><div className="cell-sub">{c.contact_email}</div></div></div> : "—") },
          { h: "Location", v: (c) => c.contact_phone, c: (c) => <span dir="ltr">{num(c.contact_phone || "—")}</span> }, { h: "Projects", v: (c) => counts?.[c.id] || 0, c: (c) => num(counts?.[c.id] || 0) },
          { h: "Delivery health", v: (c) => tx(health(state(c.id))), c: (c) => <HealthPill k={state(c.id)} /> }, { h: "Status", v: (c) => tx(cap(c.status)), c: (c) => <Pill l={cap(c.status)} /> }, { h: "Created", v: (c) => c.created_at?.slice(0, 10) },
        ]} /></div>
    </div>
  );
}

export function ClientDetail({ c, i, onBack, onEdit }: { c: any; i: number; onBack: () => void; onEdit: () => void }) {
  const nav = useNavigate(), pm = useProjectMetrics(), [tab, setTab] = useState("overview"), list: any[] = pm.projects.filter((p: any) => p.client_id === c.id), none = <Empty t="No projects yet" i="briefcase" />;
  const rows = (s: (p: any) => string) => (list.length ? list.map((p) => <Row key={p.id} i="briefcase" c="orange" t={loc(p, "name")} s={s(p)} r={<HealthPill k={pm.get(p.id).health} />} on={() => nav(url(p))} />) : none);
  return (
    <div className="z1">
      <RecordTop back="Back to clients" label="Client workspace" onBack={onBack} />
      <RecordHead t={loc(c, "name")} sub={[loc(c, "industry"), c.contact_phone].filter(Boolean).join(" · ")} id={<PIcon n={c.name} i={i} />} badges={<Pill l={cap(c.status)} />} meta={[]}><Btn l="Edit client" i="edit" on={onEdit} /></RecordHead>
      <Tabs cur={tab} on={setTab} items={[{ k: "overview", l: "Overview", i: "dashboard" }, { k: "projects", l: "Projects", i: "briefcase" }, { k: "contacts", l: "Contacts", i: "users" }, { k: "activity", l: "Activity", i: "audit" }]} />
      {tab === "overview" && <>
        <Stats items={[{ l: "Projects", v: list.length, s: "Total engagements", i: "briefcase", t: "orange" }, { l: "Active projects", v: list.filter((p) => p.status === "active").length, s: "In delivery", i: "target", t: "green" }, { l: "Delivery risks", v: list.filter((p) => p.status === "active" && pm.risky(p.id)).length, s: "Needs review", i: "alert", t: "red" }]} />
        <div className="grid2 section-gap"><Card t="Client projects" s="Portfolio overview">{rows((p) => loc(pm.get(p.id).manager) || tx("No project manager"))}</Card>
          <Card t="Relationship details"><Row i="user" c="blue" t={loc(c, "contact_name") || "—"} s={tx("Primary contact")} /><Row i="mail" c="orange" t={c.contact_email || "—"} s={tx("Email address")} /><Row i="location" c="green" t={c.contact_phone || "—"} s={tx("Location")} /><Row i="building" c="blue" t={loc(c, "industry") || "—"} s={tx("Industry")} /></Card></div>
        {hasRichContent(c.notes) && <div className="section-gap"><Card t="Notes"><p style={{ whiteSpace: "pre-wrap" }}>{stripHtml(loc(c, "notes"))}</p></Card></div>}</>}
      {tab === "projects" && (list.length ? <div className="project-cards">{list.map((p, k) => <ProjectCard key={p.id} p={p} m={pm.get(p.id)} i={k} client={loc(c, "name")} open={() => nav(url(p))} />)}</div> : none)}
      {tab === "contacts" && <Card t="Primary contacts" s="Client relationship owners" a={<Btn l="Edit contact" i="edit" c="sm" on={onEdit} />}><Row i="user" c="orange" t={loc(c, "contact_name") || "—"} s={c.contact_email || "—"} r={<Pill l="Primary" t="orange" dot={false} />} /></Card>}
      {tab === "activity" && <Card t="Client activity" s="Project and relationship updates">{rows((p) => tx("Project created · {{d}}", { d: day(p.created_at, "d MMM yyyy") }))}</Card>}
    </div>
  );
}

// ---- project page
/** [label, icon, page tab it opens, page tabs it covers] */
const TABS: [string, string, string, string[]][] = [["Overview", "dashboard", "overview", []], ["Tasks", "list", "tasks", ["action-items"]], ["Board", "board", "kanban", []], ["Timeline", "timeline", "timeline", []], ["Planning", "calendar", "phases", ["sprints"]], ["People", "users", "resources", ["clients"]], ["Insights", "chart", "stats", ["workload", "time", "delivery"]], ["Automation", "bolt", "automation-rules", ["automation-templates", "automation-run-history"]], ["Activity", "audit", "status-updates", []]];

export function ProjectTop({ p, health: state, tab, onTab, onBack, on, counts, statuses }: { p: any; health?: string | null; tab: string; onTab: (t: string) => void; onBack: () => void; on: Record<"settings" | "task" | "action" | "member" | "client" | "phase" | "sprint", () => void> & { export?: () => void; archive?: () => void; status: (s: string) => void }; counts: { tasks?: number }; statuses: string[] }) {
  const m = useProjectMetrics().get(p.id), cur = TABS.find((t) => t[2] === tab || t[3].includes(tab)) || TABS[0];
  return (
    <div className="z1">
      <RecordTop back="Back to projects" label="Project workspace" onBack={onBack} />
      <RecordHead t={loc(p, "name")} sub={[loc(p.clients, "name") || tx("Internal"), p.start_date && tx("Started {{d}}", { d: String(num(p.start_date)) })].filter(Boolean).join(" · ")} id={<PIcon n={p.name} />} badges={<><Pill l={cap(p.status)} /><HealthPill k={state} /></>}
        meta={[["user", loc(m.manager) || tx("No manager")], ["calendar", tx("Due {{d}}", { d: String(num(p.end_date || "—")) })], ["users", tx(m.all.length === 1 ? "{{n}} team member" : "{{n}} team members", { n: m.all.length })]]}>
        <Btn l="Project settings" i="settings" on={on.settings} /><Btn l="New task" i="plus" c="primary" on={on.task} />
        <Menu cls="btn square" label="More actions" items={[{ i: "plus", l: "Add action item", on: on.action }, { i: "users", l: "Add team member", on: on.member }, { i: "globe", l: "Add client member", on: on.client }, { i: "layers", l: "Add phase", on: on.phase }, { i: "calendar", l: "Add sprint", on: on.sprint }, null, ...statuses.filter((s) => s !== p.status && s !== "archived").map((s): Item => ({ i: "refresh", l: tx("Set status: {{s}}", { s: tx(cap(s)) }), on: () => on.status(s) })), null, { i: "download", l: "Export report", on: on.export }, ...(p.status !== "archived" ? [{ i: "folder", l: "Archive project", on: on.archive, danger: true }] : [])]}><I n="more" /></Menu>
      </RecordHead>
      <Tabs cur={cur[0]} on={(k) => onTab(TABS.find((t) => t[0] === k)![2])} items={TABS.map(([l, i]) => ({ k: l, l, i, n: l === "Tasks" ? counts.tasks : undefined }))} />
    </div>
  );
}

const BAR: Record<string, string> = { backlog: "", todo: "blue", in_progress: "amber", review: "purple", done: "green" };
const PILL: Record<string, string> = { in_progress: "blue", review: "amber", done: "green" };
const LANE: Record<string, string> = { backlog: "#85858b", todo: "#a1a1a7", in_progress: "#ec581f", review: "#6f6f77", done: "#16b960" };
type Work = { tasks: any[]; statuses: any[]; sprints: any[]; phases: any[] };
const doneSet = (statuses: any[]) => new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
const isDone = (t: any, done: Set<string>) => !!t.completed_at || done.has(t.status_id);
const who = (t: any) => t.users?.full_name || tx("Unassigned");
const text = (t: any) => stripHtml(loc(t, "description"));
const taskCount = (n: number) => tx(n === 1 ? "{{n}} task" : "{{n}} tasks", { n });

export function ProjectOverviewView({ project: p, tasks, statuses, sprints, logs, team, onTab, phasePct }: Omit<Work, "phases"> & { project: any; logs: any[]; team: any[]; onTab: (t: string) => void; phasePct: number }) {
  const nav = useNavigate(), manager = useProjectMetrics().get(p.id).manager, done = doneSet(statuses), ready = tasks.filter((t) => isDone(t, done)).length, pct = pc(ready, tasks.length), used = Math.round(hoursOf(logs) * 10) / 10, est = tasks.reduce((s, t) => s + Number(t.estimated_hours || 0), 0), budget = Number(p.budget_hours || 0);
  const n = (id: string) => tasks.filter((t) => t.status_id === id).length, most = Math.max(1, ...statuses.map((s) => n(s.id))), next = tasks.filter((t) => !isDone(t, done) && t.due_date).sort((a, b) => (a.due_date < b.due_date ? -1 : 1)).slice(0, 5);
  const cycles = sprints.filter((s) => s.status !== "completed").sort((a, b) => ((a.start_date || "") < (b.start_date || "") ? -1 : 1));
  return (
    <div className="z1">
      <Stats items={[{ l: "Tasks completed", v: `${ready} / ${tasks.length}`, s: tx("{{n}}% of tracked tasks", { n: pct }), i: "checkcircle", t: "green" }, { l: "Open tasks", v: tasks.length - ready, s: "Across all active stages", i: "list", t: "orange" }, { l: "Hours consumed", v: hrs(used), s: tx("{{n}}h estimated", { n: est }), i: "clock", t: "blue" }, { l: "Budget utilisation", v: budget ? `${pc(used, budget)}%` : "—", s: budget ? `${hrs(used)} / ${hrs(budget)}` : "No budget set", i: "dollar", t: "purple" }]} />
      <div className="layout-2-1 section-gap">
        <Card t="Delivery progress" s="Completed tasks divided by total tracked tasks" a={<GhostBtn l="Tasks" on={() => onTab("tasks")} />}>
          <div className="flex" style={{ gap: 16 }}><div style={{ minWidth: 94 }}><strong style={{ fontSize: 34, letterSpacing: -1 }}>{num(`${pct}%`)}</strong><p className="muted">{tx("Completed")}</p></div><div className="grow"><PBar v={pct} t="green" /><div className="between" style={{ marginTop: 7 }}><small>{tx("{{n}} complete", { n: ready })}</small><small>{tx("{{n}} total tracked tasks", { n: tasks.length })}</small></div></div></div><div className="divider" style={{ margin: "15px 0" }} />
          <div className="stack" style={{ gap: 13 }}>{statuses.map((s) => <div key={s.id}><div className="between" style={{ marginBottom: 6 }}><span style={{ fontSize: 12, fontWeight: 550 }}>{loc(s, "name")}</span><strong style={{ fontSize: 12 }}>{taskCount(n(s.id))}</strong></div><PBar v={pc(n(s.id), most)} t={BAR[s.category]} /></div>)}</div>
          <div className="notice section-gap"><I n="info" />{tx("Progress is based on completed tasks; time and budget consumption are shown separately. Sprints completed by phase: {{n}}%.", { n: phasePct })}</div></Card>
        <Card t="Upcoming work" s="Open tasks and due dates">{next.length ? next.map((t) => <Row key={t.id} i="checkcircle" c={t.priority === "high" ? "orange" : "blue"} t={loc(t, "title")} s={`${who(t)} · ${num(t.due_date)}`} r={<Pill dot={false} l={cap(t.priority)} />} on={() => onTab("tasks")} />) : <Empty t="No upcoming work" s="There are no open tasks." i="checkcircle" />}</Card>
      </div>
      <div className="grid2 section-gap">
        <Card t="Sprint overview" s="Current delivery cycle">{cycles.length ? cycles.map((s) => <Row key={s.id} i="calendar" c={s.status === "active" ? "orange" : "blue"} t={loc(s, "name")} s={`${day(s.start_date, "d MMMM")} – ${day(s.end_date, "d MMMM")} · ${taskCount(tasks.filter((t) => t.sprint_id === s.id).length)}`} r={<Pill l={s.status === "active" ? "In Progress" : "Planned"} />} on={() => onTab("phases")} />) : <Empty t="No sprints yet" i="calendar" />}</Card>
        <Card t="Project team" s="Assigned members" a={<GhostBtn l="View team" on={() => onTab("resources")} />}>{team.length ? team.map((m) => <div key={m.id} className="list-row clickable" onClick={() => nav(`/employees/${m.user_id}`)}><Avt n={m.users?.full_name} src={m.users?.avatar_url} /><div className="grow"><h4>{m.users?.full_name}</h4><small>{m.users?.designation}</small></div><span className="pill">{tx(m.user_id === manager?.id ? "Manager" : "Member")}</span></div>) : <Empty t="No team members yet" i="users" />}</Card>
      </div>
    </div>
  );
}

export function TasksView({ tasks, statuses, sprints, phases, logs, sel, action, on }: Work & { logs: any[]; sel: { ids: Set<string>; set: (s: Set<string>) => void; del?: () => void }; action: number; on: { view: (t: any) => void; edit: (t: any) => void; del: (id: string) => void; timeline: (id: string) => void; bulk: () => void; parent: () => void; items: () => void } }) {
  useLanguage();
  const by = (l: any[]) => new Map(l.map((x) => [x.id, x])), st = by(statuses), sp = by(sprints), ph = by(phases), spent = new Map<string, number>();
  logs.forEach((l) => l.task_id && spent.set(l.task_id, (spent.get(l.task_id) || 0) + Number(l.hours || 0)));
  const stage = (t: any) => loc(st.get(t.status_id), "name") || "—", used = (t: any) => spent.get(t.id) || 0, people = [...new Map(tasks.filter((t) => t.assigned_to).map((t) => [t.assigned_to, who(t)])).entries()] as [string, string][];
  return (
    <div className="z1"><Table name="tasks" ph="Search tasks, ID or assignee..." rows={tasks} onRow={on.view} check={sel}
      filters={[{ all: "All statuses", opts: statuses.map((s) => [s.id, loc(s, "name")] as [string, string]), f: (t) => t.status_id }, { all: "All priorities", opts: [["high", "High"], ["medium", "Medium"], ["low", "Low"]], f: (t) => t.priority }, { all: "All sprints", opts: sprints.map((s) => [s.id, loc(s, "name")] as [string, string]), f: (t) => t.sprint_id }, { all: "All assignees", opts: people, f: (t) => t.assigned_to }, { all: "All phases", opts: phases.map((s) => [s.id, loc(s, "title")] as [string, string]), f: (t) => t.phase_id }]}
      end={<Menu cls="btn sm" items={[{ i: "upload", l: "Bulk add tasks", on: on.bulk }, { i: "layers", l: "Add parent task", on: on.parent }, { i: "flag", l: tx("Action items ({{n}})", { n: action }), on: on.items }]}><I n="more" />{tx("More")}</Menu>}
      act={(t) => <Dots l="Task actions" items={[{ i: "eye", l: "Open task", on: () => on.view(t) }, { i: "timeline", l: "View in timeline", on: () => on.timeline(t.id) }, { i: "edit", l: "Edit task", on: () => on.edit(t) }, { i: "trash", l: "Delete task", on: () => on.del(t.id), danger: true }]} />}
      cols={[
        { h: "Task", v: (t) => loc(t, "title"), c: (t) => { const s = [loc(ph.get(t.phase_id), "title") || tx("No phase"), text(t)].filter(Boolean).join(" · "); return <div><div className="main-cell" style={{ maxWidth: 265 }} title={loc(t, "title")}>{loc(t, "title")}</div><div className="cell-sub" style={{ maxWidth: 265, overflow: "hidden", textOverflow: "ellipsis" }} title={s}>{s}</div></div>; } },
        { h: "Status", v: stage, c: (t) => <Pill l={stage(t)} t={PILL[st.get(t.status_id)?.category] || ""} /> },
        { h: "Priority", v: (t) => tx(cap(t.priority)), c: (t) => <span className={`flex ${t.priority === "high" ? "danger" : t.priority === "medium" ? "warning" : "muted"}`}><I n="flag" />{tx(cap(t.priority))}</span> },
        { h: "Assignee", v: who, c: (t) => <div className="flex"><Avt n={who(t)} s="sm" />{who(t)}</div> }, { h: "Sprint", v: (t) => loc(sp.get(t.sprint_id), "name") },
        { h: "Due date", v: (t) => t.due_date, c: (t) => <span className="flex">{num(t.due_date || "—")}{t.is_flagged && <Pill l="Flagged" />}</span> },
        { h: "Time", v: used, c: (t) => <div style={{ minWidth: 75 }}><div className="between" style={{ marginBottom: 5 }}><small>{hrs(used(t))} / {hrs(Number(t.estimated_hours || 0))}</small></div><PBar v={pc(used(t), Number(t.estimated_hours || 0))} /></div> },
      ]} /></div>
  );
}

export function BoardView({ tasks, statuses, sprints, phases, onAdd, onView }: Work & { onAdd: () => void; onView: (t: any) => void }) {
  const [f, setF] = useState(["", "", "", ""]), name = (l: any[], id: string, field: string) => loc(l.find((x) => x.id === id), field);
  const filters: [string, [string, string][], string][] = [["All priorities", [["high", tx("High")], ["medium", tx("Medium")], ["low", tx("Low")]], "priority"], ["All sprints", sprints.map((s) => [s.id, loc(s, "name")]), "sprint_id"], ["All phases", phases.map((s) => [s.id, loc(s, "title")]), "phase_id"], ["All assignees", [...new Map(tasks.filter((t) => t.assigned_to).map((t) => [t.assigned_to, who(t)])).entries()] as [string, string][], "assigned_to"]];
  const list = tasks.filter((t) => filters.every((x, i) => !f[i] || t[x[2]] === f[i])), blocked = (t: any) => (t.blockers || []).filter((b: any) => b.status !== "resolved").length;
  return (
    <div className="z1">
      <div className="between wrap" style={{ marginBottom: 12 }}><div className="notice"><I n="info" />{tx("Open a task to change its status.")}</div><div className="flex wrap">{filters.map(([l, o], i) => <select key={l} className="select" aria-label={tx(l)} value={f[i]} onChange={(e) => setF(f.map((v, k) => (k === i ? e.target.value : v)))}><option value="">{tx(l)}</option>{o.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>)}<Btn l="New task" i="plus" c="primary" on={onAdd} /></div></div>
      <div className="board">{statuses.map((s) => { const l = list.filter((t) => t.status_id === s.id); return (
        <section key={s.id} className="lane"><div className="lane-header"><h3><i className="lane-dot" style={{ background: LANE[s.category] }} />{loc(s, "name")} <span className="pill" style={{ fontSize: 10, padding: "2px 5px" }}>{num(l.length)}</span></h3><IconBtn l="Create task" i="plus" on={onAdd} /></div>
          {l.map((t) => <div key={t.id} className="kanban-card" role="button" tabIndex={0} style={{ cursor: "pointer" }} onKeyDown={(e) => e.key === "Enter" && onView(t)} onClick={() => onView(t)}><div className="between"><span className="mono muted">{name(sprints, t.sprint_id, "name") || tx("No sprint")}</span><Pill dot={false} l={cap(t.priority)} /></div><h4 title={text(t)}>{loc(t, "title")}</h4><small>{name(phases, t.phase_id, "title") || tx("No phase")} · {hrs(Number(t.estimated_hours || 0))}</small><div style={{ marginTop: 10 }}><PBar v={t.progress || 0} t={s.category === "done" ? "green" : ""} /></div>
            <div className="between meta-footer"><Avt n={who(t)} s="sm" /><span className="muted" style={{ fontSize: 10.5 }}><I n="calendar" sm /> {num(t.due_date?.slice(5) || "—")}</span><span className="muted" style={{ fontSize: 10.5 }} title={tx("Open blockers")}><I n="alert" sm /> {num(blocked(t))}</span></div></div>)}
          <button type="button" className="btn ghost" style={{ width: "100%", border: "1px dashed #dedee2", color: "#777b86" }} onClick={onAdd}><I n="plus" /> {tx("Add task")}</button></section>); })}</div>
    </div>
  );
}

/** Delete button flow shared by phases and members: ask first, then run. */
function useConfirm() {
  const [c, setC] = useState<{ title: string; text: string; label: string; run: () => Promise<void> } | null>(null), [busy, setBusy] = useState(false);
  const ui: ReactNode = <ConfirmDialog open={!!c} onOpenChange={(o) => !o && setC(null)} title={c?.title || ""} description={c?.text || ""} confirmLabel={c?.label || ""} loading={busy} onConfirm={async () => { setBusy(true); try { await c?.run(); } finally { setBusy(false); setC(null); } }} />;
  return [setC, ui] as const;
}

export function PlanningView({ id, slug, phases, sprints, tasks, statuses, phaseProgress, on }: Work & { id: string; slug?: string; phaseProgress: Record<string, number>; on: { phase: () => void; sprint: () => void; phaseTasks: (p: any) => void; sprintTasks: (s: any) => void; editSprint: (s: any) => void; deleteSprint: (id: string) => void; sprints: () => void } }) {
  const nav = useNavigate(), qc = useQueryClient(), { t } = useTranslation(["projectDetail", "common"]), [ask, dialog] = useConfirm(), done = doneSet(statuses);
  const removePhase = (p: any) => ask({ title: t("phases.deleteTitle"), text: t("phases.deleteDesc"), label: t("phases.deletePhase"), run: async () => {
    const { error } = await supabase.from("project_phases").delete().eq("id", p.id);
    if (error) { toast.error(translateError(error)); return; }
    toast.success(t("phases.deletedToast")); qc.invalidateQueries({ queryKey: ["project-phases", id] });
  } });
  return (
    <div className="z1"><div className="grid2">
      <Card t="Phases" s="Delivery workstreams" a={<Btn l="Add phase" i="plus" c="sm" on={on.phase} />}>{phases.length ? phases.map((p) => {
        const l = tasks.filter((x) => x.phase_id === p.id), d = l.filter((x) => isDone(x, done)).length, ns = sprints.filter((s) => s.phase_id === p.id).length;
        return <div key={p.id} className="list-row"><div className="ico-box orange"><I n="layers" /></div><div className="grow"><div className="between"><h4>{loc(p, "title")}</h4><strong>{num(`${pc(d, l.length)}%`)}</strong></div><div style={{ marginTop: 7 }}><PBar v={pc(d, l.length)} /></div><small>{tx("{{a}} of {{b}} tasks", { a: d, b: l.length })} · {tx(ns === 1 ? "{{n}} sprint" : "{{n}} sprints", { n: ns })}, {tx("{{n}}% complete", { n: phaseProgress[p.id] || 0 })} · {tx("Due {{d}}", { d: String(num(p.due_date || "—")) })}</small></div>
          <Dots l="Phase actions" items={[{ i: "list", l: "View tasks", on: () => on.phaseTasks(p) }, { i: "edit", l: "Edit phase", on: () => nav(`/projects/${slug || id}/phases/${p.id}`) }, { i: "trash", l: "Delete phase", on: () => removePhase(p), danger: true }]} /></div>;
      }) : <Empty t="No phases yet" i="layers" />}</Card>
      <Card t="Sprints" s="Plan and review sprint delivery" a={<Btn l="New sprint" i="plus" c="sm" on={on.sprint} />}>{sprints.length ? sprints.map((s) => <div key={s.id} className="list-row"><div className={`ico-box ${s.status === "active" ? "orange" : "blue"}`}><I n="calendar" /></div><div className="grow"><h4>{loc(s, "name")}</h4><small>{taskCount(tasks.filter((x) => x.sprint_id === s.id).length)} · {day(s.start_date)} – {day(s.end_date)}</small></div><Pill l={s.status === "active" ? "In Progress" : cap(s.status)} />
        <Dots l="Sprint actions" items={[{ i: "list", l: "View tasks", on: () => on.sprintTasks(s) }, { i: "calendar", l: "Open sprint details", on: on.sprints }, { i: "edit", l: "Edit sprint", on: () => on.editSprint(s) }, { i: "trash", l: "Delete sprint", on: () => on.deleteSprint(s.id), danger: true }]} /></div>) : <Empty t="No sprints yet" i="calendar" />}</Card>
    </div>{dialog}</div>
  );
}

export function ProjectPeopleView({ project, team, clients, on }: { project: any; team: any[]; clients: any[]; on: { member: () => void; client: () => void } }) {
  const nav = useNavigate(), qc = useQueryClient(), { profile } = useAuth(), { t } = useTranslation(["projectDetail", "common"]), pm = useProjectMetrics(), [ask, dialog] = useConfirm(), active = new Set(pm.active.map((p: any) => p.id)), lead = pm.get(project.id).manager?.id;
  const load = (id: string) => new Set(pm.members.filter((m: any) => m.user_id === id && active.has(m.project_id)).map((m: any) => m.project_id)).size;
  const remove = (m: any, client: boolean) => ask({ title: t(client ? "resources.removeClientTitle" : "resources.removeTeamTitle"), text: t(client ? "resources.removeClientDesc" : "resources.removeTeamDesc"), label: t("resources.remove"), run: async () => {
    const { error } = await supabase.from("project_members").update({ removed_at: new Date().toISOString() }).eq("id", m.id);
    if (error) { toast.error(translateError(error)); return; }
    await supabase.from("audit_logs").insert({ actor_id: profile?.id, action: "project.member_removed", target_entity: "project_members", target_id: project.id, metadata: { user_id: m.user_id } });
    toast.success(t("resources.removedToast")); qc.invalidateQueries({ queryKey: ["project-members", project.id] }); qc.invalidateQueries({ queryKey: ["admin-project-metrics"] });
  } });
  const since = (m: any) => tx("Assigned {{d}}", { d: String(num(m.assigned_at?.slice(0, 10) || "—")) });
  return (
    <div className="z1"><div className="grid2">
      <Card t="Project team" s="Roles and allocations" a={<Btn l="Add member" i="plus" c="sm primary" on={on.member} />}>{team.length ? team.map((m) => <div key={m.id} className="list-row clickable" onClick={() => nav(`/employees/${m.user_id}`)}><Avt n={m.users?.full_name} src={m.users?.avatar_url} /><div className="grow"><h4>{m.users?.full_name}</h4><small>{[m.users?.designation, tx(load(m.user_id) === 1 ? "{{n}} active project" : "{{n}} active projects", { n: load(m.user_id) }), tx("{{h}} spent", { h: hrs(Number(m._hoursSpent || 0)) }), since(m)].filter(Boolean).join(" · ")}</small></div><span className="pill">{tx(m.user_id === lead ? "Manager" : "Member")}</span>
        <Dots l="Member actions" items={[{ i: "user", l: "Open profile", on: () => nav(`/employees/${m.user_id}`) }, { i: "trash", l: "Remove from project", on: () => remove(m, false), danger: true }]} /></div>) : <Empty t="No team members yet" i="users" />}</Card>
      <Card t="Client members" s="External users with project access" a={<Btn l="Manage access" i="settings" c="sm" on={on.client} />}>{clients.length ? clients.map((m) => <div key={m.id} className="list-row"><div className="ico-box blue"><I n="globe" /></div><div className="grow"><h4 className="truncate">{m.users?.full_name}</h4><small>{[loc(project.clients, "name"), since(m)].filter(Boolean).join(" · ")}</small></div><Pill l="Active" /><Dots l="Member actions" items={[{ i: "trash", l: "Remove access", on: () => remove(m, true), danger: true }]} /></div>) : <Empty t="No client members yet" i="lock" />}</Card>
    </div>{dialog}</div>
  );
}

/** Second row of tabs: [label, icon, page tab]. */
const INSIGHTS = [["Progress", "chart", "stats"], ["Workload", "users", "workload"], ["Time", "clock", "time"], ["Delivery", "target", "delivery"]], AUTOMATION = [["Rules", "bolt", "automation-rules"], ["Templates", "layers", "automation-templates"], ["Run history", "audit", "automation-run-history"]];
const SubTabs = ({ l, tab, onTab }: { l: string[][]; tab: string; onTab: (t: string) => void }) => <Seg nav cur={l.find((x) => x[2] === tab)![0]} on={(k) => onTab(l.find((x) => x[0] === k)![2])} items={l.map(([l, i]) => ({ l, i }))} />;
const STAGE: Record<string, string> = { backlog: "#cdd0d8", todo: "#a0a0a6", in_progress: "#ec581f", review: "#b6a69b", done: "#16b960" };
const html = (s: string) => ({ __html: chartText(s) });

/** Insights: the design's cards on top, the portal's own charts for that tab (children) below. */
export function InsightsView({ tab, onTab, tasks, statuses, logs, team, children }: Omit<Work, "sprints" | "phases"> & { tab: string; onTab: (t: string) => void; logs: any[]; team: any[]; children: ReactNode }) {
  const done = doneSet(statuses), ready = tasks.filter((t) => isDone(t, done)).length, time = tab === "time", load = team.map((m) => ({ id: m.id, name: m.users?.full_name, n: tasks.filter((t) => t.assigned_to === m.user_id).length })), most = Math.max(1, ...load.map((x) => x.n));
  const monday = startOfWeek(new Date(getPKTDateString() + "T00:00:00"), { weekStartsOn: 1 }), sum = (l: any[], k: string) => Math.round(l.reduce((s, x) => s + Number(x[k] || 0), 0) * 10) / 10;
  const weeks = [3, 2, 1, 0].map((k) => {
    const from = addDays(monday, -7 * k), a = format(from, "yyyy-MM-dd"), b = format(addDays(from, 7), "yyyy-MM-dd"), has = (d?: string | null) => !!d && d.slice(0, 10) >= a && d.slice(0, 10) < b, due = tasks.filter((t) => has(t.due_date));
    return { l: day(a), plan: time ? sum(due, "estimated_hours") : due.length, real: time ? sum(logs.filter((l) => has(l.log_date)), "hours") : tasks.filter((t) => has(t.completed_at)).length };
  }), top = Math.max(...weeks.flatMap((w) => [w.plan, w.real]));
  return (
    <>
      <div className="z1">
        <div className="between" style={{ marginBottom: 14, flexWrap: "wrap" }}><SubTabs l={INSIGHTS} tab={tab} onTab={onTab} /><Btn l="Export insights" i="download" c="sm" on={() => csv("Project_insights", [["Metric", "Value"], ["Tasks", tasks.length], ["Completed", `${pc(ready, tasks.length)}%`]])} /></div>
        <Stats items={[{ l: "Task completion", v: `${pc(ready, tasks.length)}%`, s: "Completed / total", i: "target", t: "green" }, { l: "Total effort", v: hrs(hoursOf(logs)), s: "Actual recorded effort", i: "clock", t: "orange" }, { l: "Remaining tasks", v: tasks.length - ready, s: "Open work", i: "list", t: "blue" }]} />
        <div className="grid2 section-gap">
          {tab === "workload" ? <Card t="Assignee workload" s="Tracked tasks in this project"><div className="stack" style={{ gap: 13 }}>{load.length ? load.map((x, i) => <div key={x.id}><div className="between" style={{ marginBottom: 6 }}><span style={{ fontSize: 12, fontWeight: 550 }}>{x.name}</span><strong style={{ fontSize: 12 }}>{taskCount(x.n)}</strong></div><PBar v={pc(x.n, most)} t={["", "blue", "green", "purple", "amber"][i % 5]} /></div>) : <Empty t="No team members yet" i="users" />}</div></Card>
            : <Card t="Stage distribution" s="Tracked tasks in this project"><div dangerouslySetInnerHTML={html(donut(statuses.map((s) => ({ name: loc(s, "name"), value: tasks.filter((t) => t.status_id === s.id).length, color: STAGE[s.category] || "#cdd0d8" })), tasks.length, tx("tasks"), 170))} /></Card>}
          <Card t={time ? "Estimated vs logged hours" : "Delivery throughput"} s="By week"><div dangerouslySetInnerHTML={html(barChart([{ name: tx("Planned"), data: weeks.map((w) => w.plan), color: "#dcdce0" }, { name: tx("Actual"), data: weeks.map((w) => w.real), color: "#ec581f" }], weeks.map((w) => w.l), { max: Math.max(4, Math.ceil(top / 4) * 4), height: 220 }))} /><Legend items={[["Planned", "#dcdce0"], ["Actual", "#ec581f"]]} /></Card>
        </div>
      </div>
      <div className="z1-sub" style={{ marginTop: 13 }}>{children}</div>
    </>
  );
}

const TRIGGER: Record<string, [string, string]> = { status_change: ["When a task's status changes", "bolt"], blocker_raised: ["When a blocker is reported", "alert"], blocker_resolved: ["When a blocker is resolved", "alert"], scheduled: ["On a recurring schedule", "calendar"] };
const RUN: Record<string, string> = { success: "green", failed: "red", condition_not_met: "amber" };

export function AutomationView({ tab, onTab, rules, runs, on }: { tab: string; onTab: (t: string) => void; rules: any[]; runs: any[]; on: { add: () => void; edit: (r: any) => void; del: (id: string) => void; toggle: (id: string, v: boolean) => void } }) {
  const [q, setQ] = useState(""), [st, setSt] = useState(""), [tr, setTr] = useState(""), [recent, setRecent] = useState(false), live = rules.filter((r) => r.status === "enabled").length;
  const list = rules.filter((r) => (!st || r.status === st) && (!tr || r.trigger_type === tr) && `${r.name} ${r.description || ""}`.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => (recent ? (b.updated_at || b.created_at || "").localeCompare(a.updated_at || a.created_at || "") : Number(b.priority || 0) - Number(a.priority || 0)));
  const pick = (l: string, v: string, set: (v: string) => void, opts: [string, string][]) => <select className="select" aria-label={tx(l)} value={v} onChange={(e) => set(e.target.value)}>{opts.map(([k, n]) => <option key={k} value={k}>{tx(n)}</option>)}</select>;
  const plain = (t: string, s: string, body: ReactNode) => <section className="card"><div className="au-card-head"><div><h2>{tx(t)}</h2><p>{tx(s)}</p></div></div>{body}</section>;
  return (
    <div className="z1">
      <div className="au-overview">{([["Automation rules", rules.length, "bolt", "In this project", "orange"], ["Enabled", live, "checkcircle", "Active rules", "green"], ["Draft / disabled", rules.length - live, "file", "Not active", "neutral"], ["Recorded runs", runs.length, "audit", "Execution history", "orange"]] as [string, number, string, string, string][]).map(([l, v, i, s, t]) => <StatCard key={l} x={{ l, v, i, s, t }} mini />)}</div>
      <div className="au-page-tabs"><SubTabs l={AUTOMATION} tab={tab} onTab={onTab} />{tab === "automation-rules" && <Btn l="Add rule" i="plus" c="primary" on={on.add} />}</div>
      {tab === "automation-templates" ? plain("Templates", "Reusable automation starter packs for common workflows", <div className="au-empty"><Empty t="No templates yet" s="Automation templates will appear here once they are available for this project." i="layers" /></div>)
        : tab === "automation-run-history" ? plain("Run history", "Recent automation executions for this project", runs.length ? <div className="card-body">{runs.map((r) => <Row key={r.id} i="audit" t={r.automation_rules?.name || tx("Unknown rule")} s={[r.triggered_at ? formatDate(new Date(r.triggered_at), "d MMM yyyy · HH:mm") : "—", r.error_message].filter(Boolean).join(" · ")} r={<Pill l={cap(r.result)} t={RUN[r.result] || ""} />} />)}</div> : <div className="au-empty"><Empty t="No runs yet" s="Execution history appears after rules run in the portal." i="audit" /></div>)
        : <>
          <div className="au-page-head"><div><h2>{tx("Automation rules")}</h2><p>{tx("Manage rules for this project.")}</p></div></div>
          <div className="card au-filterbar"><div className="searchbox"><I n="search" /><input type="search" aria-label={tx("Search rules...")} placeholder={tx("Search rules...")} value={q} onChange={(e) => setQ(e.target.value)} /></div>
            {pick("Rule status", st, setSt, [["", "All statuses"], ["enabled", "Enabled"], ["disabled", "Disabled"], ["draft", "Draft"]])}{pick("Trigger", tr, setTr, [["", "All triggers"], ...Object.entries(TRIGGER).map(([k, x]): [string, string] => [k, x[0]])])}{pick("Sort", recent ? "1" : "", (v) => setRecent(!!v), [["", "Priority"], ["1", "Recent"]])}
            <span className="spacer" /><span className="muted">{tx(list.length === 1 ? "{{n}} rule" : "{{n}} rules", { n: list.length })}</span></div>
          <div className="au-rule-list">{list.length ? list.map((r) => { const [name, icon] = TRIGGER[r.trigger_type] || [cap(r.trigger_type), "bolt"], nc = (r.conditions || []).length, na = (r.actions || []).length; return (
            <article key={r.id} className="card au-rule"><div className="au-rule-top"><div className="au-rule-icon"><I n={icon} /></div>
              <div className="grow au-rule-info"><div className="au-rule-title"><button type="button" onClick={() => on.edit(r)}>{r.name}</button><Pill l={cap(r.status)} t={r.status === "enabled" ? "green" : r.status === "draft" ? "amber" : ""} /></div><p>{r.description}</p><div className="au-rule-meta"><span><I n="flag" sm /> {tx("Priority {{n}}", { n: Number(r.priority || 0) })}</span><span><I n="link" sm /> {tx(r.allow_triggering_other_rules ? "Chaining on" : "Chaining off")}</span></div></div>
              <div className="au-rule-actions"><Switch l={r.name} v={r.status === "enabled"} on={(v) => on.toggle(r.id, v)} /><Btn l="Edit" i="edit" c="sm" on={() => on.edit(r)} /><Dots l="Rule actions" items={[{ i: "edit", l: "Edit rule", on: () => on.edit(r) }, null, { i: "trash", l: "Delete rule", on: () => on.del(r.id), danger: true }]} /></div></div>
              <div className="au-rule-flow"><span className="au-mini-node trigger"><I n={icon} sm />{tx(name)}</span><I n="arrowright" sm />{nc > 0 && <><span className="au-mini-node"><I n="filter" sm />{tx(nc === 1 ? "{{n}} condition · All match" : "{{n}} conditions · All match", { n: nc })}</span><I n="arrowright" sm /></>}<span className="au-mini-node action"><I n="bolt" sm />{tx(na === 1 ? "{{n}} action" : "{{n}} actions", { n: na })}</span></div></article>); })
            : <section className="card au-empty">{rules.length ? <Empty t="No matching rules" s="Try changing your search or filters." i="filter" /> : <Empty t="No automation rules yet" s="Create rules to automate project workflows when status changes or blockers are raised." i="bolt" a={<Btn l="Create your first rule" i="plus" c="primary" on={on.add} />} />}</section>}</div></>}
    </div>
  );
}
