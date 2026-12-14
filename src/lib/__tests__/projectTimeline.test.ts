import { describe, expect, it } from "vitest";
import {
  NOT_TRACKED, hoursProgress, officeMs, outsideSprint, scheduleHealth, summarise, toDay, trackTask,
  type OfficeHours, type TimelineTask, type Tracked,
} from "@/lib/projectTimeline";

const task = (over: Partial<TimelineTask>): TimelineTask => ({
  id: "x", num: 1, name: "Task", sub: "", assigneeId: null, assigneeName: "—",
  sprintId: null, sprintName: null, phaseId: null, phaseName: null,
  priority: "medium", stage: "Todo", done: false, progress: 0, hours: null,
  dueDate: "", dependsOn: [], tracked: NOT_TRACKED, ...over,
});
const started = (first: string, last: string, minutes = 0): Tracked => ({ known: true, minutes, first: toDay(first), last: toDay(last) });

const TODAY = toDay("2026-12-01")!; // Tuesday
// Office: 10 AM – 7 PM, 1 PM break of 60 min → 8h a day.
const OFFICE: OfficeHours = { start: 600, end: 1140, breakStart: 780, breakMinutes: 60 };
const pkt = (s: string) => Date.parse(s + ":00+05:00");
const hours = (from: string, to: string, holidays: string[] = [], leave: { startMs: number; endMs: number }[] = []) =>
  officeMs({ startMs: pkt(from), endMs: pkt(to) }, OFFICE, new Set(holidays), leave) / 3600000;

describe("tracked hours (office hours only)", () => {
  it("Mon 10 AM → Tue 10 AM is one working day = 8h, not 24h", () => {
    expect(hours("2026-12-07T10:00", "2026-12-08T10:00")).toBe(8);
  });
  it("Mon 3 PM → Tue 12 PM = 4h + 2h = 6h", () => {
    expect(hours("2026-12-07T15:00", "2026-12-08T12:00")).toBe(6);
  });
  it("lunch break 1–2 PM is skipped", () => {
    expect(hours("2026-12-07T12:00", "2026-12-07T15:00")).toBe(2);
  });
  it("Fri 5 PM → Mon 11 AM skips the weekend = 3h", () => {
    expect(hours("2026-12-04T17:00", "2026-12-07T11:00")).toBe(3);
  });
  it("holidays and leave add nothing", () => {
    expect(hours("2026-12-07T10:00", "2026-12-09T10:00", ["2026-12-08"])).toBe(8);
    const leaveTue = { startMs: pkt("2026-12-08T00:00"), endMs: pkt("2026-12-09T00:00") };
    expect(hours("2026-12-07T10:00", "2026-12-09T10:00", [], [leaveTue])).toBe(8);
    const hourly = { startMs: pkt("2026-12-07T10:00"), endMs: pkt("2026-12-07T12:00") };
    expect(hours("2026-12-07T10:00", "2026-12-07T19:00", [], [hourly])).toBe(6);
  });

  it("only In Progress time counts; pause is skipped; reopen keeps adding", () => {
    const ip = "s-ip", hold = "s-hold", done = "s-done";
    const at = (d: string) => new Date(pkt(d)).toISOString();
    const t = trackTask([
      { task_id: "a", to_status_id: "s-todo", changed_at: at("2026-12-07T09:00") },
      { task_id: "a", to_status_id: ip, changed_at: at("2026-12-07T10:00") },
      { task_id: "a", to_status_id: hold, changed_at: at("2026-12-07T12:00") }, // 2h
      { task_id: "a", to_status_id: ip, changed_at: at("2026-12-08T10:00") },
      { task_id: "a", to_status_id: done, changed_at: at("2026-12-08T11:00") }, // +1h
      { task_id: "a", to_status_id: ip, changed_at: at("2026-12-09T10:00") },   // reopened
      { task_id: "a", to_status_id: done, changed_at: at("2026-12-09T11:00") }, // +1h
    ], { inProgress: new Set([ip]), done: true, completedAt: at("2026-12-09T11:00"), nowMs: pkt("2026-12-10T10:00"),
      today: toDay("2026-12-10")!, office: OFFICE, holidays: new Set(), leave: [] });
    expect(t.minutes).toBe(240);
    expect([t.first, t.last]).toEqual([toDay("2026-12-07"), toDay("2026-12-09")]);
  });

  it("To do → Done without In Progress = 0h; no history = not tracked", () => {
    const base = { inProgress: new Set(["ip"]), done: true, nowMs: 0, today: TODAY, office: OFFICE, holidays: new Set<string>(), leave: [] };
    expect(trackTask([{ task_id: "a", to_status_id: "done", changed_at: "2026-12-01T05:00:00Z" }], base))
      .toEqual({ known: true, minutes: 0, first: null, last: null });
    expect(trackTask([], base).known).toBe(false);
  });

  it("progress = tracked ÷ estimate, capped at 99% until done", () => {
    expect(hoursProgress(false, 300, 10)).toBe(50);
    expect(hoursProgress(false, 900, 10)).toBe(99);
    expect(hoursProgress(true, 60, 10)).toBe(100);
    expect(hoursProgress(false, 300, null)).toBe(0);
  });
});

