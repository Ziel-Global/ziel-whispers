/**
 * Project Timeline — pure schedule logic.
 * Ported from the management prototype (Downloads/Z-logs/Ziel One - Timeline.html),
 * with the spec fixes from Project-Timeline-Dev-Note.md:
 *   - a finished prerequisite never causes a conflict (2.3)
 *   - arrows and badges use the same "next working day" rule (2.3)
 * Days are integers (days since epoch, UTC) so date maths never drifts with timezones.
 */

import { stripHtml } from "@/lib/utils";

export const DAY_MS = 86400000;

export interface TimelineTask {
  id: string;
  /** Short display number, used to tell apart tasks with the same name. */
  num: number;
  name: string;
  sub: string;
  assigneeId: string | null;
  assigneeName: string;
  sprintId: string | null;
  sprintName: string | null;
  phaseId: string | null;
  phaseName: string | null;
  priority: string;
  stage: string;
  done: boolean;
  progress: number;
  hours: number | null;
  startDate: string;
  dueDate: string;
  dependsOn: string[];
}

export interface TimelineConflict {
  predecessor: TimelineTask;
  earliest: number;
  days: number;
}

export interface TimelineIssue {
  conflicts: TimelineConflict[];
  overdue: boolean;
}

// ── Dates ────────────────────────────────────────────────────────────────────
export const toDay = (iso: string | null | undefined): number | null =>
  iso ? Date.parse(iso + "T00:00:00Z") / DAY_MS : null;
export const toIso = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const weekday = (day: number) => new Date(day * DAY_MS).getUTCDay();
// ponytail: weekends only; add holidays/leave per assignee when that data is wired in (spec 1.2).
export const isWorkday = (day: number) => weekday(day) !== 0 && weekday(day) !== 6;
export const nextWorkday = (day: number) => {
  let next = day + 1;
  while (!isWorkday(next)) next++;
  return next;
};

export const fmtDay = (day: number, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(day * DAY_MS);
export const fmtFullDay = (day: number) => fmtDay(day, { day: "numeric", month: "short", year: "numeric" });

export function dateRangeLabel(first: number, last: number) {
  if (first === last) return fmtFullDay(first);
  const firstMonth = toIso(first).slice(0, 7);
  const lastMonth = toIso(last).slice(0, 7);
  const firstLabel =
    firstMonth === lastMonth
      ? fmtDay(first, { day: "numeric" })
      : firstMonth.slice(0, 4) === lastMonth.slice(0, 4)
        ? fmtDay(first)
        : fmtFullDay(first);
  return firstLabel + " – " + fmtFullDay(last);
}

/** Spec 2.1 rule. Returns a message when broken, "" when fine. Used by the timeline and the task dialogs. */
export function taskDateRangeProblem(startDate?: string | null, dueDate?: string | null) {
  if (startDate && !dueDate) return "Set a due date when adding a start date.";
  if (startDate && dueDate && startDate > dueDate) return "The due date must be on or after the start date.";
  return "";
}

export const taskDates = (task: Pick<TimelineTask, "startDate" | "dueDate">) => ({
  start: toDay(task.startDate),
  due: toDay(task.dueDate),
});

export const countLabel = (count: number, label: string) => count + " " + label + (count === 1 ? "" : "s");

// ── Schedule problems ───────────────────────────────────────────────────────
export function taskIssues(task: TimelineTask, byId: Map<string, TimelineTask>, today: number): TimelineIssue {
  const { start, due } = taskDates(task);
  const conflicts = task.done
    ? []
    : task.dependsOn.flatMap((id) => {
        const predecessor = byId.get(id);
        if (!predecessor || predecessor.done) return [];
        const predecessorDue = taskDates(predecessor).due;
        if (start === null || predecessorDue === null) return [];
        const earliest = nextWorkday(predecessorDue);
        return start < earliest ? [{ predecessor, earliest, days: earliest - start }] : [];
      });
  return { conflicts, overdue: due !== null && due < today && !task.done };
}

export function taskDisplayName(task: TimelineTask, tasks: TimelineTask[]) {
  return tasks.some((other) => other.id !== task.id && other.name === task.name) ? task.name + " · #" + task.num : task.name;
}

export function summarise(tasks: TimelineTask[], today: number) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const issues = new Map(tasks.map((t) => [t.id, taskIssues(t, byId, today)]));
  const attention = tasks.filter((t) => {
    const issue = issues.get(t.id)!;
    return issue.overdue || issue.conflicts.length > 0;
  });
  return {
    byId,
    issues,
    progress: tasks.length ? Math.round(tasks.reduce((sum, t) => sum + t.progress, 0) / tasks.length) : 0,
    completed: tasks.filter((t) => t.done).length,
    unscheduled: tasks.filter((t) => taskDates(t).due === null).length,
    conflicts: tasks.filter((t) => issues.get(t.id)!.conflicts.length).length,
    overdue: tasks.filter((t) => issues.get(t.id)!.overdue).length,
    attention,
  };
}
export type TimelineModel = ReturnType<typeof summarise>;

