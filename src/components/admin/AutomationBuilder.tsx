// Full-screen editor for a project's automation rule. Saves the same data as the popup the other roles keep.
import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ruleProblem, type Action, type Condition, type Rule, type Spot } from "./automationRule";
import { Btn, I, IconBtn, Switch, loc, num, tx } from "./kit";

type Opts = [string, string][];
const TRIGGERS: Opts = [["status_change", "When a task's status changes"], ["blocker_raised", "When a blocker is reported"], ["blocker_resolved", "When a blocker is resolved"], ["scheduled", "On a recurring schedule"]];
const FIELDS: Opts = [["status_id", "Task Status"], ["priority", "Task Priority"], ["due_date", "Due Date"], ["assigned_to", "Assigned To"], ["description", "Task Description"]];
const ACTIONS: Opts = [["change_status", "Change Task Status"], ["assign_user", "Assign to Specific Member"], ["assign_role", "Assign to Team Role"], ["reassign_to_stage_owner", "Reassign to Previous Stage Owner"], ["add_comment", "Add Comment to Task"], ["resolve_blocker", "Resolve the Blocker"], ["notify_user", "Send a Notification"]];
const OPS: Opts = [["eq", "equals"], ["neq", "does not equal"], ["gt", "is after / greater than"], ["lt", "is before / less than"], ["contains", "contains"]];
const STATUS: Opts = [["draft", "Draft (Saved, not active)"], ["enabled", "Enabled (Active)"], ["disabled", "Disabled (Paused)"]];
const NOTIFY: Opts = [["task_assignee", "Current Task Assignee"], ["specific_user", "A Specific Team Member"], ["admins_managers", "Admins & Project Managers"], ["project_members", "All Project Members"]];
const LOOKUP: Opts = [["from", "Person who sent the task out of this stage (e.g., Original Developer)"], ["to", "Person who most recently arrived at this stage"]];
const PRIORITIES: Opts = [["high", "High"], ["medium", "Medium"], ["low", "Low"]];
const GROUPS: [Spot["on"], string, string, Opts][] = [["trigger", "Triggers", "bolt", TRIGGERS], ["condition", "Conditions", "filter", FIELDS], ["action", "Actions", "bolt", ACTIONS]];
const name = (l: Opts, v: string) => tx(l.find(([k]) => k === v)?.[1] || v);
const icon = (t: string) => (t.startsWith("blocker") ? "alert" : t === "scheduled" ? "calendar" : "bolt");
const newAction = (type: string): Action => ({ type, params: type === "notify_user" ? { recipient: "task_assignee" } : {} });

const Pick = ({ l, v, on, opts, ph }: { l: string; v?: string; on: (v: string) => void; opts: Opts; ph?: string }) => <div className="au-ins-field"><label>{tx(l)}</label><select className="select" aria-label={tx(l)} value={v || ""} onChange={(e) => on(e.target.value)}>{ph && <option value="">{tx(ph)}</option>}{opts.map(([k, n]) => <option key={k} value={k}>{tx(n)}</option>)}</select></div>;
const Text = ({ l, v, on, ph, type = "text" }: { l: string; v: string | number; on: (v: string) => void; ph?: string; type?: string }) => <div className="au-ins-field"><label>{tx(l)}</label><input aria-label={tx(l)} type={type} value={v} placeholder={ph && tx(ph)} onChange={(e) => on(e.target.value)} /></div>;
const Area = ({ l, v, on, ph }: { l: string; v: string; on: (v: string) => void; ph: string }) => <div className="au-ins-field"><label>{tx(l)}</label><textarea aria-label={tx(l)} value={v} placeholder={tx(ph)} onChange={(e) => on(e.target.value)} /></div>;
const Hint = ({ s }: { s: string }) => <div className="au-ins-hint"><I n="info" sm /><span>{tx(s)}</span></div>;