describe("project timeline rules", () => {
  it("overdue only when due before today and not done; due today is not overdue", () => {
    const m = summarise([
      task({ id: "a", dueDate: "2026-11-30" }),
      task({ id: "b", dueDate: "2026-11-30", done: true }),
      task({ id: "c", dueDate: "2026-12-01" }),
    ], TODAY);
    expect([m.issues.get("a")!.overdue, m.issues.get("b")!.overdue, m.issues.get("c")!.overdue]).toEqual([true, false, false]);
  });

  it("over estimate: up to 20% amber, beyond red", () => {
    const m = summarise([
      task({ id: "ok", hours: 10, tracked: started("2026-11-30", "2026-12-01", 600) }),
      task({ id: "amber", hours: 10, tracked: started("2026-11-30", "2026-12-01", 660) }),
      task({ id: "red", hours: 10, tracked: started("2026-11-30", "2026-12-01", 840) }),
    ], TODAY);
    expect(["ok", "amber", "red"].map((id) => m.issues.get(id)!.over)).toEqual([null, "amber", "red"]);
  });

  it("conflict when work started while a prerequisite is still open", () => {
    const pre = task({ id: "pre" });
    const startedEarly = task({ id: "dep", dependsOn: ["pre"], tracked: started("2026-11-30", "2026-12-01") });
    const notStarted = task({ id: "wait", dependsOn: ["pre"] });
    const m = summarise([pre, startedEarly, notStarted], TODAY);
    expect(m.issues.get("dep")!.conflicts).toHaveLength(1);
    expect(m.issues.get("wait")!.conflicts).toHaveLength(0);
    expect(summarise([{ ...pre, done: true }, startedEarly], TODAY).conflicts).toBe(0);
  });

  it("health (2.6): not assessed / delayed / at risk / on track", () => {
    const h = (tasks: TimelineTask[]) => scheduleHealth(tasks, summarise(tasks, TODAY)).status;
    expect(h([task({ id: "a" })])).toBeNull();
    expect(h([task({ id: "a", dueDate: "2026-11-20" }), task({ id: "b", dueDate: "2026-11-21" })])).toBe("delayed");
    expect(h([task({ id: "a", dueDate: "2026-11-20" }), task({ id: "b", dueDate: "2026-12-20" })])).toBe("at_risk");
    expect(h([task({ id: "a", dueDate: "2026-11-20", done: true }), task({ id: "b", dueDate: "2026-12-20" })])).toBe("on_track");
  });

  it("sprint warning (2.5) when worked or due outside the sprint", () => {
    const sprint = { name: "Sprint 14", start_date: "2026-11-24", end_date: "2026-12-05" };
    expect(outsideSprint(task({ tracked: started("2026-11-25", "2026-12-01"), dueDate: "2026-12-04" }), sprint)).toBeNull();
    expect(outsideSprint(task({ tracked: started("2026-11-20", "2026-12-01") }), sprint)).toContain("Sprint 14");
    expect(outsideSprint(task({ dueDate: "2026-12-09" }), sprint)).toContain("Sprint 14");
    expect(outsideSprint(task({}), sprint)).toBeNull();
  });
});