/** Real task rows (+ sprints, phases, statuses, finish_to_start deps) → timeline tasks. */
export function toTimelineTasks(
  rawTasks: any[],
  ctx: { sprints: any[]; phases: any[]; workflowStatuses: any[]; doneStatusIds: Set<string>; deps: { task_id: string; depends_on_task_id: string }[] }
): TimelineTask[] {
  const statusName = new Map(ctx.workflowStatuses.map((s: any) => [s.id, s.name]));
  const sprintById = new Map(ctx.sprints.map((s: any) => [s.id, s]));
  const phaseById = new Map(ctx.phases.map((p: any) => [p.id, p]));
  const dependsOn = new Map<string, string[]>();
  for (const d of ctx.deps) dependsOn.set(d.task_id, [...(dependsOn.get(d.task_id) || []), d.depends_on_task_id]);
  const ordered = [...rawTasks].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const num = new Map(ordered.map((t, i) => [t.id, i + 1]));
  return rawTasks.map((t: any) => {
    const sprint = t.sprint_id ? sprintById.get(t.sprint_id) : null;
    const phaseId = t.phase_id || sprint?.phase_id || null;
    const done = !!t.completed_at || (!!t.status_id && ctx.doneStatusIds.has(t.status_id));
    return {
      id: t.id,
      num: num.get(t.id) || 0,
      name: t.title,
      sub: stripHtml(t.description).replace(/\s+/g, " ").trim(),
      assigneeId: t.assigned_to || null,
      assigneeName: t.users?.full_name || "Unassigned",
      sprintId: t.sprint_id || null,
      sprintName: sprint?.name || null,
      phaseId,
      phaseName: phaseId ? phaseById.get(phaseId)?.title || phaseById.get(phaseId)?.name || null : null,
      priority: t.priority || "medium",
      stage: statusName.get(t.status_id) || t.status || "—",
      done,
      progress: done ? 100 : Math.max(0, Math.min(100, Number(t.progress) || 0)),
      hours: t.estimated_hours != null ? Number(t.estimated_hours) : null,
      startDate: t.start_date || "",
      dueDate: t.due_date || "",
      dependsOn: dependsOn.get(t.id) || [],
    };
  });
}

/** Today in the user's own timezone (spec 1.2). */
export const todayDay = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
};

/**
 * Spec 2.6 — same rules as compute_project_health():
 * Delayed (> half of open tasks overdue), At Risk (any overdue or conflict), On Track, else Not assessed.
 */
export function scheduleHealth(tasks: TimelineTask[], model: TimelineModel) {
  const scheduled = tasks.some((t) => t.dueDate);
  if (!scheduled) return { status: null as string | null, reason: "No tasks are scheduled yet, so health cannot be assessed." };
  const open = tasks.length - model.completed;
  const status = open > 0 && model.overdue * 2 > open ? "delayed" : model.overdue || model.conflicts ? "at_risk" : "on_track";
  const reason = model.overdue || model.conflicts
    ? countLabel(model.overdue, "overdue task") + " and " + countLabel(model.conflicts, "dependency conflict")
    : "No overdue tasks or dependency conflicts";
  return { status, reason };
}

/** Spec 2.7 — earliest start/due and latest due across tasks. */
export function scheduleRange(tasks: TimelineTask[]) {
  const days = tasks.flatMap((t) => [toDay(t.startDate), toDay(t.dueDate)]).filter((d): d is number => d !== null);
  return days.length ? { first: Math.min(...days), last: Math.max(...days) } : null;
}

/** Spec 2.5 — task dated outside its sprint's start/end. */
export function outsideSprint(task: TimelineTask, sprint: { name: string; start_date?: string | null; end_date?: string | null } | undefined) {
  if (!sprint) return null;
  const { start, due } = taskDates(task);
  const sStart = toDay(sprint.start_date);
  const sEnd = toDay(sprint.end_date);
  const first = start ?? due;
  if (first === null || due === null || (sStart === null && sEnd === null)) return null;
  const outside = (sStart !== null && first < sStart) || (sEnd !== null && due > sEnd);
  if (!outside) return null;
  return sprint.name + (sStart !== null && sEnd !== null ? " runs " + dateRangeLabel(sStart, sEnd) : "");
}

