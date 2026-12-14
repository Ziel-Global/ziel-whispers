/**
 * Project → Timeline tab.
 * UI + behaviour ported from the management prototype (Downloads/Z-logs/Ziel One - Timeline.html),
 * running on real project data. Spec: Project-Timeline-Dev-Note.md.
 *
 * Saves only schedule fields (start_date, due_date, progress) directly. Add / Edit task open the
 * portal's own task dialogs so their rules (blockers, notifications, completed-task lock) still apply.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useScheduleEvents, type ScheduleEvent } from "@/hooks/useProjectSchedule";
import {
  COMPACT_WIDTH, GROUP_ROW, TASK_ROW, ZOOM,
  changeText, countLabel, dateRangeLabel, dependencyPath, fmtDay, fmtFullDay, outsideSprint, summarise,
  taskDateRangeProblem, taskDates, taskDisplayName, timelineAxis, toDay, toIso, weekday,
  type BarGeometry, type TimelineModel, type TimelineTask, type Zoom, type ZoomKey,
} from "@/lib/projectTimeline";
import { translateError } from "@/lib/errorTranslator";
import { formatDate, formatHours, formatNumber, formatPercent, toArabicDigits } from "@/lib/formatters";
import "./projectTimeline.css";

// ── Icons (same paths as the prototype) ─────────────────────────────────────
const ICONS = {
  plus: "M12 5v14M5 12h14",
  left: "m15 18-6-6 6-6",
  right: "m9 18 6-6-6-6",
  down: "m6 9 6 6 6-6",
  search: "M20 20l-4-4m1-5a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
  panel: "M4 5h16v14H4zM14 5v14",
  undo: "M9 4 4 9l5 5M4 9h10a6 6 0 0 1 0 12h-3",
  close: "m6 6 12 12M18 6 6 18",
  warning: "M12 8v5m0 3h.01M10.4 4.6l-8 13.8A1.7 1.7 0 0 0 4 21h16a1.7 1.7 0 0 0 1.6-2.6l-8-13.8a1.8 1.8 0 0 0-3.2 0Z",
  calendar: "M4 6h16v14H4zM4 10h16M8 4v4m8-4v4",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  link: "m10 13 4-4m-5 7-2 2a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m4-2 2-2a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0",
  edit: "m14 6 4 4M5 19l4-1L20 7l-4-4L5 14l-1 5z",
  dependency: "M3 6h3a3 3 0 0 1 3 3v5a3 3 0 0 0 3 3h8m-4-4 4 4-4 4",
} as const;
type IconName = keyof typeof ICONS;

const Icon = ({ name }: { name: IconName }) => (
  <svg
    width={16}
    height={16}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={name === "left" || name === "right" ? "rtl-flip" : undefined}
    aria-hidden
  >
    <path d={ICONS[name]} />
  </svg>
);

function TlButton({ text, onClick, icon, className, disabled, label, pressed, title }: {
  text?: React.ReactNode; onClick?: () => void; icon?: IconName; className?: string;
  disabled?: boolean; label?: string; pressed?: boolean; title?: string;
}) {
  return (
    <button type="button" onClick={onClick} className={"tl-button" + (className ? " " + className : "")}
      disabled={disabled} aria-label={label} aria-pressed={pressed} title={title}>
      {icon && <Icon name={icon} />}
      {text}
    </button>
  );
}

function TlSelect({ label, value, options, onChange }: {
  label: string; value: string; options: (string | [string, string])[]; onChange: (v: string) => void;
}) {
  return (
    <select className="tl-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((option) => {
        const [key, text] = Array.isArray(option) ? option : [option, option];
        return <option key={key} value={key}>{text}</option>;
      })}
    </select>
  );
}

const UNASSIGNED = "__unassigned";
const NO_SPRINT = "__no_sprint";
const NO_GROUP = "__none";

type Commit = (id: string, apply: (task: TimelineTask) => TimelineTask) => void;
type TimelineEvent = ScheduleEvent;

// ── Panel: Start / Due form ────────────────────────────────────────────────
function TimelineDates({ task, commit, editable }: { task: TimelineTask; commit: Commit; editable: boolean }) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const [startDate, setStart] = useState(task.startDate);
  const [dueDate, setDue] = useState(task.dueDate);
  const [error, setError] = useState("");
  const dirty = startDate !== task.startDate || dueDate !== task.dueDate;
  return (
    <form
      className="tl-dates"
      onSubmit={(e) => {
        e.preventDefault();
        const problem = taskDateRangeProblem(startDate, dueDate);
        if (problem) { setError(translateError(problem)); return; }
        setError("");
        commit(task.id, (tk) => ({ ...tk, startDate, dueDate }));
      }}
    >
      <div className="tl-date-grid">
        <label className="tl-field"><span>{t("timeline.start")}</span>
          <input type="date" min="1900-01-01" max="2100-12-31" value={startDate} disabled={!editable}
            onChange={(e) => { setStart(e.target.value); setError(""); }} />
        </label>
        <label className="tl-field"><span>{t("timeline.due")}</span>
          <input type="date" min="1900-01-01" max="2100-12-31" value={dueDate} disabled={!editable}
            onChange={(e) => { setDue(e.target.value); setError(""); }} />
        </label>
      </div>
      {error && <p className="tl-error" role="alert">{error}</p>}
      {dirty && editable && <button className="tl-button tl-primary" type="submit">{t("timeline.saveDates")}</button>}
    </form>
  );
}

// ── Panel ──────────────────────────────────────────────────────────────────
function TimelinePanel({ selection, model, tasks, events, sprintById, onSelect, onClose, onBack, onStep, position, commit, onEdit,
  previewProgress, canEdit }: {
  selection: string | null; model: TimelineModel; tasks: TimelineTask[]; events: TimelineEvent[]; sprintById: Map<string, any>;
  onSelect: (id: string | null, jump?: boolean) => void; onClose: () => void; onBack: () => void;
  onStep: (offset: number) => void; position: { index: number; total: number }; commit: Commit;
  onEdit: (id: string) => void; previewProgress: (p: { id: string; value: number } | null) => void; canEdit: boolean;
}) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const task = selection ? model.byId.get(selection) : undefined;
  const pendingProgress = useRef<number | null>(null);
  const saveProgress = () => {
    if (pendingProgress.current === null || !task) return;
    const value = pendingProgress.current;
    pendingProgress.current = null;
    previewProgress(null);
    commit(task.id, (current) => ({ ...current, progress: value }));
  };
  const heading = (
    <div className="tl-panel-header">
      {selection ? <TlButton text={t("timeline.scheduleSummary")} onClick={onBack} icon="left" className="tl-text-button" />
        : <strong>{t("timeline.scheduleSummary")}</strong>}
      <TlButton onClick={onClose} icon="close" label={t("timeline.hideDetails")} className="tl-icon-button tl-close-panel" />
    </div>
  );

  if (!task) {
    const conflictTasks = model.attention.filter((tk) => model.issues.get(tk.id)!.conflicts.length);
    const overdueTasks = model.attention.filter((tk) => model.issues.get(tk.id)!.overdue);
    const issueSection = (label: string, items: TimelineTask[], conflict: boolean) => items.length > 0 && (
      <section className="tl-summary-section">
        <h4>{label}<span>{formatNumber(items.length)}</span></h4>
        <div className="tl-panel-list">
          {items.map((item) => {
            const problem = model.issues.get(item.id)!.conflicts[0];
            const description = conflict
              ? t("timeline.earliestStart", { date: toArabicDigits(fmtDay(problem.earliest)) })
              : t("common.due", { date: toArabicDigits(fmtDay(taskDates(item).due!)) });
            return (
              <button key={item.id} type="button" className={"tl-issue-link" + (conflict ? " tl-conflict-link" : " tl-overdue-link")}
                onClick={() => onSelect(item.id, true)}>
                <span className="tl-issue-symbol"><Icon name={conflict ? "link" : "clock"} /></span>
                <span className="tl-issue-copy"><strong>{taskDisplayName(item, tasks)}</strong><small>{description}</small></span>
                <Icon name="right" />
              </button>
            );
          })}
        </div>
      </section>
    );
    return (
      <aside className="tl-panel" aria-label={t("timeline.scheduleSummary")}>
        {heading}
        <div className="tl-panel-content">
          <p className="tl-panel-progress">
            {t("timeline.tasksComplete", {
              completed: formatNumber(model.completed),
              total: formatNumber(tasks.length),
            })}
          </p>
          {issueSection(t("timeline.dependencyConflicts"), conflictTasks, true)}
          {issueSection(t("timeline.overdueTasks"), overdueTasks, false)}
          {!model.attention.length && <p className="tl-panel-empty">{t("timeline.noIssues")}</p>}
        </div>
      </aside>
    );
  }

  const editable = canEdit && !task.done;
  const sprintNote = task.sprintId ? outsideSprint(task, sprintById.get(task.sprintId)) : null;
  const { start, due } = taskDates(task);
  const issue = model.issues.get(task.id)!;
  const dependencies = task.dependsOn.map((id) => model.byId.get(id)).filter(Boolean) as TimelineTask[];
  const successors = tasks.filter((other) => other.dependsOn.includes(task.id));
  const taskEvents = events.filter((e) => e.taskId === task.id).slice(0, 5);
  const statusText = issue.conflicts.length ? t("timeline.dependencyConflict") : issue.overdue ? t("timeline.overdue")
    : due === null ? t("timeline.unscheduled") : start === null ? t("timeline.dueDateOnly") : t("timeline.scheduled");
  const dependencyLinks = (items: TimelineTask[], incoming: boolean) => items.map((other) => {
    const conflict = incoming ? issue.conflicts.find((c) => c.predecessor.id === other.id) : undefined;
    const details = taskDates(other);
    const description = conflict
      ? t("timeline.earliestStartMove", {
          date: toArabicDigits(fmtDay(conflict.earliest)),
          days: t("common.dayCount", { count: conflict.days }).replace(String(conflict.days), formatNumber(conflict.days)),
        })
      : incoming && details.due === null ? t("timeline.prereqNoDueDate")
        : incoming && start === null ? t("timeline.setStartToCheck")
          : incoming ? t("timeline.dueStatus", {
              date: toArabicDigits(fmtDay(details.due!)),
              status: other.done ? t("timeline.complete") : t("timeline.waitingCompletion"),
            })
            : details.due === null ? other.stage : t("timeline.stageDue", { stage: other.stage, date: toArabicDigits(fmtDay(details.due)) });
    return (
      <button key={other.id} type="button" onClick={() => onSelect(other.id, true)}
        className={"tl-issue-link" + (conflict ? "" : " tl-neutral-link")}>
        <Icon name={conflict ? "warning" : "right"} />
        <span><strong>{taskDisplayName(other, tasks)}</strong><small>{description}</small></span>
      </button>
    );
  });

  return (
    <aside className="tl-panel" aria-label={t("timeline.taskDetails")}>
      {heading}
      <div className="tl-panel-content">
        <div className="tl-panel-nav">
          <span>
            {position.index >= 0
              ? t("timeline.taskPosition", { current: formatNumber(position.index + 1), total: formatNumber(position.total) })
              : t("timeline.taskDetails")}
          </span>
          <TlButton onClick={() => onStep(-1)} icon="left" label={t("timeline.prevTask")} className="tl-icon-button" disabled={position.index <= 0} />
          <TlButton onClick={() => onStep(1)} icon="right" label={t("timeline.nextTask")} className="tl-icon-button"
            disabled={position.index < 0 || position.index + 1 >= position.total} />
        </div>
        <div className="tl-task-title">
          <h3>{taskDisplayName(task, tasks)}</h3>
          {editable && <TlButton text={t("timeline.editTask")} onClick={() => onEdit(task.id)} icon="edit" className="tl-compact-button" />}
        </div>
        <div className="tl-task-badges">
          <span className={"tl-badge " + (issue.conflicts.length ? "tl-badge-red" : issue.overdue ? "tl-badge-amber" : "tl-badge-neutral")}>{statusText}</span>
          {issue.conflicts.length > 0 && issue.overdue && <span className="tl-badge tl-badge-amber">{t("timeline.overdue")}</span>}
          {sprintNote && <span className="tl-badge tl-badge-amber">{t("timeline.outsideSprint")}</span>}
        </div>
        {task.sub && <p className="tl-description">{task.sub}</p>}
        {sprintNote && <p className="tl-panel-empty">{t("timeline.outsideSprintNote", { note: toArabicDigits(sprintNote) })}</p>}
        {issue.conflicts.length > 0 && (
          <div className="tl-conflict-callout">
            <Icon name="warning" />
            <div>
              <strong>{t("timeline.startDateAttention")}</strong>
              {issue.conflicts.map((p) => (
                <p key={p.predecessor.id}>
                  {t("timeline.conflictDetail", {
                    name: taskDisplayName(p.predecessor, tasks),
                    due: toArabicDigits(fmtDay(taskDates(p.predecessor).due!)),
                    earliest: toArabicDigits(fmtDay(p.earliest)),
                  })}
                </p>
              ))}
            </div>
          </div>
        )}
        <dl className="tl-task-meta">
          {[
            [t("timeline.metaAssignee"), task.assigneeId ? task.assigneeName : t("common.unassigned")],
            [t("timeline.metaStatus"), task.stage],
            [t("timeline.metaPhase"), task.phaseName || t("timeline.noPhase")],
            [t("timeline.metaSprint"), task.sprintName || t("timeline.noSprint")],
            [t("timeline.metaPriority"), t(`common:priorities.${task.priority}`, task.priority.charAt(0).toUpperCase() + task.priority.slice(1))],
            [t("timeline.metaEstHours"), task.hours ? formatHours(Number(task.hours), Number(task.hours) % 1 === 0 ? 0 : 1) : t("timeline.unestimated")],
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <section className="tl-panel-section">
          <h4>{t("timeline.schedule")}</h4>
          <TimelineDates key={task.id + ":" + task.startDate + ":" + task.dueDate} task={task} commit={commit} editable={editable} />
          <p className="tl-duration">
            {start !== null && due !== null
              ? t("common.calendarDay", { count: due - start + 1 }).replace(String(due - start + 1), formatNumber(due - start + 1))
              : due !== null ? t("timeline.setStartForBar") : t("timeline.setDueForTimeline")}
          </p>
        </section>
        <section className="tl-panel-section">
          <label className="tl-progress-control">
            <span><strong>{t("timeline.progress")}</strong><output>{formatPercent(task.progress)}</output></span>
            <input type="range" min={0} max={100} step={1} value={task.progress} aria-label={t("timeline.taskProgress")} disabled={!editable}
              onChange={(e) => { pendingProgress.current = Number(e.target.value); previewProgress({ id: task.id, value: pendingProgress.current }); }}
              onPointerUp={saveProgress} onPointerCancel={saveProgress} onBlur={saveProgress}
              onKeyUp={(e) => { if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(e.key)) saveProgress(); }} />
          </label>
        </section>
        <section className="tl-panel-section">
          <h4>{t("timeline.dependsOn")}<span>{formatNumber(dependencies.length)}</span></h4>
          {dependencies.length ? dependencyLinks(dependencies, true) : <p>{t("timeline.noPrerequisites")}</p>}
          <h4 className="tl-blocks-heading">{t("timeline.blocks")}<span>{formatNumber(successors.length)}</span></h4>
          {successors.length ? dependencyLinks(successors, false) : <p>{t("timeline.noDependentTasks")}</p>}
        </section>
        <section className="tl-panel-section">
          <h4>{t("timeline.taskActivity")}</h4>
          {taskEvents.length ? (
            <ul className="tl-event-list">
              {taskEvents.map((e) => (
                <li key={e.id}><span>{e.text}</span>
                  <time dateTime={e.at}>{formatDate(new Date(e.at), "MMM d, yyyy, h:mm a")}</time>
                </li>
              ))}
            </ul>
          ) : <p>{t("timeline.noTaskChanges")}</p>}
        </section>
      </div>
    </aside>
  );
}

// ── Chart ──────────────────────────────────────────────────────────────────
type Row = { key: string; group: true; label: string; count: number | string } | { key: string; group: false; item: TimelineTask };
type DragPreview = { id: string; start: number; due: number } | null;

function TimelineChart({ rows, allTasks, model, sprintById, selection, select, collapsed, onCollapse, anchor, zoom, today, scroller,
  onDragStart, onDragMove, onDragEnd, dragPreview, suppressClick, rangeVisible, openAdd, clear, emptyProject, onScroll,
  taskCount, schedule, canEdit }: {
  rows: Row[]; allTasks: TimelineTask[]; model: TimelineModel; sprintById: Map<string, any>; selection: string | null;
  select: (id: string | null, jump?: boolean) => void; collapsed: Record<string, boolean>; onCollapse: (key: string) => void;
  anchor: number; zoom: Zoom; today: number; scroller: React.RefObject<HTMLDivElement>;
  onDragStart: (e: React.PointerEvent, task: TimelineTask, mode: "move" | "start" | "due") => void;
  onDragMove: (e: React.PointerEvent) => void; onDragEnd: (e: React.PointerEvent) => void; dragPreview: DragPreview;
  suppressClick: React.MutableRefObject<boolean>; rangeVisible: boolean; openAdd?: () => void; clear: () => void;
  emptyProject: boolean; onScroll: () => void; taskCount: number; schedule: (id: string) => void; canEdit: boolean;
}) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const start = anchor - zoom.lead;
  const end = start + zoom.days;
  const width = zoom.days * zoom.cell;
  const todayX = (today - start + 0.5) * zoom.cell;
  const nowVisible = todayX > 0 && todayX < width;
  const { months, ticks } = useMemo(() => timelineAxis(start, zoom), [start, zoom]);
  const geometry = new Map<string, BarGeometry>();
  let bodyHeight = 0;

  const chartRows = rows.map((row) => {
    const rowHeight = "item" in row ? TASK_ROW : GROUP_ROW;
    const rowCentre = bodyHeight + rowHeight / 2;
    bodyHeight += rowHeight;
    if (!("item" in row)) {
      return (
        <div key={row.key} className="tl-chart-row tl-group-row">
          <div className="tl-row-label">
            <button type="button" className="tl-group-button" onClick={() => onCollapse(row.key)} aria-expanded={!collapsed[row.key]}>
              <Icon name={collapsed[row.key] ? "right" : "down"} />
              <strong>{row.label}</strong><small>{typeof row.count === "number" ? formatNumber(row.count) : row.count}</small>
            </button>
          </div>
          <div className="tl-row-plot" />
        </div>
      );
    }
    const item = row.item;
    const name = taskDisplayName(item, allTasks);
    const dates = taskDates(item);
    const activeDrag = dragPreview?.id === item.id;
    if (activeDrag) { dates.start = dragPreview!.start; dates.due = dragPreview!.due; }
    const selected = selection === item.id;
    const issue = model.issues.get(item.id);
    const conflict = Boolean(issue?.conflicts.length);
    const overdue = Boolean(issue?.overdue);
    const editable = canEdit && !item.done;
    const sprintNote = item.sprintId ? outsideSprint(item, sprintById.get(item.sprintId)) : null;
    const inWindow = dates.due !== null && dates.due >= start && (dates.start ?? dates.due) < end;
    const startX = dates.start === null ? (dates.due! - start + 0.5) * zoom.cell : (dates.start - start) * zoom.cell + 3;
    const finishX = dates.start === null ? startX : (dates.due! - start + 1) * zoom.cell - 3;
    const title = dates.due === null ? name + " · " + t("timeline.unscheduled")
      : name + " · " + (dates.start === null ? t("common.duePrefix") + " " : toArabicDigits(fmtDay(dates.start)) + " – ") + toArabicDigits(fmtFullDay(dates.due));
    const left = Math.min(width - 17, Math.max(3, startX));
    const position = { left, width: Math.max(14, Math.min(width - 3, finishX) - left) };
    if (inWindow) {
      geometry.set(item.id, {
        start: position.left,
        finish: dates.start === null ? Math.min(width - 1, finishX + 13) : position.left + position.width,
        startVisible: dates.start !== null && startX >= 0,
        finishVisible: finishX < width,
        y: rowCentre,
      });
    }
    const original = taskDates(item);
    const choose = () => select(item.id, false);
    let mark: React.ReactNode = null;
    if ((inWindow || activeDrag) && dates.start !== null) {
      const barTitle = t("timeline.completeTitle", { title, pct: formatPercent(item.progress) });
      mark = (
        <div className={"tl-bar" + (conflict ? " tl-bar-alert" : "") + (activeDrag ? " tl-bar-dragging" : "")} style={position}
          onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}>
          <button type="button" className="tl-bar-main" title={barTitle}
            aria-label={barTitle} style={editable ? undefined : { cursor: "pointer" }}
            onPointerDown={editable ? (e) => onDragStart(e, item, "move") : undefined}
            onClick={() => { if (!suppressClick.current) choose(); }}>
            <span className="tl-bar-fill" style={{ width: item.progress + "%" }} />
            {position.width >= 92 && <span className="tl-bar-title">{activeDrag ? toArabicDigits(dateRangeLabel(dates.start, dates.due!)) : name}</span>}
            {!activeDrag && position.width >= 42 && <span className="tl-bar-progress">{formatPercent(item.progress)}</span>}
          </button>
          {editable && original.start !== null && original.start >= start && (
            <span className="tl-resize tl-resize-start" title={t("timeline.dragStart")} onPointerDown={(e) => onDragStart(e, item, "start")} />
          )}
          {editable && original.due !== null && original.due < end && (
            <span className="tl-resize tl-resize-due" title={t("timeline.dragDue")} onPointerDown={(e) => onDragStart(e, item, "due")} />
          )}
        </div>
      );
    } else if (inWindow) {
      mark = (
        <button type="button" title={title} aria-label={title} onClick={choose} style={{ left: startX }}
          className={"tl-date-marker tl-due-marker" + (conflict || overdue ? " tl-marker-alert" : "")}>
          <Icon name="calendar" />
        </button>
      );
    }
    return (
      <div key={row.key} className={"tl-chart-row" + (selected ? " tl-row-selected" : "")} data-timeline-row={item.id}>
        <div className="tl-row-label">
          <button type="button" className="tl-task-row-button" onClick={() => select(item.id, true)} title={title}
            aria-label={t("timeline.openTask", { name })} aria-pressed={selected}>
            <span className="tl-row-name"><strong>{name}</strong><small>{item.assigneeId ? item.assigneeName : t("common.unassigned")}</small></span>
            {conflict || overdue ? (
              <span className={"tl-row-alert" + (conflict ? "" : " tl-row-overdue")} title={conflict ? t("timeline.dependencyConflict") : t("timeline.overdue")}>
                <Icon name={conflict ? "warning" : "clock"} />
              </span>
            ) : sprintNote ? (
              <span className="tl-row-alert tl-row-overdue" title={t("timeline.outsideSprint") + " · " + toArabicDigits(sprintNote)}>
                <Icon name="calendar" />
              </span>
            ) : null}
            <small className="tl-row-date" title={dates.due === null ? t("timeline.noDueDate") : toArabicDigits(fmtFullDay(dates.due))}>
              {dates.due === null ? "—" : toArabicDigits(fmtDay(dates.due))}
            </small>
          </button>
        </div>
        <div className="tl-row-plot">
          {mark}
          {dates.due === null && editable && (
            <button type="button" className="tl-no-date" aria-label={t("timeline.scheduleTask", { name })} onClick={() => schedule(item.id)}>
              <Icon name="calendar" />{t("timeline.addDates")}
            </button>
          )}
        </div>
      </div>
    );
  });

  // Arrows: red dashed when the panel/badge reports a conflict for that pair (same rule everywhere).
  const lines: Record<"default" | "selected" | "risk", React.ReactNode[]> = { default: [], selected: [], risk: [] };
  const activeTask = dragPreview?.id ?? selection;
  model.byId.forEach((task) => {
    const target = geometry.get(task.id);
    if (!target?.startVisible) return;
    const conflictIds = new Set(model.issues.get(task.id)!.conflicts.map((c) => c.predecessor.id));
    for (const id of task.dependsOn) {
      const source = geometry.get(id);
      if (!source?.finishVisible) continue;
      const focused = activeTask === task.id || activeTask === id;
      const tone = conflictIds.has(id) ? "risk" : focused ? "selected" : "default";
      const muted = tone === "default" && activeTask !== null && model.byId.has(activeTask);
      lines[tone].push(
        <path key={id + "-" + task.id} className={"tl-line-" + tone + (muted ? " tl-line-muted" : "")}
          d={dependencyPath(source, target, width)} markerEnd={"url(#tl-arrow-" + tone + ")"} />
      );
    }
  });

  return (
    <div className="tl-chart-area">
      {rows.length ? (
        <div className="tl-scroller" ref={scroller} onScroll={onScroll} role="region" aria-label={t("timeline.scrollableSchedule")} tabIndex={0}>
          <div className="tl-chart" style={{ "--tl-plot-width": width + "px", "--tl-task-height": TASK_ROW + "px", "--tl-group-height": GROUP_ROW + "px" } as React.CSSProperties}>
            <div className="tl-chart-head">
              <div className="tl-chart-title tl-row-label">
                <div><strong>{t("timeline.tasks")}</strong><span className="tl-chart-count">{formatNumber(taskCount)}</span></div>
                <small>{t("timeline.dueDate")}</small>
              </div>
              <div className="tl-axis">
                <div className="tl-months">
                  {months.map((m) => <div key={m.offset} className="tl-month" title={toArabicDigits(m.label)} style={{ width: m.span * zoom.cell }}><span>{toArabicDigits(m.label)}</span></div>)}
                </div>
                <div className="tl-ticks">
                  {ticks.map((tick) => (
                    <span key={tick.offset} style={{ width: tick.span * zoom.cell }} title={toArabicDigits(dateRangeLabel(tick.day, tick.day + tick.span - 1))}
                      className={today >= tick.day && today < tick.day + tick.span ? "tl-current-tick" : undefined}>{toArabicDigits(tick.label)}</span>
                  ))}
                </div>
                {nowVisible && <span className="tl-now-label" style={{ left: todayX }} title={t("timeline.todayTitle", { date: toArabicDigits(fmtFullDay(today)) })}>{toArabicDigits(fmtDay(today))}</span>}
              </div>
            </div>
            <div className="tl-chart-body">
              <div className="tl-grid-columns" aria-hidden>
                {ticks.map((t) => (
                  <span key={t.offset} style={{ width: t.span * zoom.cell }}
                    className={zoom.tick === 1 && [0, 6].includes(weekday(t.day)) ? "tl-weekend" : undefined} />
                ))}
              </div>
              {nowVisible && <div className="tl-now-line" aria-hidden style={{ left: "calc(var(--tl-task-width) + " + todayX + "px)" }} />}
              {chartRows}
              <svg className="tl-connections" width={width} height={bodyHeight} aria-hidden>
                <defs>
                  {(Object.keys(lines) as (keyof typeof lines)[]).map((tone) => (
                    <marker key={tone} id={"tl-arrow-" + tone} markerWidth={8} markerHeight={10} markerUnits="userSpaceOnUse" refX={7} refY={5} orient="auto">
                      <path className={"tl-arrow-" + tone} d="M2 2L7 5L2 8" fill="none" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" />
                    </marker>
                  ))}
                </defs>
                {Object.values(lines).flat()}
              </svg>
            </div>
          </div>
        </div>
      ) : (
        <div className="tl-empty">
          <Icon name="calendar" />
          <h3>{emptyProject ? t("timeline.noTasksToSchedule") : t("timeline.noMatchingTasks")}</h3>
          <p>{emptyProject ? t("timeline.addTaskToPlan") : t("timeline.changeOrClearFilters")}</p>
          {emptyProject ? openAdd && <TlButton text={t("timeline.addTask")} onClick={openAdd} icon="plus" /> : <TlButton text={t("timeline.clearFilters")} onClick={clear} />}
        </div>
      )}
      {rows.length > 0 && !rangeVisible && (
        <div className="tl-window-note">{t("timeline.noDatesInRange")}</div>
      )}
    </div>
  );
}

// ── Tab ────────────────────────────────────────────────────────────────────
export interface ProjectTimelineTabProps {
  projectId: string;
  /** Raw task rows (for opening the portal's edit dialog). */
  rawTasks: any[];
  /** Shared schedule from useProjectSchedule (same numbers as header / Overview). */
  schedule: { tasks: TimelineTask[]; today: number };
  sprints: any[];
  phases: any[];
  members: any[];
  canEdit: boolean;
  actorId?: string;
  onAddTask: () => void;
  onEditTask: (rawTask: any) => void;
  initialSelection?: string | null;
  initialFilter?: string;
}

