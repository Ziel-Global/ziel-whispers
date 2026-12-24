// Full page of one task, in place of the popup the other roles keep. TaskModals owns the data and the actions.
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTaskCollaborators } from "@/hooks/useTaskCollaborators";
import { createTask } from "@/lib/createTask";
import { translateError } from "@/lib/errorTranslator";
import { formatDate, formatRelativeTime } from "@/lib/formatters";
import { buildTranslationsPayload, getFieldTranslation, validateLocalizedField } from "@/lib/localizedContent";
import { getAllowedTransitions, getInitialStatus } from "@/lib/workflow";
import { hasRichContent } from "@/lib/utils";
import { LocalizedInput } from "@/components/ui/localized-field";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { Avt, Btn, Dots, Drawer, Empty, I, IconBtn, Menu, PBar, Pill, cap, hrs, loc, num, pc, taskRef, tx, useForms, type Item } from "./kit";

type Props = {
  task: any; tasks: any[]; statuses: any[]; transitions: any[]; sprints: any[]; phases: any[]; members: any[]; project: any; logs: any[]; comments: any[]; deps: any[]; blockers: any[];
  commentForm: ReactNode; /** The open "link dependency" or "add blocker" form. */ popup: ReactNode; addDep: () => void; addBlocker: () => void;
  on: { open: (t: any) => void; edit: (t: any) => void; del: (id: string) => void; patch: (t: any, u: Record<string, any>) => Promise<boolean>; move: (t: any, to: string) => Promise<void>; resolve: (id: string) => void; removeDep: (id: string) => void; importSubtasks: () => void };
};
type Ask = { t: string; go: string; kind: "date" | "user" | "text"; v: string; loc?: string; min?: string; max?: string; opts?: [string, string][]; save: (v: string, l: string) => Promise<boolean> };

const TABS: [string, string][] = [["Overview", "dashboard"], ["Activity", "audit"], ["Comments", "message"], ["Time logs", "clock"], ["Attachments", "paperclip"], ["Dependencies", "link"], ["Blockers", "alert"]];
const PRIORITY: Record<string, string> = { high: "red", medium: "amber", low: "" };
const when = (d?: string | null) => (d ? formatDate(d.length > 10 ? new Date(d) : new Date(d + "T00:00:00"), "yyyy-MM-dd") : tx("Not set"));

const Prop = ({ i, l, items, on, children }: { i: string; l: string; items?: Item[]; on?: () => void; children: ReactNode }) => (
  <div className="property"><span className="property-label"><I n={i} sm />{tx(l)}</span>
    {items ? <Menu cls="property-value editable" label={l} items={items}>{children}<I n="down" sm /></Menu> : on ? <button type="button" className="property-value editable" aria-label={tx(l)} onClick={on}>{children}<I n="down" sm /></button> : <span className="property-value">{children}</span>}</div>
);

