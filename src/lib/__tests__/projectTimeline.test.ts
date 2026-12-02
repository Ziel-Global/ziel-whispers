import { describe, expect, it } from "vitest";
import { outsideSprint, scheduleHealth, summarise, taskDateRangeProblem, toDay, type TimelineTask } from "@/lib/projectTimeline";

const task = (over: Partial<TimelineTask>): TimelineTask => ({
  id: "x", num: 1, name: "Task", sub: "", assigneeId: null, assigneeName: "—",
  sprintId: null, sprintName: null, phaseId: null, phaseName: null,
  priority: "medium", stage: "Todo", done: false, progress: 0, hours: null,
  startDate: "", dueDate: "", dependsOn: [], ...over,
});

const TODAY = toDay("2026-12-01")!; // Tuesday

describe("project timeline rules (spec 2.2 / 2.3 / 2.1)", () => {
  it("overdue only when due before today and not done; due today is not overdue", () => {
    const m = summarise([
      task({ id: "a", dueDate: "2026-11-30" }),
      task({ id: "b", dueDate: "2026-11-30", done: true }),
      task({ id: "c", dueDate: "2026-12-01" }),
    ], TODAY);
    expect([m.issues.get("a")!.overdue, m.issues.get("b")!.overdue, m.issues.get("c")!.overdue]).toEqual([true, false, false]);
  });

  it("prerequisite due Friday: Monday start is fine, same Friday start conflicts by 3 days", () => {
    const pre = task({ id: "pre", dueDate: "2026-12-04" }); // Friday
    const ok = task({ id: "ok", startDate: "2026-12-07", dueDate: "2026-12-08", dependsOn: ["pre"] });
    const bad = task({ id: "bad", startDate: "2026-12-04", dueDate: "2026-12-08", dependsOn: ["pre"] });
    const m = summarise([pre, ok, bad], TODAY);
    expect(m.issues.get("ok")!.conflicts).toHaveLength(0);
    expect(m.issues.get("bad")!.conflicts[0].days).toBe(3);
  });

  it("a finished prerequisite never causes a conflict", () => {
    const pre = task({ id: "pre", dueDate: "2026-12-10", done: true });
    const dep = task({ id: "dep", startDate: "2026-12-02", dueDate: "2026-12-03", dependsOn: ["pre"] });
    expect(summarise([pre, dep], TODAY).conflicts).toBe(0);
  });

  it("health (2.6): not assessed / delayed / at risk / on track", () => {
    const h = (tasks: TimelineTask[]) => scheduleHealth(tasks, summarise(tasks, TODAY)).status;
    expect(h([task({ id: "a" })])).toBeNull();
    // 2 open, 2 overdue → more than half → delayed
    expect(h([task({ id: "a", dueDate: "2026-11-20" }), task({ id: "b", dueDate: "2026-11-21" })])).toBe("delayed");
    // 2 open, 1 overdue → exactly half → at risk
    expect(h([task({ id: "a", dueDate: "2026-11-20" }), task({ id: "b", dueDate: "2026-12-20" })])).toBe("at_risk");
    // fixing the overdue task (done) → on track
    expect(h([task({ id: "a", dueDate: "2026-11-20", done: true }), task({ id: "b", dueDate: "2026-12-20" })])).toBe("on_track");
  });

  it("sprint warning (2.5) only when dated outside the sprint", () => {
    const sprint = { name: "Sprint 14", start_date: "2026-11-24", end_date: "2026-12-05" };
    expect(outsideSprint(task({ startDate: "2026-11-25", dueDate: "2026-12-04" }), sprint)).toBeNull();
    expect(outsideSprint(task({ startDate: "2026-11-25", dueDate: "2026-12-09" }), sprint)).toContain("Sprint 14");
    expect(outsideSprint(task({ dueDate: "2026-11-20" }), sprint)).toContain("Sprint 14");
    expect(outsideSprint(task({}), sprint)).toBeNull();
  });

  it("start date needs a due date and must not be after it", () => {
    expect(taskDateRangeProblem("2026-12-02", "")).not.toBe("");
    expect(taskDateRangeProblem("2026-12-05", "2026-12-02")).not.toBe("");
    expect(taskDateRangeProblem("2026-12-02", "2026-12-02")).toBe("");
    expect(taskDateRangeProblem("", "")).toBe("");
  });
});