export function ProjectTimelineTab({ projectId, rawTasks, schedule, sprints, phases, members,
  canEdit, actorId, onAddTask, onEditTask, initialSelection = null, initialFilter = "all" }: ProjectTimelineTabProps) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const queryClient = useQueryClient();
  const { tasks, today } = schedule;

  const { data: events = [] } = useScheduleEvents(projectId);

  const assignees = useMemo(() => {
    const m = new Map<string, string>();
    for (const mem of members) if (mem.user_id && mem.users?.full_name) m.set(mem.user_id, mem.users.full_name);
    for (const t of tasks) if (t.assigneeId) m.set(t.assigneeId, t.assigneeName);
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1])) as [string, string][];
  }, [members, tasks]);
  const sortedSprints = useMemo(() => [...sprints].sort((a: any, b: any) => String(a.start_date || "").localeCompare(String(b.start_date || ""))), [sprints]);

  // ── Saving (schedule fields only) + session undo ──
  const [history, setHistory] = useState<{ id: string; before: { start_date: string | null; due_date: string | null; progress: number } }[]>([]);
  const [feedback, setFeedback] = useState("");

  const save = async (task: TimelineTask, patch: { start_date?: string | null; due_date?: string | null; progress?: number }, text: string) => {
    queryClient.setQueryData(["project-tasks", projectId], (old: any[] | undefined) =>
      (old || []).map((t) => (t.id === task.id ? { ...t, ...patch } : t)));
    const { error } = await supabase.from("tasks").update(patch).eq("id", task.id);
    if (error) {
      toast.error(translateError(error));
      queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] });
      return false;
    }
    setFeedback(text);
    await supabase.from("audit_logs").insert({
      actor_id: actorId || null,
      action: "task.schedule_updated",
      target_entity: "tasks",
      target_id: task.id,
      metadata: {
        project_id: projectId, text,
        before: { start_date: task.startDate || null, due_date: task.dueDate || null, progress: task.progress },
        after: patch,
      },
    });
    queryClient.invalidateQueries({ queryKey: ["project-timeline-events", projectId] });
    return true;
  };

  const commit: Commit = async (id, apply) => {
    const current = tasks.find((t) => t.id === id);
    if (!current || !canEdit || current.done) return;
    const revised = apply(current);
    const patch: { start_date?: string | null; due_date?: string | null; progress?: number } = {};
    if (revised.startDate !== current.startDate) patch.start_date = revised.startDate || null;
    if (revised.dueDate !== current.dueDate) patch.due_date = revised.dueDate || null;
    if (revised.progress !== current.progress) patch.progress = revised.progress;
    if (!Object.keys(patch).length) return;
    if (await save(current, patch, changeText(current, revised, tasks))) {
      setHistory((h) => [...h.slice(-24), { id, before: { start_date: current.startDate || null, due_date: current.dueDate || null, progress: current.progress } }]);
    }
  };

  const undo = async () => {
    const last = history[history.length - 1];
    const current = last && tasks.find((t) => t.id === last.id);
    if (!last || !current) return;
    setHistory((h) => h.slice(0, -1));
    await save(current, last.before, t("timeline.undidChange", { name: taskDisplayName(current, tasks) }));
  };

  const requestEdit = (id: string) => {
    const raw = rawTasks.find((t) => t.id === id);
    if (raw) onEditTask(raw);
  };

  return (
    <ProjectTimeline
      tasks={tasks} events={events} phases={phases} sprints={sortedSprints} assignees={assignees} today={today}
      commit={commit} requestAdd={canEdit ? onAddTask : undefined} requestEdit={requestEdit} canEdit={canEdit}
      canUndo={history.length > 0} undo={undo} feedback={feedback}
      initialSelection={initialSelection} initialFilter={initialFilter}
    />
  );
}