export function TaskPage({ task: t, tasks, statuses, transitions, sprints, phases, members, project, logs, comments, deps, blockers, commentForm, popup, addDep, addBlocker, on }: Props) {
  const { profile } = useAuth(), { language } = useLanguage(), qc = useQueryClient(), forms = useForms(), team = useTaskCollaborators(t.id);
  const [tab, setTab] = useState("Overview"), [ask, setAsk] = useState<Ask | null>(null), [busy, setBusy] = useState(false);
  const { data: past } = useQuery({
    queryKey: ["task-history", t.id],
    queryFn: async () => {
      const [h, u] = await Promise.all([
        supabase.from("task_status_history").select("id, from_status_id, to_status_id, changed_at, changed_by_type, users:users!task_status_history_changed_by_fkey(full_name)").eq("task_id", t.id).order("changed_at", { ascending: false }),
        t.created_by ? supabase.from("users").select("full_name").eq("id", t.created_by).maybeSingle() : { data: null, error: null },
      ]);
      if (h.error) throw h.error;
      return { history: (h.data || []) as any[], owner: (u.data as any)?.full_name as string | undefined };
    },
  });

  const status = statuses.find((s) => s.id === t.status_id), isDone = (x: any) => !!x.completed_at || statuses.find((s) => s.id === x.status_id)?.category === "done", done = isDone(t);
  const next = (x: any) => getAllowedTransitions(statuses, transitions, x.status_id, null, true), allowed = next(t), stages = statuses.filter((s) => !s.retired || s.id === t.status_id), at = stages.findIndex((s) => s.id === t.status_id);
  const finish = done ? allowed.find((s) => s.category === "in_progress") || allowed.find((s) => s.category !== "done") : allowed.find((s) => s.category === "done");
  const subs = tasks.filter((x) => x.parent_id === t.id), ready = subs.filter(isDone).length, parent = tasks.find((x) => x.id === t.parent_id), phase = phases.find((p) => p.id === t.phase_id), sprint = sprints.find((s) => s.id === t.sprint_id);
  const mine = logs.filter((l) => l.task_id === t.id || subs.some((s) => s.id === l.task_id)), spent = mine.reduce((n, l) => n + Number(l.hours || 0), 0), est = Number(t.estimated_hours || 0), used = pc(spent, est);
  const owner = members.find((m) => m.user_id === t.assigned_to)?.users?.full_name || t.users?.full_name, open = blockers.filter((b) => b.status !== "resolved").length;
  const ref = taskRef(t.id), title = loc(t, "title"), author = (c: any) => c.author?.full_name || tx(c.author_type === "ai" ? "AI" : c.author_type === "system" ? "System" : "Unknown");
  const stageName = (id: string | null) => loc(statuses.find((s) => s.id === id), "name") || "—";
  const moves = (past?.history || []).map((h) => ({ id: h.id, at: h.changed_at, who: h.users?.full_name || tx("System"), text: h.from_status_id ? tx("Moved task from {{a}} to {{b}}.", { a: stageName(h.from_status_id), b: stageName(h.to_status_id) }) : tx("Set the stage to {{a}}.", { a: stageName(h.to_status_id) }) }));
  const said = comments.map((c) => ({ id: c.id, at: c.created_at, who: author(c), body: loc(c, "body"), text: "" })), feed = [...said, ...moves].sort((a, b) => b.at.localeCompare(a.at));

  const refresh = () => qc.invalidateQueries({ queryKey: ["project-tasks", project?.id] });
  const run = async (f: () => Promise<unknown>) => { if (busy) return; setBusy(true); try { await f(); } catch (e) { toast.error(translateError(e)); } finally { setBusy(false); } };
  const patch = (u: Record<string, any>) => run(() => on.patch(t, u));
  const free = Object.fromEntries(["priority", "phase_id", "sprint_id", "assigned_to"].map((k) => [k, t[k]]));
  const add = (x: Record<string, any>) => createTask(project, profile, { title: t.title, description: null, estimated_hours: null, due_date: null, client_visible: t.client_visible, status_id: getInitialStatus(statuses)?.id || null, translations: null, ...(free as any), ...x }, refresh);

  const subtaskForm = (s?: any) => setAsk({
    t: s ? "Edit subtask" : "Add subtask", go: s ? "Save subtask" : "Add subtask", kind: "text", v: s?.title || "", loc: s ? getFieldTranslation(s.translations, "title", language) : "",
    save: async (v, l) => {
      const c = validateLocalizedField(v, l, language, { required: true });
      if (!c.valid) { toast.error(c.error); return false; }
      const translations = buildTranslationsPayload(s?.translations || null, language, { title: l });
      if (s) return on.patch(s, { title: v.trim(), translations });
      await add({ title: v.trim(), translations, parent_id: t.id });
      toast.success(tx("Subtask added"));
      return true;
    },
  });
  const tick = (s: any) => {
    const to = isDone(s) ? next(s).find((x) => x.category !== "done") : next(s).find((x) => x.category === "done");
    if (to) run(() => on.move(s, to.id));
    else toast.error(tx("The workflow does not allow this step from the subtask's current stage."));
  };
  const dateForm = (k: "start_date" | "due_date") => setAsk({ t: k === "due_date" ? "Update due date" : "Update start date", go: "Save date", kind: "date", v: t[k]?.slice(0, 10) || "", ...(k === "due_date" ? { min: t.start_date?.slice(0, 10) } : { max: t.due_date?.slice(0, 10) }), save: (v) => on.patch(t, { [k]: v || null }) });
  const copy = async () => { const s = `Ziel One · ${ref} · ${title}`; try { await navigator.clipboard.writeText(s); toast.success(tx("Task reference copied")); } catch { toast(s); } };
  const twin = () => run(async () => { await add({ title: tx("{{t}} (copy)", { t: t.title }), description: t.description, estimated_hours: subs.length ? null : t.estimated_hours, start_date: t.start_date, due_date: t.due_date, parent_id: t.parent_id }); toast.success(tx("Task duplicated")); });
  const logTime = () => forms.open("log", t.assigned_to || "");
  const actions: Item[] = [
    { i: "edit", l: "Edit task", on: () => on.edit(t) }, { i: "clock", l: "Log time", on: logTime }, { i: "copy", l: "Duplicate task", on: twin },
    ...(t.parent_id || done ? [] : [{ i: "upload", l: "Import subtasks", on: on.importSubtasks }]),
    ...(subs.length && !done ? [{ i: "checkcircle", l: t.require_subtasks_done ? "Allow completing with open subtasks" : "Require all subtasks to complete", on: () => patch({ require_subtasks_done: !t.require_subtasks_done }) }] : []),
    null, { i: "trash", l: "Delete task", on: () => on.del(t.id), danger: true },
  ];
  const pick = (k: string, list: [string | null, string][], icon: string, more: (v: any) => object = () => ({})): Item[] => list.map(([v, l]) => ({ i: (t[k] ?? null) === v ? "check" : icon, l, on: () => (t[k] ?? null) !== v && patch({ [k]: v, ...more(v) }) }));

  const entry = (e: any) => <div key={e.id} className="feed-item">{e.body != null ? <Avt n={e.who} /> : <div className="avatar" style={{ background: "#f1f1f3", color: "#858995" }}><I n="audit" sm /></div>}<div className="feed-content"><div className="feed-meta"><strong>{e.who}</strong><span>·</span>{formatRelativeTime(e.at)}{e.body == null && <span className="pill" style={{ fontSize: 9 }}>{tx("Activity")}</span>}</div><div className="feed-message">{e.body != null ? <RichTextDisplay content={e.body} /> : e.text}</div></div></div>;
  const top = (l: string, a: ReactNode) => <div className="between" style={{ marginBottom: 10 }}><h3>{tx(l)}</h3>{a}</div>;
  const addSub = <Btn l="Add subtask" i="plus" c="sm" on={() => subtaskForm()} disabled={done} />;

  const body = tab === "Overview" ? (
    <div className="task-overview">
      <section className="task-section"><div className="between"><h2 className="section-title"><I n="file" /> {tx("Description")}</h2><IconBtn l="Edit description" i="edit" on={() => on.edit(t)} /></div><div className="task-description">{hasRichContent(t.description) ? <RichTextDisplay content={loc(t, "description")} /> : tx("No description has been added.")}</div></section>
      {!t.parent_id && <section className="task-section"><div className="between"><h2 className="section-title"><I n="checkcircle" /> {tx("Subtasks")} <span className={`pill ${subs.length && ready === subs.length ? "green" : ""}`}>{num(`${ready}/${subs.length}`)}</span></h2>{addSub}</div>
        <div className="task-subtasks-summary"><div className="between" style={{ marginBottom: 7 }}><span className="muted" style={{ fontSize: 11.5 }}>{tx("{{a}} of {{b}} completed", { a: ready, b: subs.length })}</span><strong style={{ fontSize: 12 }}>{num(`${pc(ready, subs.length)}%`)}</strong></div><PBar v={pc(ready, subs.length)} t="green" /></div>
        <div style={{ marginTop: 7 }}>{subs.length ? subs.map((s) => <div key={s.id} className={`subtask-row ${isDone(s) ? "done" : ""}`}><input type="checkbox" aria-label={tx("Complete subtask")} checked={isDone(s)} disabled={busy} onChange={() => tick(s)} /><button type="button" className="grow task-subtitle" style={{ textAlign: "start" }} onClick={() => on.open(s)}>{loc(s, "title")}</button>{s.users?.full_name && <Avt n={s.users.full_name} s="sm" />}<Dots l="Subtask actions" items={[{ i: "edit", l: "Edit subtask", on: () => subtaskForm(s) }, { i: "trash", l: "Remove subtask", on: () => on.del(s.id), danger: true }]} /></div>) : <Empty t="No subtasks yet" s="Break the task into smaller steps." i="checkcircle" a={addSub} />}</div></section>}
      <section className="task-section"><div className="between"><h2 className="section-title"><I n="clock" /> {tx("Recent activity")}</h2><button type="button" className="link" onClick={() => setTab("Activity")}>{tx("View all")} <I n="arrowright" sm /></button></div>
        {feed.length ? feed.slice(0, 2).map((e) => <div key={e.id} className="list-row"><Avt n={e.who} s="sm" /><div className="grow"><h4>{e.text || tx("Added a comment")}</h4><small>{e.who} · {formatRelativeTime(e.at)}</small></div></div>) : <p className="muted">{tx("No recent changes.")}</p>}</section>
    </div>
  ) : (
    <div className="task-tab-content">
      {tab === "Activity" || tab === "Comments" ? (() => { const l = tab === "Activity" ? feed : [...said].reverse(); return <>
        <div className="between" style={{ marginBottom: 13 }}><h3>{tx(tab === "Activity" ? "Recent activity" : "Discussion")}</h3><span className="muted" style={{ fontSize: 11 }}>{tx(l.length === 1 ? "{{n}} entry" : "{{n}} entries", { n: l.length })}</span></div>
        {l.length ? l.map(entry) : <Empty t="No activity yet" s="Updates will appear here as work progresses." i="message" />}{commentForm}</>; })()
        : tab === "Time logs" ? <>{top("Recorded work sessions", <Btn l="Log session" i="plus" c="sm primary" on={logTime} />)}
          {mine.length ? <div className="ac-scroll"><table className="ac-session-table"><thead><tr><th>{tx("Task / work session")}</th><th>{tx("Date")}</th><th>{tx("Time spent")}</th></tr></thead><tbody>{mine.map((l) => <tr key={l.id}><td><strong>{l.task_id === t.id ? title : loc(subs.find((s) => s.id === l.task_id), "title")}</strong><small>{l.users?.full_name}{l.category ? ` · ${cap(l.category)}` : ""}</small>{hasRichContent(l.description) && <small className="ac-session-description"><RichTextDisplay content={l.description} /></small>}</td><td>{when(l.log_date)}</td><td className="ac-exact">{hrs(Number(l.hours || 0))}</td></tr>)}</tbody></table></div> : <Empty t="No work sessions" s="No time has been logged on this task." i="clock" />}</>
        : tab === "Attachments" ? <>{top("Attachments", null)}<Empty t="No attachments" s="Files on tasks are not available yet." i="paperclip" /></>
        : tab === "Dependencies" ? <>{top("Dependencies", <Btn l="Add dependency" i="plus" c="sm primary" on={addDep} />)}
          {deps.length ? deps.map((d) => { const x = tasks.find((k) => k.id === d.depends_on_task_id); return <div key={d.id} className="list-row"><div className="ico-box orange"><I n="link" /></div><div className="grow">{x ? <button type="button" className="link" onClick={() => on.open(x)}>{loc(x, "title")}</button> : <h4>{loc(d.depends_on, "title")}</h4>}<small>{tx(cap(d.dependency_type))}</small></div>{x && <Pill l={stageName(x.status_id)} />}<IconBtn l="Remove dependency" i="close" on={() => on.removeDep(d.id)} /></div>; }) : <Empty t="No dependencies" s="Link related work that must be completed first." i="link" />}</>
        : <>{top("Blockers & risks", <Btn l="Add blocker" i="plus" c="sm primary" on={addBlocker} />)}
          {blockers.length ? blockers.map((b) => { const ok = b.status === "resolved"; return <div key={b.id} className="list-row"><div className={`ico-box ${ok ? "green" : "red"}`}><I n={ok ? "checkcircle" : "alert"} /></div><div className="grow"><h4><RichTextDisplay content={loc(b, "description")} /></h4><small>{[b.raiser?.full_name, when(b.raised_at)].filter(Boolean).join(" · ")}</small></div><Pill l={ok ? "Resolved" : "Blocked"} t={ok ? "green" : "red"} />{!ok && <Btn l="Resolve" i="check" c="sm" on={() => on.resolve(b.id)} />}</div>; }) : <Empty t="No blockers" s="Record anything preventing this task from moving forward." i="alert" a={<Btn l="Add blocker" i="plus" c="sm" on={addBlocker} />} />}</>}
    </div>
  );

  return (
    <div className="z1 task-scroll"><div className="task-shell">
      <div className="task-top"><div className="flex"><button type="button" className="back-control" onClick={() => on.open(null)}><I n="left" sm /><span>{tx("Back to project")}</span></button><button type="button" className="muted" onClick={() => on.open(null)}>{loc(project, "name")}</button><I n="right" sm />{parent && <><button type="button" className="muted truncate" onClick={() => on.open(parent)}>{loc(parent, "title")}</button><I n="right" sm /></>}<span className="mono muted">{ref}</span></div>
        <div className="flex"><Btn l="Copy reference" i="copy" c="sm" on={copy} /><Btn l="Edit task" i="edit" c="sm" on={() => on.edit(t)} /><Dots l="Task actions" items={actions} /></div></div>
      <section className="card task-head">
        <div className="between wrap"><div className="grow"><div className="task-id"><span className="pill">{ref}</span>{phase && <><span>·</span>{loc(phase, "title")}</>}{sprint && <><span>·</span>{loc(sprint, "name")}</>}</div><div className="task-title">{title}</div><div className="task-sub">{past?.owner ? tx("Created by {{a}} on {{b}}", { a: past.owner, b: when(t.created_at) }) : tx("Created on {{b}}", { b: when(t.created_at) })}{feed.length > 0 && <> · {tx("Last updated {{a}}", { a: formatRelativeTime(feed[0].at) })}</>}</div></div>
          <Btn l={done ? "Reopen task" : "Mark complete"} i={done ? "refresh" : "checkcircle"} c={done ? "" : "primary"} disabled={busy || !finish} on={() => finish && run(() => on.move(t, finish.id))} /></div>
        <div className="task-status-line">{status && <Pill l={loc(status, "name")} />}<span className={`flex ${t.priority === "high" ? "danger" : "warning"}`} style={{ fontSize: 12, fontWeight: 600 }}><I n="flag" sm />{tx("{{p}} priority", { p: tx(cap(t.priority)) })}</span><span style={{ color: "#dedee2" }}>|</span><span className="flex muted" style={{ fontSize: 12 }}><I n="calendar" sm /> {t.due_date ? tx("Due {{d}}", { d: when(t.due_date) }) : tx("No due date")}</span><span className="flex muted" style={{ fontSize: 12 }}><I n={t.client_visible ? "eye" : "lock"} sm /> {tx(t.client_visible ? "Client visible" : "Internal only")}</span><span className="spacer" /><span className="flex muted" style={{ fontSize: 11.5 }}>{owner ? <>{tx("Assigned to")} <Avt n={owner} s="sm" /> <strong style={{ color: "var(--text)" }}>{owner}</strong></> : tx("Unassigned")}</span></div>
        <div className="stagebar" aria-label={tx("Task workflow")}>{stages.map((s, i) => <button key={s.id} type="button" className={`stage ${i === at ? "active" : i < at ? "done" : ""}`} aria-current={i === at ? "step" : undefined} title={i === at ? undefined : allowed.some((a) => a.id === s.id) ? tx("Move to {{a}}", { a: loc(s, "name") }) : tx("The workflow does not allow this step from here")} disabled={busy || !allowed.some((a) => a.id === s.id)} onClick={() => run(() => on.move(t, s.id))}><span className="stage-no">{i < at ? <I n="check" sm /> : num(i + 1)}</span><span className="truncate">{loc(s, "name")}</span>{i === at && <><span className="spacer" /><I n="right" sm /></>}</button>)}</div>
      </section>
      <div className="task-layout">
        <div className="task-main"><section className="card task-workspace"><div className="task-workspace-tabs" role="tablist">{TABS.map(([l, i]) => { const n = l === "Comments" ? comments.length : l === "Attachments" ? 0 : l === "Blockers" && open ? open : null; return <button key={l} type="button" role="tab" aria-selected={tab === l} className={`tab ${tab === l ? "active" : ""}`} onClick={() => setTab(l)}><I n={i} sm /><span className="tab-label">{tx(l)}</span>{n != null && <span className="count">{num(n)}</span>}</button>; })}</div>{body}</section></div>
        <aside className="task-sidebar">
          <section className="card task-section task-time-card"><div className="between"><h2 className="section-title"><I n="clock" /> {tx("Time tracking")}</h2><Btn l="Log time" i="plus" c="sm" on={logTime} /></div><div className="time-summary">{([["Estimated", est], ["Time spent", spent], ["Remaining", Math.max(0, est - spent)]] as [string, number][]).map(([l, v]) => <div key={l} className="box"><small>{tx(l)}</small><strong>{hrs(v)}</strong></div>)}</div><div className="between" style={{ margin: "12px 0 7px" }}><small>{tx("Estimated hours consumed")}</small><strong style={{ fontSize: 11, color: used > 100 ? "var(--red)" : "var(--text)" }}>{num(`${used}%`)}</strong></div><PBar v={used} t={used > 100 ? "red" : ""} /></section>
          <section className="card task-section task-details-card"><div className="between"><h2 className="section-title"><I n="info" /> {tx("Task details")}</h2><IconBtn l="Edit task properties" i="edit" on={() => on.edit(t)} /></div>
            <Prop i="target" l="Status" items={allowed.length ? allowed.map((s) => ({ i: "target", l: loc(s, "name"), on: () => run(() => on.move(t, s.id)) })) : undefined}>{status ? <Pill l={loc(status, "name")} /> : "—"}</Prop>
            <Prop i="flag" l="Priority" items={done ? undefined : pick("priority", [["low", "Low"], ["medium", "Medium"], ["high", "High"]], "flag")}><Pill l={cap(t.priority)} t={PRIORITY[t.priority] || ""} dot={false} /></Prop>
            <Prop i="user" l="Assignee" on={done || subs.length ? undefined : () => setAsk({ t: "Assign task", go: "Assign", kind: "user", v: t.assigned_to || "", opts: [["", tx("Unassigned")], ...members.map((m): [string, string] => [m.user_id, m.users?.full_name])], save: (v) => on.patch(t, { assigned_to: v || null }) })}>{owner ? <><Avt n={owner} s="sm" /><span className="truncate">{owner}</span></> : tx("Unassigned")}</Prop>
            <Prop i="calendar" l="Start date" on={done ? undefined : () => dateForm("start_date")}>{when(t.start_date)}</Prop>
            <Prop i="calendar" l="Due date" on={done ? undefined : () => dateForm("due_date")}>{when(t.due_date)}</Prop>
            <Prop i="layers" l="Phase" items={done ? undefined : pick("phase_id", [...phases.map((p): [string, string] => [p.id, loc(p, "title")]), [null, "No phase"]], "layers", (v) => (sprint?.phase_id && sprint.phase_id !== v ? { sprint_id: null } : {}))}>{phase ? loc(phase, "title") : tx("No phase")}</Prop>
            <Prop i="calendar" l="Sprint" items={done || subs.length ? undefined : pick("sprint_id", [...sprints.filter((s) => !t.phase_id || !s.phase_id || s.phase_id === t.phase_id).map((s): [string, string] => [s.id, loc(s, "name")]), [null, "No sprint"]], "calendar")}>{sprint ? loc(sprint, "name") : tx("No sprint")}</Prop>
            <Prop i="lock" l="Visibility" items={done ? undefined : ([[false, "Internal only"], [true, "Client visible"]] as [boolean, string][]).map(([v, l]) => ({ i: v ? "eye" : "lock", l, on: () => !!t.client_visible !== v && patch({ client_visible: v }) }))}><Pill l={t.client_visible ? "Client visible" : "Internal"} t="" dot={false} /></Prop>
            <Prop i="user" l="Created by">{past?.owner || "—"}</Prop></section>
          <section className="card task-section"><div className="between"><h2 className="section-title"><I n="users" /> {tx("Collaborators")}</h2><IconBtn l="Add collaborator" i="plus" on={() => { const left = members.filter((m) => m.user_id !== t.assigned_to && !team.collaborators.some((c) => c.user_id === m.user_id)); if (!left.length) { toast(tx("Everyone on the project is already on this task.")); return; } setAsk({ t: "Add collaborator", go: "Add collaborator", kind: "user", v: left[0].user_id, opts: left.map((m): [string, string] => [m.user_id, m.users?.full_name]), save: (v) => team.addCollaborator(v) }); }} /></div>
            {team.collaborators.map((c) => <div key={c.id} className="list-row"><Avt n={c.user?.full_name} src={c.user?.avatar_url} s="sm" /><div className="grow"><h4>{c.user?.full_name}</h4><small>{members.find((m) => m.user_id === c.user_id)?.users?.designation}</small></div><IconBtn l="Remove collaborator" i="close" sm on={() => run(() => team.removeCollaborator(c.user_id))} /></div>)}{!team.collaborators.length && <p className="muted">{tx(team.loading ? "Loading..." : "No collaborators yet.")}</p>}</section>
          <div className="task-context"><div className="flex"><I n="shield" /><h4>{tx("Task visibility")}</h4></div><p className="muted" style={{ fontSize: 11.5, marginTop: 5 }}>{tx(t.client_visible ? "This task is shared with authorised client members." : "Only authorised internal team members can view this task.")}</p></div>
        </aside>
      </div>
      {popup}
      {ask && <Drawer center t={ask.t} onClose={() => setAsk(null)} foot={<><Btn l="Cancel" on={() => setAsk(null)} /><button type="submit" form="task-ask" className="btn primary" disabled={busy}>{tx(ask.go)}</button></>}>
        <form id="task-ask" className="field" onSubmit={(e) => { e.preventDefault(); if (ask.kind === "user") setAsk(null); /* a blocked task answers with its own dialog */ run(async () => { if (await ask.save(ask.v, ask.loc || "")) setAsk(null); }); }}>
          <label htmlFor="task-ask-v">{tx(ask.kind === "date" ? "Date" : ask.kind === "user" ? "Employee" : "Subtask")}</label>
          {ask.kind === "user" ? <select id="task-ask-v" className="select" value={ask.v} onChange={(e) => setAsk({ ...ask, v: e.target.value })}>{ask.opts!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            : ask.kind === "date" ? <input id="task-ask-v" type="date" value={ask.v} min={ask.min} max={ask.max} onChange={(e) => setAsk({ ...ask, v: e.target.value })} />
            : <LocalizedInput id="task-ask-v" value={ask.v} onChange={(v) => setAsk((a) => a && { ...a, v })} translatedValue={ask.loc || ""} onTranslatedChange={(l) => setAsk((a) => a && { ...a, loc: l })} required />}
        </form></Drawer>}
    </div></div>
  );
}
