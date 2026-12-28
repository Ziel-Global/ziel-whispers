// What a saved automation rule must hold. Kept apart from the builder so it can be tested.
export type Condition = { field: string; operator: string; value: string };
export type Action = { type: string; params?: Record<string, any> };
export type Rule = { name: string; description: string; status: string; trigger_type: string; conditions: Condition[]; actions: Action[]; priority: number; allow_triggering_other_rules: boolean };

const filled = (v: unknown) => !!String(v ?? "").trim();
export const actionReady = ({ type, params: p = {} }: Action): boolean => {
  if (type === "change_status") return filled(p.status_id);
  if (type === "assign_user") return filled(p.user_id);
  if (type === "assign_role") return filled(p.role_id);
  if (type === "reassign_to_stage_owner") return filled(p.status_id) && filled(p.lookup_by);
  if (type === "add_comment") return filled(p.body);
  if (type === "resolve_blocker") return true;
  if (type === "notify_user") return filled(p.title) && filled(p.message_template) && (p.recipient !== "specific_user" || filled(p.user_id));
  return false;
};

export type Spot = { on: "rule" | "trigger" | "condition" | "action"; i: number };
/** The first thing that stops the rule from being saved, and where it is; null when the rule is complete. */
export function ruleProblem(r: Rule): { text: string; at: Spot } | null {
  if (!filled(r.name) || !filled(r.description)) return { text: "Enter the required name and description.", at: { on: "rule", i: 0 } };
  const c = r.conditions.findIndex((x) => !filled(x.value));
  if (c >= 0) return { text: "Complete every condition.", at: { on: "condition", i: c } };
  if (!r.actions.length) return { text: "Add at least one action.", at: { on: "rule", i: 0 } };
  const a = r.actions.findIndex((x) => !actionReady(x));
  return a >= 0 ? { text: "Complete every action configuration.", at: { on: "action", i: a } } : null;
}
