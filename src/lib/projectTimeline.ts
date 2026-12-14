/**
 * Project Timeline — pure schedule logic.
 * 2026-12-14 PM change: no start date. Bars come from tracked work = time a task spends in an
 * "In progress" status (task_status_history), counted in office hours only, compared to estimated_hours.
 * Ported from the management prototype (Downloads/Z-logs/Ziel One - Timeline.html),
 * with the spec fixes from Project-Timeline-Dev-Note.md:
 *   - a finished prerequisite never causes a conflict (2.3)
 *   - arrows and badges use the same "next working day" rule (2.3)
 * Days are integers (days since epoch, UTC) so date maths never drifts with timezones.
 */

import { stripHtml } from "@/lib/utils";
import { getFullDayWindowMs, getLeaveWindowMs, isFullDayLeave, toPKTDateString, type LeaveRequestLike } from "@/lib/hourlyLeave";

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
  dueDate: string;
  dependsOn: string[];
  tracked: Tracked;
}

/** Work tracked from status changes. first/last are days; minutes are office minutes only. */
export interface Tracked {
  /** false = no status history at all (old or imported task). */
  known: boolean;
  minutes: number;
  first: number | null;
  last: number | null;
}
export const NOT_TRACKED: Tracked = { known: false, minutes: 0, first: null, last: null };

export interface TimelineConflict {
  predecessor: TimelineTask;
}

export interface TimelineIssue {
  conflicts: TimelineConflict[];
  overdue: boolean;
  /** Tracked hours past the estimate: amber up to 20% over, red beyond. */
  over: "amber" | "red" | null;
}

// ── Dates ────────────────────────────────────────────────────────────────────
export const toDay = (iso: string | null | undefined): number | null =>
  iso ? Date.parse(iso + "T00:00:00Z") / DAY_MS : null;
export const toIso = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const weekday = (day: number) => new Date(day * DAY_MS).getUTCDay();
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

/** Bar span (from tracked work) and the optional due-date deadline. */
export const taskDates = (task: Pick<TimelineTask, "tracked" | "dueDate">) => ({
  start: task.tracked.first,
  end: task.tracked.last,
  due: toDay(task.dueDate),
});

export const fmtHours = (minutes: number) => {
  const h = Math.round((minutes / 60) * 10) / 10;
  return (Number.isInteger(h) ? h : h.toFixed(1)) + "h";
};

/** Progress from hours: tracked ÷ estimate, capped at 99% until Done. */
export const hoursProgress = (done: boolean, minutes: number, estimate: number | null) =>
  done ? 100 : estimate ? Math.min(99, Math.round((minutes / 60 / estimate) * 100)) : 0;

/** Planned length of the estimate in calendar days from `first`, at `dayHours` working hours per weekday. */
export function plannedEnd(first: number, estimate: number, dayHours: number) {
  let left = Math.max(1, Math.ceil(estimate / dayHours)) - 1;
  let day = first;
  while (left > 0) { day = nextWorkday(day); left--; }
  return day;
}

// ── Tracking (office hours only) ────────────────────────────────────────────
export interface OfficeHours {
  /** Minutes from midnight, PKT. */
  start: number;
  end: number;
  breakStart: number;
  breakMinutes: number;
}
export const hhmmToMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

type Window = { startMs: number; endMs: number };
const overlap = (a: Window, b: Window) => Math.max(0, Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs));

/**
 * Office milliseconds inside [fromMs, toMs): Mon–Fri only, shift start→end minus the break,
 * skipping holidays (YYYY-MM-DD) and the assignee's leave windows.
 */
export function officeMs(span: Window, office: OfficeHours, holidays: Set<string>, leave: Window[]) {
  let total = 0;
  const lastDay = toPKTDateString(span.endMs - 1);
  for (let day = toPKTDateString(span.startMs); day <= lastDay; day = toIso(toDay(day)! + 1)) {
    const wd = weekday(toDay(day)!);
    if (wd === 0 || wd === 6 || holidays.has(day)) continue;
    const midnight = Date.parse(day + "T00:00:00+05:00");
    const at = (min: number) => midnight + min * 60000;
    const breakEnd = office.breakStart + office.breakMinutes;
    const parts = office.breakMinutes > 0 && office.breakStart > office.start && breakEnd < office.end
      ? [{ startMs: at(office.start), endMs: at(office.breakStart) }, { startMs: at(breakEnd), endMs: at(office.end) }]
      : [{ startMs: at(office.start), endMs: at(office.end) }];
    for (const part of parts) {
      const piece = { startMs: Math.max(span.startMs, part.startMs), endMs: Math.min(span.endMs, part.endMs) };
      if (piece.endMs <= piece.startMs) continue;
      total += piece.endMs - piece.startMs - leave.reduce((sum, l) => sum + overlap(piece, l), 0);
    }
  }
  return Math.max(0, total);
}