/** Plain-language change text for the activity / audit log (spec 2.11). */
export function changeText(before: TimelineTask, after: TimelineTask, tasks: TimelineTask[]) {
  const name = taskDisplayName(after, tasks);
  const fields: string[] = [];
  if (before.startDate !== after.startDate || before.dueDate !== after.dueDate) {
    const { start, due } = taskDates(after);
    fields.push(
      due === null
        ? "cleared the schedule"
        : start === null
          ? "set the due date to " + fmtFullDay(due)
          : "scheduled " + fmtDay(start) + " to " + fmtFullDay(due)
    );
  }
  if (before.progress !== after.progress) fields.push("set progress to " + after.progress + "%");
  return name + " · " + (fields.join(", ") || "updated task") + ".";
}

// ── Chart geometry ──────────────────────────────────────────────────────────
export const ZOOM = {
  Day: { days: 35, cell: 52, tick: 1, step: 7, lead: 17 },
  Week: { days: 63, cell: 24, tick: 7, step: 28, lead: 28 },
  Month: { days: 182, cell: 8, tick: 14, step: 84, lead: 70 },
} as const;
export type ZoomKey = keyof typeof ZOOM;
export type Zoom = (typeof ZOOM)[ZoomKey];
export const TASK_ROW = 56;
export const GROUP_ROW = 40;
export const COMPACT_WIDTH = 800;

export function timelineAxis(start: number, zoom: Zoom) {
  const months: { offset: number; span: number; label: string }[] = [];
  for (let offset = 0; offset < zoom.days; ) {
    const day = new Date((start + offset) * DAY_MS);
    const nextMonth = Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1) / DAY_MS;
    const span = Math.min(zoom.days - offset, nextMonth - start - offset);
    months.push({ offset, span, label: fmtDay(start + offset, { month: "long", year: "numeric" }) });
    offset += span;
  }
  const ticks: { offset: number; span: number; day: number; label: string }[] = [];
  for (let offset = 0; offset < zoom.days; ) {
    const day = start + offset;
    const toMonday = (8 - weekday(day)) % 7 || 7;
    const tickLength = zoom.tick === 1 ? 1 : weekday(day) === 1 ? zoom.tick : toMonday;
    const span = Math.min(tickLength, zoom.days - offset);
    ticks.push({ offset, span, day, label: zoom.tick === 1 ? fmtDay(day, { weekday: "short", day: "numeric" }) : fmtDay(day) });
    offset += span;
  }
  return { months, ticks };
}

export interface BarGeometry {
  start: number;
  finish: number;
  startVisible: boolean;
  finishVisible: boolean;
  y: number;
}

/** Right-angled dependency arrow with rounded corners, routed around labels when bars are close. */
export function dependencyPath(source: BarGeometry, target: BarGeometry, width: number) {
  const fromX = Math.min(width - 1, source.finish + 2);
  const toX = Math.max(2, target.start - 2);
  const fromY = source.y;
  const toY = target.y;
  let bends: number[][];
  if (toX - fromX >= 24) {
    const middleX = Math.round((fromX + toX) / 2);
    bends = [[middleX, fromY], [middleX, toY]];
  } else {
    const exitX = Math.min(width - 1, fromX + 13);
    const entryX = Math.max(1, toX - 13);
    const bridgeY = toY - Math.sign(toY - fromY) * (TASK_ROW / 2 - 2);
    bends = [[exitX, fromY], [exitX, bridgeY], [entryX, bridgeY], [entryX, toY]];
  }
  const points = [[fromX, fromY], ...bends, [toX, toY]].filter(
    ([x, y], index, all) => !index || x !== all[index - 1][0] || y !== all[index - 1][1]
  );
  const toward = ([x, y]: number[], [nextX, nextY]: number[], distance: number) => [
    x + Math.sign(nextX - x) * distance,
    y + Math.sign(nextY - y) * distance,
  ];
  const distance = ([x, y]: number[], [nextX, nextY]: number[]) => Math.abs(nextX - x) + Math.abs(nextY - y);
  let path = "M" + points[0].join(" ");
  for (let i = 1; i < points.length - 1; i++) {
    const previous = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const radius = Math.min(6, distance(corner, previous) / 2, distance(corner, next) / 2);
    path += " L" + toward(corner, previous, radius).join(" ") + " Q" + corner.join(" ") + " " + toward(corner, next, radius).join(" ");
  }
  return path + " L" + points[points.length - 1].join(" ");
}
