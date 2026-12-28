import { describe, expect, it } from "vitest";
import { ruleProblem, type Rule } from "./automationRule";

const rule = (x: Partial<Rule> = {}): Rule => ({ name: "Notify", description: "Tell the PM", status: "draft", trigger_type: "status_change", conditions: [], actions: [{ type: "resolve_blocker", params: {} }], priority: 0, allow_triggering_other_rules: false, ...x });

describe("ruleProblem", () => {
  it("accepts a complete rule", () => expect(ruleProblem(rule())).toBeNull());
  it("asks for the name and description first", () => expect(ruleProblem(rule({ description: " ", actions: [] }))?.at.on).toBe("rule"));
  it("points at the condition that has no value", () => expect(ruleProblem(rule({ conditions: [{ field: "priority", operator: "eq", value: "high" }, { field: "status_id", operator: "eq", value: "" }] }))?.at).toEqual({ on: "condition", i: 1 }));
  it("needs at least one action", () => expect(ruleProblem(rule({ actions: [] }))?.text).toBe("Add at least one action."));
  it("points at the action that is not set up", () => {
    const note = { title: "Hi", message_template: "Text" };
    expect(ruleProblem(rule({ actions: [{ type: "notify_user", params: note }, { type: "notify_user", params: { ...note, recipient: "specific_user" } }] }))?.at).toEqual({ on: "action", i: 1 });
    expect(ruleProblem(rule({ actions: [{ type: "change_status" }] }))?.at).toEqual({ on: "action", i: 0 });
  });
});