// ── Timeline shell (toolbar, filters, chart, panel, footer) ────────────────
function ProjectTimeline({ tasks, events, phases, sprints, assignees, today, commit, requestAdd, requestEdit, canEdit,
  canUndo, undo, feedback, initialSelection, initialFilter }: {
  tasks: TimelineTask[]; events: TimelineEvent[]; phases: any[]; sprints: any[]; assignees: [string, string][]; today: number;
  commit: Commit; requestAdd?: () => void; requestEdit: (id: string) => void; canEdit: boolean;
  canUndo: boolean; undo: () => void; feedback: string; initialSelection: string | null; initialFilter: string;
}) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const startingDay = () => {
    const task = tasks.find((t) => t.id === initialSelection);
    const dates = task && taskDates(task);
    return dates?.start ?? dates?.due ?? today;
  };
  const [selection, setSelection] = useState<string | null>(initialSelection);
  const [panel, setPanel] = useState(Boolean(initialSelection));
  const [compact, setCompact] = useState(false);
  const [visibleDates, setVisibleDates] = useState<{ first: number; last: number } | null>(null);
  const [search, setSearch] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [sprint, setSprint] = useState("all");
  const [health, setHealth] = useState(initialFilter);
  const [grouping, setGrouping] = useState<"Phase" | "Sprint">("Phase");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [scale, setScale] = useState<ZoomKey>("Week");
  const [anchor, setAnchor] = useState(startingDay);
  const [rangeRequest, setRangeRequest] = useState<{ day: number; row: string | null }>(() => ({ day: startingDay(), row: initialSelection }));
  const [preview, setPreview] = useState<{ id: string; value: number } | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreview>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const scheduleFocus = useRef<string | null>(null);
  const drag = useRef<{ id: string; mode: "move" | "start" | "due"; pointer: number; x: number; scrollLeft: number; start: number; due: number; delta: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const zoom = ZOOM[scale];
  const sprintById = useMemo(() => new Map(sprints.map((s: any) => [s.id, s])), [sprints]);

  const allTasks = preview ? tasks.map((t) => (t.id === preview.id ? { ...t, progress: preview.value } : t)) : tasks;
  const model = summarise(allTasks, today);
  const query = search.trim().toLowerCase();
  const filtersActive = Boolean(query) || assignee !== "all" || sprint !== "all" || health !== "all";
  const shownTasks = allTasks.filter((t) => {
    const issue = model.issues.get(t.id)!;
    return (!query || taskDisplayName(t, allTasks).toLowerCase().includes(query)) &&
      (assignee === "all" || (t.assigneeId || UNASSIGNED) === assignee) &&
      (sprint === "all" || (t.sprintId || NO_SPRINT) === sprint) &&
      (health === "all" || (health === "attention" && (issue.overdue || issue.conflicts.length > 0)) ||
        (health === "conflicts" && issue.conflicts.length > 0) || (health === "overdue" && issue.overdue) ||
        (health === "unscheduled" && taskDates(t).due === null));
  });

  // Groups keyed by phase / sprint id (spec 2.5: never mix same-named sprints).
  const groupDefs: [string, string][] = grouping === "Phase"
    ? phases.map((p: any) => [p.id, p.title || p.name || t("timeline.untitledPhase")])
    : sprints.map((s: any) => [s.id, s.name]);
  const groups = new Map<string, { label: string; items: TimelineTask[] }>(groupDefs.map(([id, label]) => [id, { label, items: [] }]));
  for (const tk of shownTasks) {
    const key = (grouping === "Phase" ? tk.phaseId : tk.sprintId) || NO_GROUP;
    if (!groups.has(key)) groups.set(key, { label: grouping === "Phase" ? t("timeline.noPhase") : t("timeline.noSprint"), items: [] });
    groups.get(key)!.items.push(tk);
  }
  const rows: Row[] = Array.from(groups.entries()).flatMap(([gid, group]) => {
    // Spec 2.5: a sprint with no dated tasks still shows, marked as empty (unless filtering).
    const showEmptySprint = grouping === "Sprint" && gid !== NO_GROUP && !filtersActive;
    if (!group.items.length && !showEmptySprint) return [];
    const key = grouping + ":" + gid;
    const items = group.items.slice().sort((a, b) => (taskDates(a).due ?? Infinity) - (taskDates(b).due ?? Infinity));
    const dated = items.some((tk) => tk.dueDate);
    return [{ key, group: true as const, label: group.label, count: showEmptySprint && !dated ? t("timeline.empty") : items.length },
      ...(collapsed[key] ? [] : items.map((item) => ({ key: item.id, group: false as const, item })))];
  });
  const visibleTasks = rows.flatMap((r) => ("item" in r ? [r.item] : []));
  const start = anchor - zoom.lead;
  const rangeVisible = visibleTasks.some((t) => {
    const d = taskDates(t);
    return d.due !== null && d.due >= start && (d.start ?? d.due) < start + zoom.days;
  });

  const clear = () => { setSearch(""); setAssignee("all"); setSprint("all"); setHealth("all"); };
  const focusDate = (day: number, row: string | null = null) => { setAnchor(day); setRangeRequest({ day, row }); };
  const choose = (id: string | null, jump = false) => {
    if (selection !== id) setPreview(null);
    setSelection(id);
    setPanel(true);
    const shouldFocusDates = jump || (!panel && !compact && id !== null);
    if (!shouldFocusDates) return;
    if (jump && !visibleTasks.some((t) => t.id === id)) { clear(); setCollapsed({}); }
    const task = id ? model.byId.get(id) : undefined;
    const date = task ? taskDates(task) : null;
    focusDate(date?.start ?? date?.due ?? anchor, id);
  };

  useEffect(() => {
    if (!initialSelection || selection === initialSelection) return;
    setSelection(initialSelection);
    setPanel(true);
    clear();
    setCollapsed({});
    const task = tasks.find((t) => t.id === initialSelection);
    if (task) { const d = taskDates(task); focusDate(d.start ?? d.due ?? today, task.id); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSelection]);
  useEffect(() => { if (initialFilter) setHealth(initialFilter); }, [initialFilter]);

  const focusSchedule = () => workspace.current?.querySelector<HTMLInputElement>('.tl-panel .tl-dates input[type="date"]')?.focus();
  const schedule = (id: string) => {
    if (selection === id && panel) focusSchedule();
    else { scheduleFocus.current = id; choose(id); }
  };
  useEffect(() => {
    if (panel && scheduleFocus.current === selection && selection !== null) { scheduleFocus.current = null; focusSchedule(); }
  }, [selection, panel]);

  const readVisibleDates = () => {
    const viewport = scroller.current;
    const taskColumn = viewport?.querySelector<HTMLElement>(".tl-row-label");
    if (!viewport || !taskColumn || viewport.clientWidth <= taskColumn.offsetWidth) return;
    const first = start + Math.floor(viewport.scrollLeft / zoom.cell);
    const plotWidth = viewport.clientWidth - taskColumn.offsetWidth;
    const last = Math.min(start + zoom.days - 1, start + Math.ceil((viewport.scrollLeft + plotWidth) / zoom.cell) - 1);
    setVisibleDates((cur) => (cur?.first === first && cur.last === last ? cur : { first, last }));
  };
  const hasRows = rows.length > 0;
  useLayoutEffect(() => {
    const element = scroller.current;
    const taskColumn = element?.querySelector<HTMLElement>(".tl-row-label");
    if (!element || !taskColumn) return;
    const plotWidth = Math.max(0, element.clientWidth - taskColumn.offsetWidth);
    element.scrollLeft = Math.max(0, Math.round((rangeRequest.day - start) * zoom.cell - plotWidth * 0.51));
    const target = rangeRequest.row && Array.from(element.querySelectorAll<HTMLElement>("[data-timeline-row]")).find((r) => r.dataset.timelineRow === rangeRequest.row);
    if (target) element.scrollTop = Math.max(0, target.offsetTop - Math.round(element.clientHeight * 0.3));
    readVisibleDates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeRequest, zoom, hasRows]);
  useLayoutEffect(() => {
    const element = workspace.current;
    if (!element) return;
    const measure = () => { setCompact(element.clientWidth < COMPACT_WIDTH); readVisibleDates(); };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (scroller.current) observer.observe(scroller.current);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, zoom, hasRows]);
  useEffect(() => {
    if (compact && panel) workspace.current?.querySelector<HTMLElement>(".tl-panel .tl-close-panel")?.focus({ preventScroll: true });
  }, [compact, panel]);
  const closePanel = () => {
    setPanel(false);
    if (compact) workspace.current?.querySelector<HTMLElement>(".tl-details-toggle")?.focus({ preventScroll: true });
  };
  const navIndex = visibleTasks.findIndex((t) => t.id === selection);

  const startDrag = (event: React.PointerEvent, task: TimelineTask, mode: "move" | "start" | "due") => {
    const d = taskDates(task);
    if (event.button !== 0 || !event.isPrimary || d.start === null || d.due === null || !scroller.current) return;
    drag.current = { id: task.id, mode, pointer: event.pointerId, x: event.clientX, scrollLeft: scroller.current.scrollLeft,
      start: d.start, due: d.due, delta: 0, moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.pointer !== event.pointerId || !scroller.current) return;
    const distance = event.clientX - g.x + scroller.current.scrollLeft - g.scrollLeft;
    if (Math.abs(distance) > 4) g.moved = true;
    if (!g.moved) return;
    const minDay = toDay("1900-01-01")!;
    const maxDay = toDay("2100-12-31")!;
    let delta = Math.round(distance / zoom.cell);
    const min = g.mode === "due" ? g.start - g.due : minDay - g.start;
    const max = g.mode === "start" ? g.due - g.start : maxDay - g.due;
    delta = Math.max(min, Math.min(max, delta));
    if (delta === g.delta) return;
    g.delta = delta;
    setDragPreview({ id: g.id, start: g.start + (g.mode === "due" ? 0 : delta), due: g.due + (g.mode === "start" ? 0 : delta) });
  };
  const endDrag = (event: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.pointer !== event.pointerId) return;
    drag.current = null;
    setDragPreview(null);
    if (!g.moved) return;
    suppressClick.current = true;
    setTimeout(() => { suppressClick.current = false; }, 0);
    if (event.type === "pointercancel" || !g.delta) return;
    const s = g.start + (g.mode === "due" ? 0 : g.delta);
    const d = g.due + (g.mode === "start" ? 0 : g.delta);
    commit(g.id, (t) => ({ ...t, startDate: toIso(s), dueDate: toIso(d) }));
    choose(g.id);
  };

  const toggleScheduleFilter = (value: string) => {
    const next = health === value ? "all" : value;
    clear();
    setHealth(next);
  };
  const viewportDates = hasRows && visibleDates ? visibleDates : { first: start, last: start + zoom.days - 1 };
  const compactPanel = compact && panel;
  const pageDates = (direction: number) => {
    const day = Math.round((viewportDates.first + viewportDates.last) / 2);
    const step = hasRows && visibleDates ? Math.max(1, viewportDates.last - viewportDates.first) : zoom.step;
    focusDate(day + direction * step);
  };

  return (
    <section className="tl-shell" aria-labelledby="project-timeline-heading">
      <div className="tl-heading">
        <div className="tl-heading-copy">
          <h2 id="project-timeline-heading">{t("timeline.heading")}</h2>
          <div className="tl-heading-meta">
            <span>{t("common.taskCount", { count: tasks.length }).replace(String(tasks.length), formatNumber(tasks.length))}</span>
            <span className="tl-meta-divider" aria-hidden>·</span>
            <span className="tl-project-progress" title={t("timeline.avgProgress")}>
              <progress value={model.progress} max={100} aria-label={t("timeline.avgProgress")} />
              {t("timeline.progressLabel", { pct: formatPercent(model.progress) })}
            </span>
            {model.unscheduled > 0 && (
              <TlButton text={t("timeline.unscheduledCount", { count: formatNumber(model.unscheduled) })} onClick={() => toggleScheduleFilter("unscheduled")}
                pressed={health === "unscheduled"} className="tl-summary-link" />
            )}
            {model.attention.length > 0 && (
              <TlButton text={t("timeline.needAttentionCount", { count: formatNumber(model.attention.length) })} onClick={() => toggleScheduleFilter("attention")}
                icon="warning" pressed={health === "attention"} className="tl-summary-link tl-summary-risk" />
            )}
          </div>
        </div>
        {requestAdd && <TlButton text={t("timeline.addTask")} onClick={requestAdd} icon="plus" className="tl-primary" />}
      </div>

      <div className="tl-workspace" ref={workspace}>
        <div className="tl-tools">
          <div className="tl-view-tools">
            <div className="tl-range-control">
              <TlButton onClick={() => pageDates(-1)} icon="left" label={t("timeline.prevDateRange")} className="tl-icon-button" />
              <span title={t("timeline.datesVisible")}>{toArabicDigits(dateRangeLabel(viewportDates.first, viewportDates.last))}</span>
              <TlButton onClick={() => pageDates(1)} icon="right" label={t("timeline.nextDateRange")} className="tl-icon-button" />
            </div>
            <TlButton text={toArabicDigits(fmtDay(today))} onClick={() => focusDate(today)} icon="calendar"
              title={t("timeline.jumpToTodayTitle", { date: toArabicDigits(fmtFullDay(today)) })} label={t("timeline.jumpToToday")} />
            <div className="tl-tool-spacer" />
            <div className="tl-segment" role="group" aria-label={t("timeline.timelineScale")}>
              {(Object.keys(ZOOM) as ZoomKey[]).map((value) => (
                <button key={value} type="button" aria-pressed={value === scale} onClick={() => setScale(value)}
                  className={value === scale ? "tl-segment-active" : undefined}>{t(`timeline.scales.${value}`, value)}</button>
              ))}
            </div>
            <TlButton text={t("timeline.details")} onClick={panel ? closePanel : () => setPanel(true)} icon="panel"
              label={panel ? t("timeline.hideDetails") : t("timeline.showDetails")} pressed={panel} className="tl-details-toggle" />
          </div>
          <div className="tl-filters">
            <label className="tl-search">
              <Icon name="search" />
              <input type="search" value={search} placeholder={t("timeline.findTask")} aria-label={t("timeline.findTask")} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <TlSelect label={t("timeline.filterAssignee")} value={assignee} onChange={setAssignee}
              options={[["all", t("timeline.allAssignees")], [UNASSIGNED, t("common.unassigned")], ...assignees]} />
            <TlSelect label={t("timeline.filterSprint")} value={sprint} onChange={setSprint}
              options={[["all", t("timeline.allSprints")], [NO_SPRINT, t("timeline.noSprint")], ...sprints.map((s: any) => [s.id, s.name] as [string, string])]} />
            <TlSelect label={t("timeline.filterSchedule")} value={health} onChange={setHealth}
              options={[["all", t("timeline.scheduleStatus")], ["attention", t("timeline.needsAttention")], ["conflicts", t("timeline.dependencyConflicts")], ["overdue", t("timeline.overdue")], ["unscheduled", t("timeline.unscheduled")]]} />
            {filtersActive && <TlButton text={t("common.clear")} onClick={clear} className="tl-text-button" />}
            <div className="tl-tool-spacer" />
            <TlSelect label={t("timeline.groupTasksBy")} value={grouping} onChange={(v) => setGrouping(v as "Phase" | "Sprint")}
              options={[["Phase", t("timeline.groupByPhase")], ["Sprint", t("timeline.groupBySprint")]]} />
          </div>
        </div>

        <div className={"tl-columns" + (panel ? " tl-columns-panel" : "") + (compactPanel ? " tl-compact-panel" : "")}
          onKeyDown={(e) => { if (compactPanel && e.key === "Escape") { e.stopPropagation(); closePanel(); } }}>
          <TimelineChart rows={rows} allTasks={allTasks} model={model} sprintById={sprintById} selection={selection} select={choose} collapsed={collapsed}
            onCollapse={(key) => setCollapsed((p) => ({ ...p, [key]: !p[key] }))} anchor={anchor} zoom={zoom} today={today}
            scroller={scroller} onDragStart={startDrag} onDragMove={moveDrag} onDragEnd={endDrag} dragPreview={dragPreview}
            suppressClick={suppressClick} rangeVisible={rangeVisible} openAdd={requestAdd} clear={clear} emptyProject={!tasks.length}
            onScroll={readVisibleDates} taskCount={visibleTasks.length} schedule={schedule} canEdit={canEdit} />
          {compactPanel && <button type="button" className="tl-panel-backdrop" aria-label={t("timeline.closeDetails")} tabIndex={-1} onClick={closePanel} />}
          {panel && (
            <TimelinePanel key={selection || "summary"} selection={selection} model={model} tasks={allTasks} events={events} sprintById={sprintById}
              onSelect={choose} onClose={closePanel} onBack={() => choose(null)}
              onStep={(offset) => { const next = visibleTasks[navIndex + offset]; if (next) choose(next.id, true); }}
              position={{ index: navIndex, total: visibleTasks.length }} commit={commit} onEdit={requestEdit}
              previewProgress={setPreview} canEdit={canEdit} />
          )}
        </div>

        <div className="tl-footer">
          <div className="tl-legend">
            <span><i className="tl-legend-bar" />{t("timeline.legendProgress")}</span>
            <span><Icon name="calendar" />{t("timeline.legendDueOnly")}</span>
            <span className="tl-legend-dependency" title={t("timeline.legendDependencyTitle")}><Icon name="dependency" />{t("timeline.legendDependency")}</span>
            <span className="tl-legend-risk" title={t("timeline.legendConflictTitle")}><Icon name="warning" />{t("timeline.dependencyConflict")}</span>
            <span className="tl-legend-overdue"><Icon name="clock" />{t("timeline.overdue")}</span>
          </div>
          {canEdit && (
            <div className="tl-history">
              <TlButton text={t("timeline.undo")} onClick={undo} icon="undo" disabled={!canUndo} className="tl-text-button" />
            </div>
          )}
        </div>
      </div>
      {feedback && <p className="tl-feedback" role="status">{feedback}</p>}
      <div className="tl-caption">
        <span role="status">
          {t("timeline.tasksShown", { visible: formatNumber(visibleTasks.length), total: formatNumber(tasks.length) })}
        </span>
        {canEdit && <span>{dragPreview ? toArabicDigits(dateRangeLabel(dragPreview.start, dragPreview.due)) : t("timeline.dragHint")}</span>}
      </div>
    </section>
  );
}