export function AutomationBuilder({ project, initial, editing, statuses, members, roles, onClose, onSave }: { project: any; initial: Rule; editing: boolean; statuses: any[]; members: any[]; roles: any[]; onClose: () => void; onSave: (r: Rule) => Promise<unknown> }) {
  const [first] = useState(initial), [r, setR] = useState(initial), [at, setAt] = useState<Spot>({ on: "rule", i: 0 }), [zoom, setZoom] = useState(100), [q, setQ] = useState(""), [busy, setBusy] = useState(false);
  const [past, setPast] = useState<{ undo: Rule[]; redo: Rule[]; key: string }>({ undo: [], redo: [], key: "" });
  /** `key` names the text box being typed in, so one undo step covers the whole text and not each letter. */
  const edit = (u: Partial<Rule>, key = "") => { if (!key || key !== past.key) setPast({ undo: [...past.undo.slice(-44), r], redo: [], key }); setR({ ...r, ...u }); };
  const step = (back: boolean) => { const from = back ? past.undo : past.redo; if (!from.length) return; const to = from[from.length - 1]; setPast({ undo: back ? from.slice(0, -1) : [...past.undo, r], redo: back ? [...past.redo, r] : from.slice(0, -1), key: "" }); setR(to); setAt({ on: "rule", i: 0 }); };
  const dirty = JSON.stringify(r) !== JSON.stringify(first), problem = ruleProblem(r);
  const close = () => { if (!dirty || confirm(tx("Discard unsaved changes?"))) onClose(); };
  const save = async () => {
    if (problem) { toast.error(tx("Complete the rule"), { description: tx(problem.text) }); setAt(problem.at); return; }
    setBusy(true); try { await onSave(r); } finally { setBusy(false); }
  };
  useEffect(() => { const app = document.getElementById("root"); app?.setAttribute("inert", ""); return () => app?.removeAttribute("inert"); }, []);

  const stages: Opts = statuses.map((s) => [s.id, loc(s, "name")]), team: Opts = members.filter((m) => ["employee", "project_manager"].includes(m.users?.role)).map((m) => [m.user_id, m.users.full_name]), jobs: Opts = roles.map((x) => [x.id, x.name]);
  const add = (on: Spot["on"], v: string) => {
    if (on === "trigger") { edit({ trigger_type: v }); setAt({ on, i: 0 }); }
    if (on === "condition") { edit({ conditions: [...r.conditions, { field: v, operator: "eq", value: "" }] }); setAt({ on, i: r.conditions.length }); }
    if (on === "action") { edit({ actions: [...r.actions, newAction(v)] }); setAt({ on, i: r.actions.length }); }
  };
  const cond = (i: number, c: Condition, key?: string) => edit({ conditions: r.conditions.map((x, k) => (k === i ? c : x)) }, key);
  const act = (i: number, a: Action, key?: string) => edit({ actions: r.actions.map((x, k) => (k === i ? a : x)) }, key);
  const cut = (on: "conditions" | "actions", i: number) => { edit({ [on]: (r[on] as any[]).filter((_, k) => k !== i) }); setAt({ on: "rule", i: 0 }); };
  const move = (i: number, d: number) => { const l = [...r.actions]; if (!l[i + d]) return; [l[i], l[i + d]] = [l[i + d], l[i]]; edit({ actions: l }); setAt({ on: "action", i: i + d }); };
  const drop = (on: Spot["on"]) => ({
    onDragOver: (e: DragEvent) => e.preventDefault(),
    onDrop: (e: DragEvent) => { e.preventDefault(); const [kind, v] = e.dataTransfer.getData("text/plain").split(":"); if (kind === on) add(on, v); else toast.error(tx("Choose a matching node"), { description: tx("Drop into the matching trigger, condition or action area.") }); },
  });

  const condText = (c: Condition) => `${name(FIELDS, c.field)} ${name(OPS, c.operator)} ${!c.value ? "…" : c.field === "status_id" ? name(stages, c.value) : c.field === "assigned_to" ? name(team, c.value) : c.field === "priority" ? name(PRIORITIES, c.value) : c.value}`;
  const actText = ({ type, params: p = {} }: Action) => type === "change_status" || type === "reassign_to_stage_owner" ? p.status_id && name(stages, p.status_id) : type === "assign_user" ? p.user_id && name(team, p.user_id) : type === "assign_role" ? p.role_id && name(jobs, p.role_id) : type === "add_comment" ? p.body : type === "resolve_blocker" ? tx("Resolve triggering blocker") : type === "notify_user" ? name(NOTIFY, p.recipient || "task_assignee") : "";
  const node = (on: "trigger" | "action", i: number, t: string, s: string, n: string) => <button type="button" className={`au-flow-node ${on} ${at.on === on && at.i === i ? "selected" : ""}`} onClick={() => setAt({ on, i })}><span className="au-node-icon"><I n={n} /></span><span className="grow au-node-copy"><small>{on === "trigger" ? tx("Trigger") : tx("Action {{n}}", { n: i + 1 })}</small><strong>{t}</strong><small className="au-node-sub">{s || tx("Configure node")}</small></span><I n="right" sm /></button>;
  const plus = (l: string, on: () => void) => <div className="au-connector"><button type="button" title={tx(l)} aria-label={tx(l)} onClick={on}>+</button></div>;
  const addCond = () => add("condition", "status_id"), addAct = () => add("action", "change_status");
  const stack = <div className="au-action-stack" {...drop("action")}>{r.actions.map((a, i) => <div key={i} style={{ display: "contents" }}>{i > 0 && <div className="au-stack-line" />}{node("action", i, name(ACTIONS, a.type), actText(a), "bolt")}</div>)}<button type="button" className="au-add-node" onClick={addAct}><I n="plus" sm /> {tx("Add action")}</button></div>;

  const inspector = (): [string, string, ReactNode] => {
    const c = at.on === "condition" ? r.conditions[at.i] : null, a = at.on === "action" ? r.actions[at.i] : null;
    if (at.on === "trigger") return ["Trigger event", icon(r.trigger_type), <><Pick l="When should this rule run?" v={r.trigger_type} opts={TRIGGERS} on={(v) => edit({ trigger_type: v })} /><Hint s="The event that starts checking this rule." /></>];
    if (c) {
      const set = (value: string, key?: string) => cond(at.i, { ...c, value }, key);
      return ["Condition", "filter", <><Pick l="Field" v={c.field} opts={FIELDS} on={(field) => cond(at.i, { field, operator: "eq", value: "" })} /><Pick l="Operator" v={c.operator} opts={OPS} on={(operator) => cond(at.i, { ...c, operator })} />
        {c.field === "status_id" ? <Pick l="Value" v={c.value} opts={stages} on={set} ph="Choose task status" /> : c.field === "priority" ? <Pick l="Value" v={c.value} opts={PRIORITIES} on={set} ph="Choose priority" /> : c.field === "assigned_to" ? <Pick l="Value" v={c.value} opts={team} on={set} ph="Choose a member" /> : c.field === "due_date" ? <Text l="Due date" type="date" v={c.value} on={set} /> : <Text l="Value" v={c.value} on={(v) => set(v, `c${at.i}`)} ph="Enter text" />}
        <Hint s="All conditions must match. If no conditions are set, the rule runs for every matching trigger." /><Btn l="Remove condition" i="trash" c="danger sm" on={() => cut("conditions", at.i)} /></>];
    }
    if (a) {
      const p = a.params || {}, set = (k: string, typed?: boolean) => (v: string) => act(at.i, { ...a, params: { ...p, [k]: v } }, typed ? `a${at.i}${k}` : "");
      return ["Action {{n}}", "bolt", <><Pick l="Action type" v={a.type} opts={ACTIONS} on={(type) => act(at.i, newAction(type))} />
        {a.type === "change_status" && <><Pick l="New Task Status" v={p.status_id} opts={stages} on={set("status_id")} ph="Choose the status to move the task to" /><Hint s="The task will automatically move to this stage." /></>}
        {a.type === "assign_user" && <Pick l="Choose a project member" v={p.user_id} opts={team} on={set("user_id")} ph="Select member" />}
        {a.type === "assign_role" && <><Pick l="Assign to Team Role" v={p.role_id} opts={jobs} on={set("role_id")} ph="Choose a project role" /><Hint s="Assigns the task to the member in this role with the fewest active tasks." /></>}
        {a.type === "reassign_to_stage_owner" && <><Pick l="Stage to Look Up" v={p.status_id} opts={stages} on={set("status_id")} ph="Choose the stage" /><Pick l="Which Person to Pick" v={p.lookup_by} opts={LOOKUP} on={set("lookup_by")} ph="Choose an option" /><Pick l="Backup Role (Optional)" v={p.fallback_role_id} opts={jobs} on={(v) => { const { fallback_role_id: _, ...rest } = p; act(at.i, { ...a, params: v ? { ...rest, fallback_role_id: v } : rest }); }} ph="Choose a backup role" /><Hint s="If no previous owner is found, the task is assigned to someone in the backup role instead." /></>}
        {a.type === "add_comment" && <Area l="Comment" v={p.body || ""} on={set("body", true)} ph="Enter the task comment" />}
        {a.type === "resolve_blocker" && <Hint s="Automatically marks the blocker that triggered this rule as resolved. No extra settings needed." />}
        {a.type === "notify_user" && <><Pick l="Who Should Be Notified" v={p.recipient || "task_assignee"} opts={NOTIFY} on={set("recipient")} />{p.recipient === "specific_user" && <Pick l="Team Member" v={p.user_id} opts={team} on={set("user_id")} ph="Choose a team member" />}<Text l="Notification Title" v={p.title || ""} on={set("title", true)} ph="Enter notification title" /><Area l="Notification Message" v={p.message_template || ""} on={set("message_template", true)} ph="Enter notification message" /><Hint s="Optional placeholders: {task_title}, {project_name}, {assignee_name}." /></>}
        <div className="au-ins-move"><Btn l="Move up" i="arrowup" c="sm" disabled={!at.i} on={() => move(at.i, -1)} /><Btn l="Move down" i="arrowdown" c="sm" disabled={at.i === r.actions.length - 1} on={() => move(at.i, 1)} /></div><Btn l="Remove action" i="trash" c="danger sm" on={() => cut("actions", at.i)} /></>];
    }
    return ["Rule settings", "settings", <><Text l="Rule name *" v={r.name} on={(v) => edit({ name: v }, "name")} ph="Enter rule name" /><Area l="Description *" v={r.description} on={(v) => edit({ description: v }, "description")} ph="Explain what this rule does" /><Pick l="Rule Status" v={r.status} opts={STATUS} on={(v) => edit({ status: v })} /><Hint s="Only Enabled rules run automatically." /><div className="au-ins-divider" /><h4 className="au-ins-section">{tx("Execution settings")}</h4><Text l="Execution Order (Priority)" type="number" v={r.priority} on={(v) => edit({ priority: Math.trunc(Number(v)) || 0 }, "priority")} ph="0" /><Hint s="Higher numbers run first if multiple rules match at once. Default: 0." /><div className="au-ins-toggle"><span>{tx("Chain Other Rules")}<small>{tx("Allow triggering other rules")}</small></span><Switch l="Chain Other Rules" v={r.allow_triggering_other_rules} on={(v) => edit({ allow_triggering_other_rules: v })} /></div><Hint s="Turn on if changes made by this rule should also trigger other rules." /></>];
  };
  const [title, ico, fields] = inspector(), find = q.trim().toLowerCase();
  const groups = GROUPS.map(([on, l, n, items]) => [on, l, n, items.filter(([, x]) => `${tx(x)} ${tx(l)}`.toLowerCase().includes(find))] as const).filter((g) => g[3].length);

  return createPortal(<div className="z1"><div className="au-builder-overlay" role="dialog" aria-modal="true" aria-label={tx("Automation Builder")}><div className="au-builder">
    <header className="au-builder-top"><div className="au-builder-title"><button type="button" className="back-control" onClick={close}><I n="left" sm /><span>{tx("Back to automation")}</span></button><span className="record-context-divider" /><div><h1>{tx("Automation Builder")}</h1><small>{loc(project, "name")} · {tx(editing ? "Edit rule" : "New rule")}</small></div></div><div className="au-builder-actions"><Btn l="Cancel" c="sm" on={close} /><Btn l={editing ? "Save rule" : "Create rule"} i="check" c="primary" disabled={busy} on={save} /></div></header>
    <div className="au-builder-body">
      <aside className="au-palette"><div className="au-side-head"><h3>{tx("Nodes")}</h3><p>{tx("Click or drag to configure the rule.")}</p><div className="searchbox"><I n="search" /><input aria-label={tx("Search nodes...")} placeholder={tx("Search nodes...")} value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
        <div className="au-palette-scroll">{groups.map(([on, l, n, items]) => <div key={on} className="au-palette-group"><div className="au-palette-label"><I n={n} sm />{tx(l)}</div>{items.map(([v, x]) => <button key={v} type="button" className={`au-palette-item ${on}`} draggable onDragStart={(e) => { e.dataTransfer.setData("text/plain", `${on}:${v}`); e.dataTransfer.effectAllowed = "copy"; }} onClick={() => add(on, v)}><span className="au-palette-icon"><I n={n} sm /></span><span>{tx(x)}</span><I n="plus" sm /></button>)}</div>)}{!groups.length && <p className="au-muted">{tx("No matching nodes")}</p>}</div></aside>
      <main className="au-builder-main">
        <div className="au-builder-meta"><div className="grow"><label htmlFor="au-name">{tx("Rule name *")}</label><input id="au-name" value={r.name} placeholder={tx("Name your automation")} onChange={(e) => edit({ name: e.target.value }, "name")} /></div><div className="au-builder-status"><label htmlFor="au-status">{tx("Rule status")}</label><select id="au-status" className="select" value={r.status} onChange={(e) => edit({ status: e.target.value })}>{STATUS.map(([k, l]) => <option key={k} value={k}>{tx(l)}</option>)}</select></div><IconBtn l="Rule settings" i="settings" on={() => setAt({ on: "rule", i: 0 })} /></div>
        <div className="au-builder-toolbar"><span className="au-build-label"><I n="workflow" sm /> {tx("Build")}</span><span className={`au-structure ${problem ? "" : "valid"}`}><i />{tx(problem ? "Complete rule configuration" : "Rule configuration complete")}</span></div>
        <div className="au-canvas-scroll"><div className="au-flow-content" style={{ "--au-zoom": zoom / 100 } as any}><div className="au-flow-scale"><div className="au-start-label">{tx("START")}</div>
          <div className="au-trigger-drop" {...drop("trigger")}>{node("trigger", 0, name(TRIGGERS, r.trigger_type), tx("Event that starts the rule"), icon(r.trigger_type))}</div>{plus("Add condition", addCond)}
          {r.conditions.length ? <><div className={`au-condition-box ${at.on === "condition" ? "selected" : ""}`} {...drop("condition")}><div className="au-cond-head"><span className="au-node-icon"><I n="filter" /></span><div className="grow"><small>{tx("Conditions")}</small><strong>{tx("Only run if all match")}</strong><small>{tx("Match every condition below")}</small></div><span className="au-logic-chip">{tx("ALL")}</span></div>
            {r.conditions.map((c, i) => <button key={i} type="button" className={`au-condition-line ${at.on === "condition" && at.i === i ? "selected" : ""}`} onClick={() => setAt({ on: "condition", i })}><I n="filter" sm /><span>{condText(c)}</span><I n="right" sm /></button>)}<button type="button" className="au-add-condition" onClick={addCond}><I n="plus" sm /> {tx("Add condition")}</button></div>
            <div className="au-branch-lines"><div /><div /></div><div className="au-branch-grid"><div><div className="au-branch-label yes"><i /> {tx("ALL MATCH")}</div>{stack}</div><div><div className="au-branch-label no"><i /> {tx("NOT MATCHED")}</div><div className="au-stop-node"><span className="au-node-icon"><I n="close" /></span><div><strong>{tx("Stop rule")}</strong><small>{tx("No actions are taken")}</small></div></div></div></div></>
            : <><button type="button" className="au-condition-drop" {...drop("condition")} onClick={addCond}><I n="filter" /> {tx("Add optional condition")}</button>{plus("Add action", addAct)}<div className="au-unconditional">{stack}</div></>}
        </div></div></div>
        <div className="au-builder-controls"><div><Btn l="Undo" i="left" c="sm" disabled={!past.undo.length} on={() => step(true)} /><Btn l="Redo" i="arrowright" c="sm" disabled={!past.redo.length} on={() => step(false)} /><Btn l="Reset" i="refresh" c="sm" disabled={!dirty} on={() => { if (confirm(tx("Reset this rule to its initial configuration?"))) { edit(first); setAt({ on: "rule", i: 0 }); } }} /></div><div><button type="button" className="btn sm" aria-label={tx("Zoom out")} onClick={() => setZoom(Math.max(60, zoom - 10))}>−</button><span>{num(`${zoom}%`)}</span><button type="button" className="btn sm" aria-label={tx("Zoom in")} onClick={() => setZoom(Math.min(130, zoom + 10))}>+</button></div></div>
      </main>
      <aside className="au-inspector"><div className="au-ins-head"><div className="au-rule-icon"><I n={ico} /></div><div><h3>{tx(title, { n: at.i + 1 })}</h3><small>{tx("Configure selected node")}</small></div></div><div className="au-ins-content">{fields}{at.on !== "rule" && <><div className="au-ins-divider" /><Btn l="Rule settings" i="settings" c="sm" on={() => setAt({ on: "rule", i: 0 })} /></>}</div></aside>
    </div></div></div></div>, document.body);
}