/** Approved leave rows → time windows to skip (full days and timed hourly leave). */
export function leaveWindows(leaves: LeaveRequestLike[]): Window[] {
  return leaves.flatMap((l) => {
    const w = isFullDayLeave(l) ? getFullDayWindowMs(l.start_date, l.end_date || l.start_date) : getLeaveWindowMs(l);
    return w ? [w] : [];
  });
}

export type StatusChange = { task_id: string; to_status_id: string | null; changed_at: string };

/** One task's status history → tracked work. Only time in an in_progress-category status counts. */
export function trackTask(
  changes: StatusChange[],
  ctx: { inProgress: Set<string>; done: boolean; completedAt?: string | null; nowMs: number; today: number;
    office: OfficeHours; holidays: Set<string>; leave: Window[] }
): Tracked {
  if (!changes.length) return NOT_TRACKED;
  const sorted = [...changes].sort((a, b) => a.changed_at.localeCompare(b.changed_at));
  const spans: Window[] = [];
  let open: number | null = null;
  for (const c of sorted) {
    const at = Date.parse(c.changed_at);
    const working = !!c.to_status_id && ctx.inProgress.has(c.to_status_id);
    if (working && open === null) open = at;
    if (!working && open !== null) { spans.push({ startMs: open, endMs: at }); open = null; }
  }
  if (open !== null) spans.push({ startMs: open, endMs: Math.max(open, ctx.nowMs) });
  if (!spans.length) return { known: true, minutes: 0, first: null, last: null };
  const ms = spans.reduce((sum, w) => sum + officeMs(w, ctx.office, ctx.holidays, ctx.leave), 0);
  const first = toDay(toPKTDateString(spans[0].startMs))!;
  const doneAt = ctx.completedAt ? Date.parse(ctx.completedAt) : spans[spans.length - 1].endMs;
  const last = ctx.done ? Math.max(first, toDay(toPKTDateString(doneAt))!) : Math.max(first, ctx.today);
  return { known: true, minutes: Math.round(ms / 60000), first, last };
}

export const countLabel = (count: number, label: string) => count + " " + label + (count === 1 ? "" : "s");

// ── Schedule problems ───────────────────────────────────────────────────────
export function taskIssues(task: TimelineTask, byId: Map<string, TimelineTask>, today: number): TimelineIssue {
  const { start, due } = taskDates(task);
  // Conflict = work started while a prerequisite is still open.
  const conflicts = task.done || start === null
    ? []
    : task.dependsOn.flatMap((id) => {
        const predecessor = byId.get(id);
        return predecessor && !predecessor.done ? [{ predecessor }] : [];
      });
  const ratio = task.hours ? task.tracked.minutes / 60 / task.hours : 0;
  const over = ratio > 1.2 ? "red" : ratio > 1 ? "amber" : null;
  return { conflicts, overdue: due !== null && due < today && !task.done, over };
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
    notStarted: tasks.filter((t) => !t.done && t.tracked.first === null).length,
    overEstimate: tasks.filter((t) => issues.get(t.id)!.over).length,
    conflicts: tasks.filter((t) => issues.get(t.id)!.conflicts.length).length,
    overdue: tasks.filter((t) => issues.get(t.id)!.overdue).length,
    attention,
  };
}
export type TimelineModel = ReturnType<typeof summarise>;

export interface TrackingData {
  history: StatusChange[];
  holidays: string[];
  /** Approved leave rows with user_id. */
  leaves: (LeaveRequestLike & { user_id: string })[];
  office: OfficeHours;
  nowMs: number;
  today: number;
}

/** Real task rows (+ sprints, phases, statuses, finish_to_start deps, status history) → timeline tasks. */
export function toTimelineTasks(
  rawTasks: any[],
  ctx: { sprints: any[]; phases: any[]; workflowStatuses: any[]; doneStatusIds: Set<string>; deps: { task_id: string; depends_on_task_id: string }[];
    tracking?: TrackingData }
): TimelineTask[] {
  const inProgress = new Set(ctx.workflowStatuses.filter((s: any) => s.category === "in_progress").map((s: any) => s.id as string));
  const historyByTask = new Map<string, StatusChange[]>();
  for (const h of ctx.tracking?.history || []) historyByTask.set(h.task_id, [...(historyByTask.get(h.task_id) || []), h]);
  const holidays = new Set(ctx.tracking?.holidays || []);
  const leaveByUser = new Map<string, Window[]>();
  for (const l of ctx.tracking?.leaves || []) leaveByUser.set(l.user_id, [...(leaveByUser.get(l.user_id) || []), ...leaveWindows([l])]);
  const statusName = new Map(ctx.workflowStatuses.map((s: any) => [s.id, s.name]));
  const sprintById = new Map(ctx.sprints.map((s: any) => [s.id, s]));
  const phaseById = new Map(ctx.phases.map((p: any) => [p.id, p]));
  const dependsOn = new Map<string, string[]>();
  for (const d of ctx.deps) dependsOn.set(d.task_id, [...(dependsOn.get(d.task_id) || []), d.depends_on_task_id]);
  const ordered = [...rawTasks].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const num = new Map(ordered.map((t, i) => [t.id, i + 1]));
  const mapped: TimelineTask[] = rawTasks.map((t: any) => {
    const sprint = t.sprint_id ? sprintById.get(t.sprint_id) : null;
    const phaseId = t.phase_id || sprint?.phase_id || null;
    const done = !!t.completed_at || (!!t.status_id && ctx.doneStatusIds.has(t.status_id));
    const tr = ctx.tracking;
    const tracked = tr
      ? trackTask(historyByTask.get(t.id) || [], { inProgress, done, completedAt: t.completed_at, nowMs: tr.nowMs, today: tr.today,
          office: tr.office, holidays, leave: (t.assigned_to && leaveByUser.get(t.assigned_to)) || [] })
      : NOT_TRACKED;
    const hours = t.estimated_hours != null ? Number(t.estimated_hours) : null;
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
      progress: hoursProgress(done, tracked.minutes, hours),
      hours,
      dueDate: t.due_date || "",
      dependsOn: dependsOn.get(t.id) || [],
      tracked,
    };
  });
  // Parent (container) task = sum of its subtasks' tracked work.
  const children = new Map<string, TimelineTask[]>();
  rawTasks.forEach((t: any, i) => { if (t.parent_id) children.set(t.parent_id, [...(children.get(t.parent_id) || []), mapped[i]]); });
  return mapped.map((task) => {
    const kids = children.get(task.id);
    if (!kids?.length) return task;
    const firsts = kids.map((k) => k.tracked.first).filter((d): d is number => d !== null);
    const lasts = kids.map((k) => k.tracked.last).filter((d): d is number => d !== null);
    const minutes = kids.reduce((sum, k) => sum + k.tracked.minutes, 0);
    const tracked: Tracked = {
      known: kids.some((k) => k.tracked.known),
      minutes,
      first: firsts.length ? Math.min(...firsts) : null,
      last: lasts.length ? Math.max(...lasts) : null,
    };
    return { ...task, tracked, progress: hoursProgress(task.done, minutes, task.hours) };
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

/** Spec 2.7 — earliest and latest of tracked work and due dates across tasks. */
export function scheduleRange(tasks: TimelineTask[]) {
  const days = tasks.flatMap((t) => [t.tracked.first, t.tracked.last, toDay(t.dueDate)]).filter((d): d is number => d !== null);
  return days.length ? { first: Math.min(...days), last: Math.max(...days) } : null;
}

/** Spec 2.5 — task worked or due outside its sprint's start/end. */
export function outsideSprint(task: TimelineTask, sprint: { name: string; start_date?: string | null; end_date?: string | null } | undefined) {
  if (!sprint) return null;
  const { start, end, due } = taskDates(task);
  const sStart = toDay(sprint.start_date);
  const sEnd = toDay(sprint.end_date);
  const first = start ?? due;
  const last = due ?? end;
  if (first === null || last === null || (sStart === null && sEnd === null)) return null;
  const outside = (sStart !== null && first < sStart) || (sEnd !== null && last > sEnd);
  if (!outside) return null;
  return sprint.name + (sStart !== null && sEnd !== null ? " runs " + dateRangeLabel(sStart, sEnd) : "");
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
