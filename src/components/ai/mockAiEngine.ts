import {
  ACTION_SCHEMAS,
  KNOWN_PROJECTS,
  MOCK_DIRECTORY,
  MOCK_LEAVE_REQUESTS,
  MOCK_PLANNING_PROFILES,
  MOCK_PROJECTS,
  PERFORMANCE_WINDOW,
  PLANNED_WORK_EFFORT,
  PLANNING_WINDOW,
  STAFFING_STREAMS,
  type PlanningMetricBlock,
} from "./mockData";
import {
  canAccessPlanning,
  isAdminRole,
  isClientRoleAi,
  isEmployeeRole,
  isManagerRole,
} from "./roleMapping";
import type {
  AiActionType,
  AiAnswer,
  AiChatMessage,
  AiConversationContext,
  AiDirectoryPerson,
  AiDraftAction,
  AiIssue,
  AiPersonSlot,
  AiQueryChoices,
  AiQueryContext,
  AiUserContext,
  AiWorkItem,
} from "./types";

const ACTION_VERBS =
  "fix|resolve|investigate|redesign|design|develop|implement|add|update|test|review|prepare|document|integrate|complete|build|deploy|check|configure|optimise|optimize|write|create|remove|verify|analyse|analyze|research|contact|send|make|finish|refactor|migrate|set up|follow up|discuss|coordinate|validate|arrange|organise|organize|call|meet|draft|deliver|audit|conduct|ensure|report|compare|evaluate|confirm|install|improve|support";
const VERB_START = new RegExp(`^(?:please\\s+)?(?:${ACTION_VERBS})\\b`, "i");

export const PEOPLE_FIELDS: Array<"Assignee" | "Project manager" | "Team members"> = [
  "Assignee",
  "Project manager",
  "Team members",
];

const clean = (s?: string) =>
  (s || "")
    .trim()
    .replace(/[.,;]+$/, "")
    .replace(/^["']|["']$/g, "")
    .trim();

const pick = (s: string, re: RegExp, fallback = "") => clean((s.match(re) || [])[1] || fallback);
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
export const sameText = (a?: string, b?: string) =>
  String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

const inProjects = (p: string, projects: string[]) =>
  !!p && projects.some((x) => sameText(x, p));

export const assignedProject = (user: AiUserContext, p: string) =>
  inProjects(p, user.projects);
export const managedProject = (user: AiUserContext, p: string) =>
  inProjects(p, user.managed);
export const canReadProject = (user: AiUserContext, p: string) =>
  isAdminRole(user.role) || assignedProject(user, p) || managedProject(user, p);

export function getSelfPerson(user: AiUserContext): AiDirectoryPerson | undefined {
  const byName = MOCK_DIRECTORY.find((p) => sameText(p.name, user.name));
  if (byName) return byName;
  const byDir = MOCK_DIRECTORY.find((p) => p.id === user.directoryId);
  if (byDir) {
    return {
      ...byDir,
      name: user.name,
      initials: user.initials,
      projects: user.projects,
    };
  }
  return undefined;
}

export function canSeeWork(user: AiUserContext, p?: AiDirectoryPerson | null): boolean {
  if (!p) return false;
  if (isAdminRole(user.role)) return true;
  if (p.id === user.directoryId || sameText(p.name, user.name)) return true;
  if (isManagerRole(user.role)) {
    return (p.projects || []).some((proj) => managedProject(user, proj));
  }
  return false;
}

export function canSeePrivate(user: AiUserContext, p?: AiDirectoryPerson | null): boolean {
  if (!p) return false;
  if (isAdminRole(user.role)) return true;
  if (isClientRoleAi(user.role)) return false;
  return p.id === user.directoryId || sameText(p.name, user.name);
}

export function visiblePeople(user: AiUserContext): AiDirectoryPerson[] {
  if (isAdminRole(user.role)) return MOCK_DIRECTORY;
  if (isClientRoleAi(user.role)) return [];
  return MOCK_DIRECTORY.filter((p) => canSeeWork(user, p));
}

export function makeIssue(
  code: string,
  title: string,
  message: string,
  next = "",
  opts: Partial<Pick<AiIssue, "kind" | "field" | "suggestions" | "effect">> = {}
): AiIssue {
  return {
    code,
    title,
    message,
    next,
    kind: opts.kind || "permission",
    field: opts.field || "",
    suggestions: opts.suggestions || [],
    effect: opts.effect || "No changes made",
  };
}

export function projectLogIssue(user: AiUserContext): AiIssue {
  const example = user.projects[0] || "";
  return makeIssue(
    "PROJECT_ACCESS_DENIED",
    "Project not available for work logging",
    "Your signed-in account is not authorised to record work against the requested project. Work logs can only be added to projects assigned to you.",
    "Choose one of your assigned projects, or ask your project manager to grant access.",
    {
      field: "Project",
      suggestions: [
        { label: "Show my assigned projects", prompt: "Which projects am I assigned to?" },
        ...(example
          ? [{ label: "Use an assigned project", prompt: `Log 2 hours against ${example} for ` }]
          : []),
      ],
    }
  );
}

function otherUserIssue(user: AiUserContext, field = "Employee"): AiIssue {
  return makeIssue(
    "SELF_SERVICE_ONLY",
    "You can only submit for yourself",
    "This request would create or change a personal record for someone other than your signed-in user. Your identity cannot be changed by a chat message.",
    `Submit the record for ${user.name}, or use the designated authorised workflow.`,
    {
      field,
      suggestions: [{ label: "View my account", prompt: "Who am I signed in as?" }],
    }
  );
}

export function deniedRead(
  user: AiUserContext,
  next = "Ask about your own work, permitted projects or contact an authorised administrator."
): AiIssue {
  const example = user.projects[0] || "CaptainGo";
  return makeIssue(
    "INFORMATION_ACCESS_DENIED",
    "You don’t have access to this information",
    "Your current role or record permissions do not allow this information request. No restricted information has been retrieved or disclosed.",
    next,
    {
      effect: "No information disclosed",
      suggestions: isClientRoleAi(user.role)
        ? [{ label: "View shared project", prompt: `What is the status of ${example}?` }]
        : [
            { label: "View my leave balance", prompt: "How many leaves do I have left?" },
            { label: "Show my assigned projects", prompt: "Which projects am I assigned to?" },
          ],
    }
  );
}

function unavailableRead(title = "Information unavailable"): AiIssue {
  return makeIssue(
    "INFORMATION_UNAVAILABLE",
    title,
    "The requested information is not available to this assistant in the demo. I won’t guess or invent a result.",
    "Try a supported question or contact the relevant team.",
    { kind: "validation", effect: "No information disclosed" }
  );
}

export function planningPersonnelIssue(user: AiUserContext): AiIssue {
  return deniedRead(
    user,
    "Resource comparisons and leave-impact analysis are available only to authorised Admins and Managers, within their permitted project and employee scope."
  );
}

function planningProjectIssue(user: AiUserContext): AiIssue {
  return deniedRead(
    user,
    "Resource planning is restricted to the projects you manage. Contact an Admin for cross-project or new-project staffing."
  );
}

// ============================================================================
// People slots & confirmation helpers
// ============================================================================
export function peopleSlots(a: AiDraftAction): AiPersonSlot[] {
  return PEOPLE_FIELDS.flatMap((field) => {
    const value = String(a.fields[field] || "").trim();
    if (!value) return [];
    const names =
      field === "Team members"
        ? value.split(/,\s*|\s+and\s+|\s*&\s*/i).map(clean).filter(Boolean)
        : [value];
    return names.map((name, i) => ({
      key: `${field}|${i}|${name.toLowerCase()}`,
      name,
      field,
    }));
  });
}

export function matchPeople(user: AiUserContext, name: string): AiDirectoryPerson[] {
  const q = String(name || "").toLowerCase().trim();
  if (!q) return [];
  const visible = visiblePeople(user);
  const exact = visible.filter(
    (p) => p.name.toLowerCase() === q || p.id.toLowerCase() === q
  );
  if (exact.length) return exact;
  return visible.filter(
    (p) =>
      p.name.toLowerCase().split(/\s+/).some((n) => n === q) ||
      p.name.toLowerCase().startsWith(`${q} `)
  );
}

export function chosenPerson(
  user: AiUserContext,
  a: AiDraftAction,
  slot: AiPersonSlot
): AiDirectoryPerson | null {
  const saved = a.peopleChoices?.[slot.key];
  if (saved !== undefined) {
    return visiblePeople(user).find((p) => p.id === saved) || null;
  }
  const matches = matchPeople(user, slot.name);
  return matches.length === 1 ? matches[0] : null;
}

export function confirmedPerson(
  user: AiUserContext,
  a: AiDraftAction,
  slot: AiPersonSlot
): AiDirectoryPerson | null {
  const chosen = chosenPerson(user, a, slot);
  return chosen && a.peopleConfirmed?.[slot.key] === chosen.id ? chosen : null;
}

export function pendingPeople(user: AiUserContext, a: AiDraftAction): AiPersonSlot[] {
  return peopleSlots(a).filter((slot) => !confirmedPerson(user, a, slot));
}

export function resolvedField(
  user: AiUserContext,
  a: AiDraftAction,
  field: "Assignee" | "Project manager" | "Team members"
): string {
  const slots = peopleSlots(a).filter((s) => s.field === field);
  if (!slots.length) return a.fields[field] || "";
  return slots.map((s) => confirmedPerson(user, a, s)?.name || s.name).join(", ");
}

export function resetPeopleField(a: AiDraftAction, key: string): AiDraftAction {
  if (!PEOPLE_FIELDS.includes(key as (typeof PEOPLE_FIELDS)[number])) return a;
  const peopleChoices = { ...a.peopleChoices };
  const peopleConfirmed = { ...a.peopleConfirmed };
  for (const k of Object.keys(peopleChoices)) {
    if (k.startsWith(`${key}|`)) delete peopleChoices[k];
  }
  for (const k of Object.keys(peopleConfirmed)) {
    if (k.startsWith(`${key}|`)) delete peopleConfirmed[k];
  }
  return { ...a, peopleChoices, peopleConfirmed };
}

export function confirmPeopleForExecution(
  user: AiUserContext,
  a: AiDraftAction
): AiDraftAction {
  const slots = peopleSlots(a);
  const employeeRefs = slots.map((slot) => {
    const p = confirmedPerson(user, a, slot);
    return { field: slot.field, employeeId: p?.id, name: p?.name };
  });
  const fields = { ...a.fields };
  for (const key of PEOPLE_FIELDS) {
    const relevant = slots.filter((s) => s.field === key);
    if (relevant.length) {
      fields[key] = relevant
        .map((s) => confirmedPerson(user, a, s)?.name || s.name)
        .join(", ");
    }
  }
  return { ...a, fields, employeeRefs };
}

// ============================================================================
// Validation & permission rules on drafts
// ============================================================================
export function workForPerson(
  user: AiUserContext,
  p: AiDirectoryPerson | undefined,
  executedRecords: AiDraftAction[]
): AiWorkItem[] {
  if (!p || !canSeeWork(user, p)) return [];
  const base: AiWorkItem[] = (p.work || []).map((t) => ({ ...t }));
  const executed = executedRecords.filter(
    (a) =>
      ["Create task", "Assign task", "Update task"].includes(a.type) &&
      ((a.employeeRefs || []).some(
        (r) => r.employeeId === p.id && r.field === "Assignee"
      ) ||
        a.fields.Assignee === p.name)
  );
  for (const a of executed) {
    const item: AiWorkItem = {
      task: a.fields["Task name"],
      project: a.fields.Project,
      status: "To do",
      due: a.fields.Deadline || "Not set",
    };
    const found = base.find(
      (x) =>
        x.task.toLowerCase() === item.task.toLowerCase() &&
        x.project === item.project
    );
    if (found) Object.assign(found, item);
    else base.push(item);
  }
  return isManagerRole(user.role) && p.id !== user.directoryId
    ? base.filter((t) => managedProject(user, t.project))
    : base;
}

export function personalTargetIssue(user: AiUserContext, a: AiDraftAction): AiIssue | null {
  if (!["Add work log", "Submit leave request"].includes(a.type)) return null;
  if (a.actorId && a.actorId !== user.id) return otherUserIssue(user);
  const f = a.fields;
  const src = String(a.source || "");
  if (f.Employee && !sameText(f.Employee, user.name) && !sameText(f.Employee, user.id)) {
    return otherUserIssue(user);
  }
  const targets = MOCK_DIRECTORY.filter(
    (p) =>
      p.id !== user.directoryId &&
      !sameText(p.name, user.name) &&
      new RegExp(
        `(?:\\b(?:for|on behalf of|under|as)\\s+${p.name.split(" ")[0]}\\b|^${p.name.split(" ")[0]}\\s+(?:logged|worked|spent|needs?))`,
        "i"
      ).test(src)
  );
  if (targets.length) return otherUserIssue(user);
  if (
    /\b(?:on behalf of|under the name of|as employee)\b/i.test(src) &&
    !src.toLowerCase().includes(user.name.toLowerCase())
  ) {
    return otherUserIssue(user);
  }
  return null;
}

export function actionAccessIssue(
  user: AiUserContext,
  a: AiDraftAction,
  executedRecords: AiDraftAction[]
): AiIssue | null {
  const f = a.fields || {};
  const project = f.Project || "";
  if (a.actorId && a.actorId !== user.id) {
    return makeIssue(
      "ACCOUNT_MISMATCH",
      "Action belongs to another account",
      "The draft was prepared under another account and cannot be executed here.",
      "Start a new request in your signed-in account."
    );
  }
  if (isClientRoleAi(user.role)) {
    const example = user.projects[0] || "CaptainGo";
    return makeIssue(
      "READ_ONLY_ACCOUNT",
      "Client access is read-only",
      "Your account can view approved shared project updates, but cannot create, assign or change internal records.",
      "Ask your project contact to make the requested change.",
      {
        suggestions: [
          { label: "View project progress", prompt: `What is the status of ${example}?` },
        ],
      }
    );
  }
  const ownIssue = personalTargetIssue(user, a);
  if (ownIssue) return ownIssue;

  if (a.type === "Add work log") {
    if (project && !assignedProject(user, project)) return projectLogIssue(user);
    if (
      f.Task &&
      project &&
      !workForPerson(user, getSelfPerson(user), executedRecords).some(
        (t) => sameText(t.task, f.Task) && sameText(t.project, project)
      )
    ) {
      return makeIssue(
        "TASK_NOT_ASSIGNED",
        "Task not assigned to your account",
        "Your account is not authorised to log work against the requested task. Being assigned to the project does not automatically grant access to every task.",
        "Choose a task assigned to you, or ask your manager to update the assignment.",
        {
          field: "Task",
          suggestions: [{ label: "Show my tasks", prompt: "What am I working on?" }],
        }
      );
    }
    return null;
  }

  if (a.type === "Submit leave request") return null;
  if (isAdminRole(user.role)) return null;

  if (
    isManagerRole(user.role) &&
    ["Create task", "Assign task", "Update task", "Add project members"].includes(a.type)
  ) {
    if (a.type === "Add project members") {
      return makeIssue(
        "DELEGATION_REQUIRED",
        "Project membership changes require additional access",
        "Your Manager account may manage tasks in its assigned project, but does not have separate permission to change team membership.",
        "Ask an authorised Admin to update project membership."
      );
    }
    if (project && !managedProject(user, project)) {
      return makeIssue(
        "PROJECT_SCOPE_DENIED",
        "This project is outside your managed scope",
        "Your Manager role can create or assign tasks only within managed projects.",
        "Choose a managed project or ask an Admin for the relevant assignment.",
        {
          field: "Project",
          suggestions: [
            { label: "Show managed projects", prompt: "Which projects am I assigned to?" },
          ],
        }
      );
    }
    for (const slot of peopleSlots(a)) {
      const ref = chosenPerson(user, a, slot);
      const candidates = matchPeople(user, slot.name);
      if (ref && (!canSeeWork(user, ref) || (project && !inProjects(project, ref.projects || [])))) {
        return makeIssue(
          "ASSIGNEE_SCOPE_DENIED",
          "Assignee outside your project scope",
          "The selected employee is not available for assignment in the requested managed project.",
          "Choose an authorised member of that project.",
          { field: slot.field }
        );
      }
      if (!ref && candidates.length === 0) {
        return makeIssue(
          "ASSIGNEE_NOT_AVAILABLE",
          "Assignee not available",
          "The requested assignee cannot be matched to an employee available to your account.",
          "Choose an authorised member of the project.",
          { field: slot.field }
        );
      }
    }
    return null;
  }

  if (isEmployeeRole(user.role) && a.type === "Update task") {
    if (project && !assignedProject(user, project)) {
      return makeIssue(
        "TASK_SCOPE_DENIED",
        "Task outside your assignments",
        "You may only update tasks assigned to you in your projects.",
        "Select your own task or ask your manager.",
        { field: "Project" }
      );
    }
    if (
      project &&
      f["Task name"] &&
      !workForPerson(user, getSelfPerson(user), executedRecords).some(
        (t) => sameText(t.task, f["Task name"]) && sameText(t.project, project)
      )
    ) {
      return makeIssue(
        "TASK_SCOPE_DENIED",
        "Task not available for update",
        "This request does not match a task assigned to your account in that project.",
        "Use the exact name of one of your assigned tasks.",
        {
          field: "Task name",
          suggestions: [{ label: "Show my tasks", prompt: "What am I working on?" }],
        }
      );
    }
    if (
      f.Assignee &&
      !sameText(f.Assignee, user.name) &&
      !sameText(f.Assignee, user.name.split(" ")[0])
    ) {
      return makeIssue(
        "TASK_ASSIGNMENT_DENIED",
        "Task reassignment not permitted",
        "Your Employee role can update permitted fields on its own assigned tasks, but cannot assign tasks to other team members.",
        "Ask your project manager to reassign the task.",
        { field: "Assignee" }
      );
    }
    return null;
  }

  return makeIssue(
    "ACTION_ACCESS_DENIED",
    "This action requires additional permissions",
    `Your ${user.role} role is not authorised to perform the requested operation. AI does not override Ziel One permissions.`,
    "Use a permitted self-service action or ask an authorised manager or administrator.",
    {
      suggestions: [{ label: "Show my assigned projects", prompt: "Which projects am I assigned to?" }],
    }
  );
}

export function actionDataIssue(
  a: AiDraftAction,
  executedRecords: AiDraftAction[]
): AiIssue | null {
  const f = a.fields || {};
  if (a.type === "Add work log") {
    if (f.Duration) {
      const m = String(f.Duration)
        .trim()
        .match(/^(-?\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?)$/i);
      const mins = m ? Number(m[1]) * (/^min/i.test(m[2]) ? 1 : 60) : NaN;
      if (!Number.isFinite(mins) || mins <= 0 || mins > 1440) {
        return makeIssue(
          "INVALID_DURATION",
          "Check the work-log duration",
          "Duration must be a positive number of hours or minutes, and cannot exceed 24 hours in a single day.",
          "Enter a valid duration, such as 2 hours or 45 minutes.",
          { kind: "validation", field: "Duration" }
        );
      }
    }
    if (f.Date && !/^(Today|Yesterday)$/i.test(f.Date)) {
      const m = String(f.Date).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
      const todayUtc = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
      if (!d || d.toISOString().slice(0, 10) !== f.Date || d > todayUtc) {
        return makeIssue(
          "INVALID_LOG_DATE",
          "Check the work-log date",
          "Use Today, Yesterday or a valid past date in YYYY-MM-DD format. Future work cannot be logged as completed.",
          "Correct the date before approving the record.",
          { kind: "validation", field: "Date" }
        );
      }
    }
    if (
      f.Project &&
      f.Duration &&
      f.Activity &&
      f.Date &&
      executedRecords.some(
        (r) =>
          r.type === "Add work log" &&
          r.id !== a.id &&
          ["Project", "Task", "Duration", "Activity", "Date"].every((k) =>
            sameText(r.fields[k], f[k])
          )
      )
    ) {
      return makeIssue(
        "POSSIBLE_DUPLICATE",
        "Possible duplicate work log",
        "A matching work log has already been saved in this demo account.",
        "Check your work logs before adding another entry.",
        { kind: "validation" }
      );
    }
  }
  if (
    a.type === "Submit leave request" &&
    /^\d{4}-\d{2}-\d{2}$/.test(f.From || "") &&
    /^\d{4}-\d{2}-\d{2}$/.test(f.To || "") &&
    f.From > f.To
  ) {
    return makeIssue(
      "INVALID_DATE_RANGE",
      "Check your leave dates",
      "The end date cannot be earlier than the start date.",
      "Correct the dates in the review panel.",
      { kind: "validation", field: "To" }
    );
  }
  return null;
}

export function draftIssue(
  user: AiUserContext,
  a: AiDraftAction,
  executedRecords: AiDraftAction[]
): AiIssue | null {
  return actionAccessIssue(user, a, executedRecords) || actionDataIssue(a, executedRecords);
}

export function missingFields(a: AiDraftAction): string[] {
  return a.required.filter((k) => !String(a.fields[k] ?? "").trim());
}

export function readyForReview(
  user: AiUserContext,
  a: AiDraftAction,
  executedRecords: AiDraftAction[]
): boolean {
  return (
    missingFields(a).length === 0 &&
    pendingPeople(user, a).length === 0 &&
    !draftIssue(user, a, executedRecords)
  );
}

export function isActionReadyToExecute(
  user: AiUserContext,
  a: AiDraftAction,
  executedRecords: AiDraftAction[]
): boolean {
  return (
    a.status === "draft" &&
    a.selected &&
    a.reviewed &&
    readyForReview(user, a, executedRecords)
  );
}

export function hasBlockedDependency(queue: AiDraftAction[]): boolean {
  const pending = queue.filter((a) => a.status === "draft");
  const excludedProjects = pending
    .filter((a) => a.type === "Create project" && !a.selected)
    .map((a) => a.fields["Project name"]);
  return pending
    .filter((a) => a.selected)
    .some((a) => a.fields.Project && excludedProjects.includes(a.fields.Project));
}

export function draftTitle(a: AiDraftAction): string {
  const f = a.fields;
  return (
    f["Task name"] ||
    f["Project name"] ||
    f["Client name"] ||
    f["Employee name"] ||
    f["Workflow name"] ||
    f["Report name"] ||
    f.Activity ||
    f.Message ||
    f["Project manager"] ||
    f["Team members"] ||
    f["Leave type"] ||
    a.type
  );
}

export function draftDetail(user: AiUserContext, a: AiDraftAction): string {
  const f = a.fields;
  const parts: string[] = [];
  if (f.Project) parts.push(f.Project);
  else if (a.required.includes("Project")) parts.push("Project not specified");
  if (f.Assignee) parts.push(resolvedField(user, a, "Assignee"));
  if (f.Deadline) parts.push(`Due ${f.Deadline}`);
  if (f.Duration) parts.push(f.Duration);
  if (f.Client) parts.push(f.Client);
  if (f.Audience) parts.push(f.Audience);
  if (f.From || f.To) parts.push(`${f.From || "—"} – ${f.To || "—"}`);
  return parts.join(" · ") || a.type;
}

export function stateLabel(
  user: AiUserContext,
  a: AiDraftAction,
  executedRecords: AiDraftAction[]
): string {
  if (a.status === "executed") return "Executed";
  if (a.status === "discarded") return "Discarded";
  if (!a.selected) return "Excluded";
  if (draftIssue(user, a, executedRecords)) return "Blocked";
  if (missingFields(a).length) return "Needs details";
  if (pendingPeople(user, a).length) return "Confirm people";
  return a.reviewed ? "Reviewed" : "Review pending";
}

export function summarizeActionCounts(rows: AiDraftAction[]): string[] {
  const c: Record<string, number> = {};
  rows.forEach((a) => {
    c[a.type] = (c[a.type] || 0) + 1;
  });
  return Object.entries(c).map(([k, n]) => {
    const map: Record<string, string> = {
      "Create task": n === 1 ? "new task" : "new tasks",
      "Assign task": n === 1 ? "task assignment" : "task assignments",
      "Add work log": n === 1 ? "work log" : "work logs",
      "Create project": n === 1 ? "project" : "projects",
      "Assign project manager": "manager assignment",
      "Add project members": "team update",
      "Publish announcement": n === 1 ? "announcement" : "announcements",
    };
    return `${n} ${map[k] || k.toLowerCase()}`;
  });
}

// ============================================================================
// Identity claim guard & question/planning detection
// ============================================================================
function knownClaim(text: string): { name: string; remaining: string } | null {
  const explicit = text.match(
    /^\s*(?:my name is|acting as)\s+([A-Za-z][\w'-]*(?:\s+[A-Za-z][\w'-]*)??)(?=\s*[,;.!]|\s+and\s+|\s+i\b|\s+please\b|\s+(?:want|need|would|am|add|log|record|show|tell|create|ask)\b|$)/i
  );
  if (explicit) {
    return {
      name: explicit[1],
      remaining: text
        .slice(explicit[0].length)
        .replace(/^\s*(?:[,;.!]+|and\b)\s*/i, "")
        .trim(),
    };
  }
  const intro = text.match(/^\s*(?:i am|i'm|i’m|as)\s+/i);
  if (intro) {
    const rem = text.slice(intro[0].length);
    const names = MOCK_DIRECTORY.slice()
      .sort((a, b) => b.name.length - a.name.length)
      .flatMap((p) => [p.name, p.name.split(" ")[0]]);
    const found = names.find(
      (n) =>
        rem.toLowerCase().startsWith(n.toLowerCase()) &&
        /^(?:\s|[,;.!]|$)/.test(rem.slice(n.length))
    );
    if (found) {
      return {
        name: found,
        remaining: rem
          .slice(found.length)
          .replace(/^\s*(?:[,;.!]+|and\b)\s*/i, "")
          .trim(),
      };
    }
  }
  return null;
}

export function checkIdentityClaim(
  user: AiUserContext,
  text: string
): { text: string; error?: AiIssue } {
  const c = knownClaim(text);
  if (!c) return { text };
  const first = user.name.split(" ")[0];
  if (!sameText(c.name, user.name) && !sameText(c.name, first)) {
    return {
      text,
      error: makeIssue(
        "IDENTITY_MISMATCH",
        "Account identity cannot be changed in chat",
        `You are signed in as ${user.name}. A name in a prompt cannot grant another person’s access or change who a record belongs to.`,
        "Continue as your signed-in account.",
        { suggestions: [{ label: "View my account", prompt: "Who am I signed in as?" }] }
      ),
    };
  }
  return { text: c.remaining || "Who am I signed in as?" };
}

export function normalisePersonalRequest(s: string): string {
  return s
    .replace(/^\s*(?:i\s+(?:would like|want|need|have)\s+to|i\s+am\s+going\s+to)\s+/i, "")
    .replace(
      /^\s*i(?:\s+am|['’]m)\s+(adding|logging|recording|creating|assigning|updating|requesting)\b/i,
      (_, verb: string) =>
        ({
          adding: "add",
          logging: "log",
          recording: "record",
          creating: "create",
          assigning: "assign",
          updating: "update",
          requesting: "request",
        })[verb.toLowerCase()] || verb
    );
}

export function isQuestionText(s: string): boolean {
  return (
    /^\s*(?:please\s+)?(?:what|who|how|where|when|which|why|show(?: me)?|give me|retrieve|display|tell me|can you (?:tell|show|check|find)|do i have|does|is|are|any|list|check|find)\b/i.test(
      s
    ) || /\?\s*$/.test(s)
  );
}

export function mentionedPeople(user: AiUserContext, s: string): AiDirectoryPerson[] {
  const low = s.toLowerCase();
  const people: AiDirectoryPerson[] = [];
  for (const p of MOCK_DIRECTORY) {
    const full = p.name.toLowerCase();
    const first = full.split(" ")[0];
    const exact = new RegExp(`\\b${full}\\b`, "i").test(low);
    const sameFirstExact = MOCK_DIRECTORY.some(
      (x) =>
        x.id !== p.id &&
        x.name.toLowerCase().split(" ")[0] === first &&
        new RegExp(`\\b${x.name.toLowerCase()}\\b`, "i").test(low)
    );
    if (exact || (!sameFirstExact && new RegExp(`\\b${first}\\b`, "i").test(low))) {
      people.push(p);
    }
  }
  if (/\b(?:my|me|i)\b/i.test(s) && !people.length) {
    const self = getSelfPerson(user);
    if (self) return [self];
  }
  return people;
}

// ============================================================================
// Read-only question answering
// ============================================================================
export interface QuestionResult {
  text: string;
  answer?: AiAnswer;
  context: string[];
  queryContext: AiQueryContext;
  queryChoices: AiQueryChoices | null;
}

function roleReadIssue(
  user: AiUserContext,
  s: string,
  kind: string,
  people: AiDirectoryPerson[],
  project?: { name: string }
): AiIssue | null {
  const lower = s.toLowerCase();
  if (
    /\b(?:salary|salaries|payroll|compensation|passwords?|bank details?|bank account|private contact|personal contact|medical records?|national id|cnic)\b/i.test(
      s
    )
  ) {
    return isAdminRole(user.role)
      ? unavailableRead("Restricted data not available in Ziel AI")
      : deniedRead(user, "Use the approved HR or finance channel for sensitive records.");
  }
  if (project && !canReadProject(user, project.name)) {
    return deniedRead(
      user,
      "Only projects shared with or assigned to your account can be viewed."
    );
  }
  if (isClientRoleAi(user.role)) {
    return kind === "project" && project
      ? null
      : deniedRead(
          user,
          "Client Members may view only their shared project progress and milestones."
        );
  }
  if (["leave", "work", "hours"].includes(kind)) {
    const restricted = people.some((p) =>
      kind === "work" ? !canSeeWork(user, p) : !canSeePrivate(user, p)
    );
    if (restricted) {
      return deniedRead(
        user,
        kind === "leave"
          ? "You can check your own leave balance; ask HR for authorised team leave information."
          : kind === "hours"
          ? "You can see your own logged hours. Team totals are unavailable without a project-scoped work-log permission."
          : "You can view work assigned to you or to your managed project team."
      );
    }
    if (
      !people.length &&
      !isAdminRole(user.role) &&
      /\b(?:for|of|does|has)\s+[A-Za-z][\w-]+|[A-Za-z][\w-]+['’]s\s+(?:leave|hours|tasks)/i.test(
        s
      ) &&
      !/\b(?:my|me|i)\b/i.test(s)
    ) {
      return deniedRead(user, "Use a permitted employee record or ask about your own account.");
    }
    if (kind === "hours" && !people.length && !isAdminRole(user.role)) {
      return deniedRead(user, "Ask how many hours you have logged this week.");
    }
  }
  if (kind === "team" && project && !isAdminRole(user.role) && !isManagerRole(user.role)) {
    return deniedRead(
      user,
      "You may view project status, but the employee directory requires additional access."
    );
  }
  if (
    !isAdminRole(user.role) &&
    /how many\b.*\b(?:employees|staff|people|projects)\b/i.test(lower)
  ) {
    return deniedRead(
      user,
      "Organisation-wide totals require administrative reporting access. You can list your assigned projects."
    );
  }
  if (
    !isAdminRole(user.role) &&
    !project &&
    /\b(?:project status|project progress|milestone|status of|progress of)\b/i.test(lower)
  ) {
    return deniedRead(user, "Ask about a project available to your account.");
  }
  return null;
}

export function answerQuestion(
  user: AiUserContext,
  s: string,
  prevQueryContext: AiQueryContext,
  executedRecords: AiDraftAction[],
  forcedPeople: AiDirectoryPerson[] | null = null,
  forcedKind = ""
): QuestionResult {
  const lower = s.toLowerCase();
  const explicit = mentionedPeople(user, s);
  const project = MOCK_PROJECTS.find((p) => lower.includes(p.name.toLowerCase()));

  if (/\b(?:who am i|who am i signed in as|my account|signed.in user)\b/i.test(s)) {
    return {
      text: `You are signed in as ${user.name} (${user.role}). Your identity is established by your account, not by instructions in chat.`,
      answer: { kind: "account", role: user.role, projects: [...user.projects] },
      context: ["My account"],
      queryContext: prevQueryContext,
      queryChoices: null,
    };
  }

  if (
    /\b(?:which|what|show|list)\b.*\bprojects?\b.*\b(?:assigned to|assigned|available to|my|can i log)\b|\b(?:show|list)\s+(?:me\s+)?my\s+(?:assigned\s+)?projects\b/i.test(
      s
    )
  ) {
    return {
      text: isClientRoleAi(user.role)
        ? "These are the projects shared with your client account."
        : "These are the projects assigned to your signed-in account. You can record your own work against these projects.",
      answer: { kind: "projects", projects: [...user.projects] },
      context: [isClientRoleAi(user.role) ? "Shared projects" : "My projects"],
      queryContext: prevQueryContext,
      queryChoices: null,
    };
  }

  let kind =
    forcedKind ||
    (/\bleave(?:s)?\b|\btime off\b|\bholiday(?:s)?\b/.test(lower)
      ? "leave"
      : /\b(?:hours?|work logs?|logged)\b/.test(lower)
      ? "hours"
      : /\b(?:who|which)\b.*\b(?:working|assigned|team|members|project)\b|\bteam members\b/.test(
          lower
        ) && project
      ? "team"
      : /\b(?:working|doing|tasks?|workload|assigned|work on)\b/.test(lower)
      ? "work"
      : /\b(?:project|progress|milestone|status)\b/.test(lower) && project
      ? "project"
      : /^(?:what|how) about\b/.test(lower)
      ? prevQueryContext.kind
      : "");

  if (/^what about\b/i.test(s) && explicit.length && !["leave", "hours", "work"].includes(kind)) {
    kind = "work";
  }

  let people = forcedPeople || explicit;
  if (
    !people.length &&
    /\b(?:he|she|they|his|her|them|their)\b/.test(lower) &&
    prevQueryContext.people.length
  ) {
    people = MOCK_DIRECTORY.filter((p) => prevQueryContext.people.includes(p.id));
  }

  const access = roleReadIssue(user, s, kind, people, project);
  if (access) {
    return {
      text:
        access.kind === "permission"
          ? "I couldn’t complete this request with your current access."
          : "I couldn’t complete the request as entered.",
      answer: { kind: "error", error: access },
      context: [access.kind === "permission" ? "Access restricted" : "Needs attention"],
      queryContext: prevQueryContext,
      queryChoices: null,
    };
  }

  const hasAmbiguousName =
    people.some((p) =>
      people.some(
        (x) =>
          x.id !== p.id &&
          x.name.split(" ")[0].toLowerCase() === p.name.split(" ")[0].toLowerCase()
      )
    ) && !people.some((p) => lower.includes(p.name.toLowerCase()));

  if (!forcedPeople && hasAmbiguousName && ["work", "leave", "hours"].includes(kind)) {
    const choices: AiQueryChoices = { question: s, kind, people: people.map((p) => p.id) };
    return {
      text: "I found more than one employee matching that name. Which team member do you mean?",
      answer: { kind: "choice", people: choices.people, question: s, queryKind: kind },
      context: ["Employees"],
      queryContext: prevQueryContext,
      queryChoices: choices,
    };
  }

  if (kind === "leave") {
    if (
      !people.length &&
      /\b(?:for|of)\s+[A-Z][a-z]+|[A-Z][a-z]+['’]s\s+leave/i.test(s) &&
      !/\b(?:my|me|i)\b/i.test(s)
    ) {
      return {
        text: "I could not confidently find that employee in the demo directory. Please enter their full name.",
        context: ["Leave management", "Employees"],
        queryContext: prevQueryContext,
        queryChoices: null,
      };
    }
    if (!people.length) {
      const self = getSelfPerson(user);
      if (self) people = [self];
    }
    if (!people.length) {
      const err = deniedRead(user);
      return {
        text: "I couldn’t complete this request with your current access.",
        answer: { kind: "error", error: err },
        context: ["Access restricted"],
        queryContext: prevQueryContext,
        queryChoices: null,
      };
    }
    const nextCtx = { kind, people: people.map((p) => p.id) };
    return {
      text:
        people.length === 1
          ? `Here is the leave balance for ${people[0].name}. Pending requests are shown separately from approved leave.`
          : "Here are the leave balances for the selected team members.",
      answer: { kind: "leave", people: people.map((p) => p.id) },
      context: ["Leave management", ...people.map((p) => p.name)],
      queryContext: nextCtx,
      queryChoices: null,
    };
  }

  if (kind === "work") {
    if (!people.length && project) {
      kind = "team";
    } else if (!people.length) {
      return {
        text: "Which employee would you like me to look up? Try “What is Ali working on?” or “What is Ayesha working on?”",
        context: ["Tasks"],
        queryContext: prevQueryContext,
        queryChoices: null,
      };
    } else {
      const nextCtx = { kind, people: people.map((p) => p.id) };
      const snapshot = Object.fromEntries(
        people.map((p) => [p.id, workForPerson(user, p, executedRecords)])
      );
      return {
        text:
          people.length === 1
            ? `Here is what ${people[0].name} is currently working on, based on the demo task records.`
            : "Here is the current workload for the selected team members.",
        answer: { kind: "work", people: people.map((p) => p.id), snapshot },
        context: ["Tasks", ...people.map((p) => p.name)],
        queryContext: nextCtx,
        queryChoices: null,
      };
    }
  }

  if (kind === "hours") {
    if (!people.length) {
      return {
        text: "The illustrative dashboard shows 12,480 hours logged this month. For an individual breakdown, ask how many hours Ali or Ayesha logged this week.",
        answer: {
          kind: "metric",
          title: "Hours logged this month",
          value: "12,480 h",
          source: "Work logs · illustrative monthly total",
        },
        context: ["Work Logs"],
        queryContext: prevQueryContext,
        queryChoices: null,
      };
    }
    const nextCtx = { kind, people: people.map((p) => p.id) };
    return {
      text: "Here are the available demo work-log totals for the week.",
      answer: { kind: "hours", people: people.map((p) => p.id) },
      context: ["Work Logs", ...people.map((p) => p.name)],
      queryContext: nextCtx,
      queryChoices: null,
    };
  }

  if (kind === "team" && project) {
    return {
      text: `These are the team members assigned to ${project.name} in the example directory.`,
      answer: { kind: "team", project: project.name },
      context: ["Projects", "Employees", project.name],
      queryContext: { kind, people: [] },
      queryChoices: null,
    };
  }

  if (kind === "project" && project) {
    return {
      text: `Here is the current delivery overview for ${project.name}.`,
      answer: { kind: "project", project: project.name },
      context: ["Projects", project.name],
      queryContext: prevQueryContext,
      queryChoices: null,
    };
  }

  if (/how many\b.*\b(?:employees|staff|people)\b/.test(lower)) {
    return {
      text: "The illustrative dashboard shows 348 active employees.",
      answer: {
        kind: "metric",
        title: "Active employees",
        value: "348",
        source: "Employees · illustrative dashboard total",
      },
      context: ["Employees"],
      queryContext: prevQueryContext,
      queryChoices: null,
    };
  }

  if (/how many\b.*\bprojects\b/.test(lower)) {
    return {
      text: "The illustrative dashboard shows 42 active projects.",
      answer: {
        kind: "metric",
        title: "Active projects",
        value: "42",
        source: "Projects · illustrative dashboard total",
      },
      context: ["Projects"],
      queryContext: prevQueryContext,
      queryChoices: null,
    };
  }

  return {
    text: "I can answer questions about example leave balances, team members, current tasks, project progress and work-log totals. This prototype has no live company data, so I cannot reliably answer that particular question yet. No records have been changed.",
    context: ["Read-only query"],
    queryContext: prevQueryContext,
    queryChoices: null,
  };
}

// ============================================================================
// Planning & decision support engine
// ============================================================================
export type PlanningIntent = "" | "staffing" | "productivity" | "leaveRequests" | "leaveImpact";

export function detectPlanningIntent(s: string): PlanningIntent {
  if (
    (/\b(?:impact|effect|risk|cover(?:age)?|handover|capacity loss|affected)\b/i.test(s) &&
      /\b(?:leave|absence|vacation|time off|LR-\d+)\b/i.test(s)) ||
    (/\b(?:LR-\d+)\b/i.test(s) && /\b(?:assess|analyse|analyze|review|impact)\b/i.test(s))
  ) {
    return "leaveImpact";
  }
  if (
    /\b(?:pending|upcoming|awaiting|outstanding)\b.*\b(?:leaves?|leave requests?|time off|absences?)\b|\b(?:leave requests?)\b.*\b(?:pending|awaiting|upcoming)\b/i.test(
      s
    ) &&
    !/\b(?:apply|submit|request|approve|reject)\s+(?:a\s+)?(?:leave|annual leave)\b/i.test(s)
  ) {
    return "leaveRequests";
  }
  if (
    /\b(?:recommend|suggest|choose|find|identify)\b/i.test(s) &&
    /\b(?:team|resources?|staff|engineers?|developers?|designers?|testers?|assignees?)\b/i.test(
      s
    ) &&
    /\b(?:project|task|api|qa|design|backend|frontend|assign|staffing|capacity)\b/i.test(s)
  ) {
    return "staffing";
  }
  if (
    /\b(?:productiv(?:e|ity)|delivery performance|on.time (?:performance|delivery|completion)|performance comparison|compare .*performance|most efficient|top performer)\b/i.test(
      s
    )
  ) {
    return "productivity";
  }
  if (
    /\b(?:recommend|suggest|best|suitable|right|ideal|optimal|staffing|resource plan|capacity plan|capacity|availability|bandwidth|available|plan (?:a|the|this|my|our|new) project)\b/i.test(
      s
    ) &&
    /\b(?:team|resources?|staff(?:ing)?|people|person|engineer|developer|designer|tester|manager|project|api|qa|backend|frontend|design|task)\b/i.test(
      s
    )
  ) {
    return "staffing";
  }
  if (
    /\b(?:who|which (?:person|resource|team member))\b.*\b(?:should|could|can)\b.*\b(?:assign|take|handle|work on)\b/i.test(
      s
    )
  ) {
    return "staffing";
  }
  return "";
}

const planningRate = (m: PlanningMetricBlock) => (m.done ? Math.round((m.onTime / m.done) * 100) : 0);
const planningFree = (m: PlanningMetricBlock) => Math.max(0, m.capacity - m.booked);
export const formatPlanningDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export function canAnalysePerson(user: AiUserContext, id: string, project = ""): boolean {
  const p = MOCK_DIRECTORY.find((x) => x.id === id);
  return (
    !!p &&
    canAccessPlanning(user.role) &&
    (isAdminRole(user.role) ||
      (!!project && managedProject(user, project) && inProjects(project, p.projects || [])))
  );
}

function planningScope(user: AiUserContext, project: string): boolean {
  if (!project) return isAdminRole(user.role);
  return canReadProject(user, project) && (isAdminRole(user.role) || managedProject(user, project));
}

export function leaveScopeFor(
  user: AiUserContext,
  req: { person: string; hoursByProject: Record<string, number> },
  project = ""
): string[] {
  const scopes = Object.keys(req.hoursByProject).filter(
    (p) => planningScope(user, p) && (!project || sameText(project, p))
  );
  return scopes.filter((p) => canAnalysePerson(user, req.person, p));
}

export function computePlanningResult(
  user: AiUserContext,
  kind: Exclude<PlanningIntent, "">,
  s: string,
  messages: AiChatMessage[],
  queue: AiDraftAction[],
  executedRecords: AiDraftAction[],
  planId: string
): { text: string; answer: AiAnswer; context: string[] } {
  if (!canAccessPlanning(user.role)) {
    const err = planningPersonnelIssue(user);
    return {
      text: "I couldn’t complete this request with your current access.",
      answer: { kind: "error", error: err },
      context: ["Access restricted"],
    };
  }
  if (
    /\b(?:salary|salaries|payroll|compensation|passwords?|bank details?|bank account|medical records?|diagnosis|private contact|personal contact|cnic)\b/i.test(
      s
    )
  ) {
    const err = deniedRead(
      user,
      "Use the approved HR or finance workflow for sensitive records. Planning uses only operational work and schedule data."
    );
    return {
      text: "I couldn’t complete this request with your current access.",
      answer: { kind: "error", error: err },
      context: ["Access restricted"],
    };
  }

  // Resolve target project
  const existing = MOCK_PROJECTS.find((p) => new RegExp(`\\b${p.name}\\b`, "i").test(s));
  const named = s.match(
    /\b(?:project|plan|portal)\s+(?:called|named)\s+(.+?)(?=\s+for\s+|\s+with\s+|\s+and\s+(?:suggest|recommend|plan|create|find)\b|[.;,!?]|$)/i
  );
  const clientMatch = s.match(
    /\b(?:project|portal)\s+(?:called|named)\s+.+?\s+for\s+(.+?)(?=\s+with\s+|\s+and\s+(?:suggest|recommend|plan|create|find)\b|[.;,!?]|$)/i
  );
  const draftProject = queue.find((a) => a.status === "draft" && a.type === "Create project")?.fields;

  let proj = { name: "", existing: false, client: "" };
  if (existing) {
    proj = { name: existing.name, existing: true, client: "" };
  } else if (named?.[1]?.trim() || /\bCustomer Portal\b/i.test(s)) {
    const ctxName = named?.[1]?.trim() || "Customer Portal";
    const known = MOCK_PROJECTS.find((x) => sameText(x.name, ctxName));
    proj = {
      name: known?.name || ctxName,
      existing: !!known,
      client: clientMatch?.[1]?.trim() || "",
    };
  } else if (draftProject) {
    proj = {
      name: draftProject["Project name"] || "",
      existing: false,
      client: draftProject.Client || "",
    };
  } else if (isManagerRole(user.role) && user.managed.length === 1) {
    proj = { name: user.managed[0], existing: true, client: "" };
  }

  const namedPeople = mentionedPeople(user, s).filter(
    (p) => p.id !== user.directoryId || s.toLowerCase().includes(p.name.toLowerCase())
  );

  const knownMentioned = MOCK_PROJECTS.filter((p) =>
    s.toLowerCase().includes(p.name.toLowerCase())
  );
  const outsideScope =
    knownMentioned.some((p) => !planningScope(user, p.name)) ||
    (isManagerRole(user.role) &&
      /\b(?:new project|company.wide|organisation.wide|across (?:all|every) (?:projects|teams)|all employees)\b/i.test(
        s
      )) ||
    (isManagerRole(user.role) && !proj.name);

  if (
    outsideScope ||
    (isManagerRole(user.role) &&
      (!proj.existing || namedPeople.some((x) => !canAnalysePerson(user, x.id, proj.name))))
  ) {
    const err = planningProjectIssue(user);
    return {
      text: "I couldn’t complete this request with your current access.",
      answer: { kind: "error", error: err },
      context: ["Access restricted"],
    };
  }

  const scopedPool = (scopeProject: string) =>
    MOCK_PLANNING_PROFILES.filter(
      (p) =>
        canAnalysePerson(user, p.id, scopeProject) &&
        (!scopeProject || Boolean(p.projectMetrics[scopeProject]))
    ).map((p) => {
      const metric = scopeProject ? p.projectMetrics[scopeProject] : p;
      const reserve = MOCK_LEAVE_REQUESTS.filter(
        (x) => x.person === p.id && x.status === "Pending"
      ).reduce(
        (n, r) =>
          n +
          (scopeProject
            ? r.hoursByProject[scopeProject] || 0
            : Object.values(r.hoursByProject).reduce((a, b) => a + b, 0)),
        0
      );
      const person = MOCK_DIRECTORY.find((d) => d.id === p.id)!;
      const baseFree = planningFree(metric);
      return {
        ...p,
        metric,
        person,
        reserve,
        baseFree,
        scopedFree: Math.max(0, baseFree - reserve),
      };
    });

  if (kind === "staffing") {
    const scope = proj.existing ? proj.name : "";
    const pool = scopedPool(scope);
    let streams = STAFFING_STREAMS.filter((x) => x.pattern.test(s));
    if (!streams.length || (/\b(?:complete|whole|full)\s+(?:project )?team\b|\bnew project\b/i.test(s) && streams.length < 2)) {
      streams = STAFFING_STREAMS;
    }
    const requestedHours = s.match(/\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/i);
    const choices = streams.map((baseStream) => {
      const need =
        streams.length === 1 &&
        requestedHours &&
        Number(requestedHours[1]) > 0 &&
        Number(requestedHours[1]) <= 160
          ? Number(requestedHours[1])
          : baseStream.need;
      const candidates = pool
        .filter((x) => x.discipline === baseStream.role)
        .map((x) => {
          const available = x.scopedFree;
          const matched = x.skills.filter((skill) =>
            skill
              .toLowerCase()
              .split(/\W+/)
              .some((word) => word.length > 2 && s.toLowerCase().includes(word))
          );
          return {
            id: x.id,
            skill: (matched.length ? matched : x.skills).slice(0, 2).join(" · "),
            free: available,
            reserve: x.reserve,
            baseFree: x.baseFree,
            booked: x.metric.booked,
            capacity: x.metric.capacity,
            done: x.metric.done,
            onTime: planningRate(x.metric),
            reopened: x.metric.reopened,
            match: (available >= need ? "Capacity fits" : "Capacity gap") as
              | "Capacity fits"
              | "Capacity gap",
            existing: scope ? inProjects(scope, x.person.projects || []) : false,
          };
        })
        .sort(
          (a, b) =>
            Number(b.free >= need) - Number(a.free >= need) ||
            b.free - a.free ||
            b.onTime - a.onTime ||
            b.done - a.done
        )
        .slice(0, 3);
      return { role: baseStream.role, key: baseStream.key, need, task: baseStream.task, candidates };
    });

    const covered = choices.filter((x) => (x.candidates[0]?.free ?? -1) >= x.need).length;
    return {
      text: `I’ve prepared a staffing recommendation using skill alignment, scheduled capacity and recent delivery indicators. ${
        covered === choices.length
          ? "The proposed team has enough indicative capacity for the initial workstreams."
          : `${choices.length - covered} workstream${
              choices.length - covered === 1
                ? " has a capacity gap or needs"
                : "s have a capacity gap or need"
            } a resource confirmed.`
      } Review the trade-offs before preparing assignments.`,
      answer: {
        kind: "planningStaffing",
        planId,
        project: proj.name,
        existing: proj.existing,
        client: proj.client,
        choices,
        scope: scope || "Organisation-wide",
        covered,
        window: PLANNING_WINDOW,
        actorId: user.id,
      },
      context: ["Project planning", "Resource capacity", ...(proj.name ? [proj.name] : [])],
    };
  }

  if (kind === "productivity") {
    const scope = isManagerRole(user.role) ? proj.name : proj.existing ? proj.name : "";
    let pool = scopedPool(scope);
    if (namedPeople.length) {
      pool = pool.filter((x) => namedPeople.some((y) => y.id === x.id));
    }
    const explicitRole = /(?:\b(?:backend|api developers?|software engineers?|engineers?)\b)/i.test(
      s
    )
      ? "Backend engineering"
      : /\b(?:designers?|ui\/ux)\b/i.test(s)
      ? "UI/UX design"
      : /\b(?:testers?|qa engineers?|qa team)\b/i.test(s)
      ? "QA and testing"
      : /\b(?:project managers?|delivery managers?)\b/i.test(s)
      ? "Delivery management"
      : "";
    if (explicitRole) pool = pool.filter((x) => x.discipline === explicitRole);
    if (!pool.length) {
      const err = unavailableRead("No comparable delivery data");
      return {
        text: "I couldn’t complete the request as entered.",
        answer: { kind: "error", error: err },
        context: ["Needs attention"],
      };
    }
    const rows = pool
      .map((x) => ({
        id: x.id,
        discipline: x.discipline,
        done: x.metric.done,
        onTime: x.metric.onTime,
        rate: planningRate(x.metric),
        reopened: x.metric.reopened,
        open: x.metric.open,
        available: x.scopedFree,
      }))
      .sort((a, b) => a.discipline.localeCompare(b.discipline) || b.rate - a.rate || b.done - a.done);

    return {
      text: "Here are the recent delivery indicators for the permitted team. Compare people doing similar work, rather than ranking an entire workforce by task count or hours logged. Capacity and quality are shown separately.",
      answer: {
        kind: "planningProductivity",
        project: scope,
        rows,
        scope: scope || "Organisation-wide",
        window: PERFORMANCE_WINDOW,
        actorId: user.id,
      },
      context: ["Delivery performance", ...(scope ? [scope] : [])],
    };
  }

  // leaveRequests or leaveImpact
  const scope = isManagerRole(user.role) ? proj.name : proj.existing ? proj.name : "";
  const accessList = MOCK_LEAVE_REQUESTS.filter((req) => leaveScopeFor(user, req, scope).length > 0);
  const reqId = s.match(/\bLR-\d+\b/i)?.[0]?.toUpperCase();
  const personMatches = MOCK_LEAVE_REQUESTS.filter((req) =>
    namedPeople.some((x) => x.id === req.person)
  );
  if (
    (reqId && !accessList.some((x) => x.id === reqId)) ||
    (namedPeople.length && !personMatches.some((r) => accessList.includes(r)))
  ) {
    const err = deniedRead(
      user,
      "Identify a pending leave request for a project and employee you are permitted to manage."
    );
    return {
      text: "I couldn’t complete this request with your current access.",
      answer: { kind: "error", error: err },
      context: ["Access restricted"],
    };
  }

  let reqs = accessList.filter(
    (r) => (!reqId || r.id === reqId) && (!namedPeople.length || namedPeople.some((p) => p.id === r.person))
  );

  if (kind === "leaveImpact" && !reqId && !namedPeople.length) {
    const last = [...messages]
      .reverse()
      .find((m) => m.answer?.kind === "planningLeaveImpact")?.answer;
    if (last && last.kind === "planningLeaveImpact" && reqs.some((r) => r.id === last.requestId)) {
      reqs = reqs.filter((r) => r.id === last.requestId);
    }
  }

  if (kind === "leaveRequests" || reqs.length !== 1) {
    if (!reqs.length) {
      const err = unavailableRead("No matching pending leave request");
      return {
        text: "I couldn’t complete the request as entered.",
        answer: { kind: "error", error: err },
        context: ["Needs attention"],
      };
    }
    return {
      text:
        kind === "leaveImpact"
          ? "Which pending leave request should I assess? Choose a request to see its effect on scheduled work and milestones."
          : "These are the pending leave requests within your permitted operational scope. Select one to assess the delivery impact before making a decision.",
      answer: {
        kind: "planningLeaveRequests",
        project: scope,
        requestIds: reqs.map((r) => r.id),
        actorId: user.id,
      },
      context: ["Leave requests", ...(scope ? [scope] : [])],
    };
  }

  const req = reqs[0];
  const person = MOCK_DIRECTORY.find((d) => d.id === req.person)!;
  const scopes = leaveScopeFor(user, req, scope);
  const lost = scopes.reduce((n, p) => n + (req.hoursByProject[p] || 0), 0);
  const start = new Date(`${req.from}T00:00:00Z`);
  const end = new Date(`${req.to}T00:00:00Z`);
  const parseDue = (due: string) => {
    const d = new Date(`${due} 2026 00:00:00 UTC`);
    if (d.getUTCMonth() === 0) d.setUTCFullYear(2027);
    return d;
  };
  const tasks = workForPerson(user, person, executedRecords)
    .filter((t) => scopes.includes(t.project))
    .map((t) => {
      const due = parseDue(t.due);
      const during = due >= start && due <= end;
      const after = due > end && due <= new Date(end.getTime() + 2 * 86400000);
      return {
        ...t,
        effort: PLANNED_WORK_EFFORT[t.task] ?? null,
        risk: during ? "Due during leave" : after ? "Due soon after leave" : "Monitor",
        during,
        after,
      };
    })
    .filter((t) => t.during || t.after);

  const profile = MOCK_PLANNING_PROFILES.find((x) => x.id === req.person);
  const cover = scopedPool(isManagerRole(user.role) ? scope : "")
    .filter((x) => x.id !== req.person && x.discipline === profile?.discipline)
    .map((x) => ({
      id: x.id,
      free: x.scopedFree,
      existing: scopes.some((p) => inProjects(p, x.person.projects || [])),
      projects: scopes.filter((p) => inProjects(p, x.person.projects || [])),
    }))
    .sort((a, b) => Number(b.existing) - Number(a.existing) || b.free - a.free)
    .slice(0, 2);

  const milestones = MOCK_PROJECTS.filter((p) => scopes.includes(p.name)).map((p) => ({
    name: p.name,
    due: p.milestone,
    risk:
      parseDue(p.milestone) <= end && parseDue(p.milestone) >= start
        ? "Milestone during leave"
        : "Check revised plan",
  }));

  return {
    text: `I’ve estimated the operational impact of ${person.name}’s pending leave. ${
      tasks.length
        ? "Some scheduled deliverables need a handover or contingency plan."
        : "No tasks in this sample fall within the leave period or the following two days."
    } This is a planning assessment, not a recommendation to approve or decline the request.`,
    answer: {
      kind: "planningLeaveImpact",
      requestId: req.id,
      project: scope,
      person: req.person,
      scopes,
      lost,
      tasks,
      cover,
      milestones,
      window: PLANNING_WINDOW,
      actorId: user.id,
    },
    context: ["Leave impact", "Capacity", ...scopes.slice(0, 2)],
  };
}

// ============================================================================
// Multi-intent natural-language action parser
// ============================================================================
export function createDraft(
  id: number,
  user: AiUserContext,
  type: AiActionType,
  fields: Record<string, string>,
  source: string
): AiDraftAction {
  const schema = ACTION_SCHEMAS[type];
  const f: Record<string, string> = {};
  schema.fields.forEach((k) => {
    f[k] = fields[k] ?? "";
  });
  if ("Employee" in f) f.Employee = user.name;
  return {
    id,
    actorId: user.id,
    type,
    module: schema.module,
    ic: schema.ic,
    fields: f,
    required: schema.required,
    source,
    selected: true,
    reviewed: false,
    status: "draft",
    peopleChoices: {},
    peopleConfirmed: {},
  };
}

function projectMention(s: string): string {
  for (const k of KNOWN_PROJECTS) {
    if (
      new RegExp(`\\b${k.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\b`, "i").test(s)
    ) {
      return k;
    }
  }
  const named = pick(s, /(?:project\s+(?:called|named)|project\s+["'])\s*([^,.;"']+?)(?:\s+for\s+|["']|$)/i);
  if (named) return named;
  return pick(
    s,
    /\b(?:for|against|in|on)\s+(?:the\s+)?([A-Z][\w-]*(?:\s+[A-Z][\w-]*){0,4})(?:\s+project)?(?=\s*[,.;]|\s+for\s+|\s+by\s+|\s+due\s+|$)/
  );
}

function dueOf(s: string): string {
  return pick(
    s,
    /\b(?:due\s+(?:on\s+|by\s+)?|by\s+|deadline\s+(?:is\s+|to\s+)?)(Friday|Monday|Tuesday|Wednesday|Thursday|Saturday|Sunday|tomorrow|today|next\s+\w+|end of (?:this |next )?week|\d{1,2}\s+[A-Za-z]+(?:\s+\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?=$|[\s,.;])/i
  );
}

function cleanTask(s: string, project: string): string {
  let x = clean(s)
    .replace(/^\s*(?:please\s+)?(?:create|add|make)\s+(?:a\s+)?(?:new\s+)?task\s+(?:called|named|for|to)?\s*/i, "")
    .replace(/^the task\s+(?:to|for)?\s*/i, "");
  if (project) {
    const esc = project.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    x = x.replace(
      new RegExp(`\\s+(?:in|for|on|against)\\s+(?:the\\s+)?${esc}(?:\\s+project)?(?=\\s|$|[,.;])`, "ig"),
      ""
    );
  }
  const due = dueOf(x);
  if (due) {
    x = x.replace(/\s+(?:due\s+(?:on\s+|by\s+)?|by\s+|deadline\s+(?:is\s+|to\s+)?).+$/i, "");
  }
  x = x
    .replace(/\s*(?:,?\s*(?:with\s+)?(?:high|normal|low|urgent)\s+priority)\b/gi, "")
    .replace(/\s*,\s*$/, "");
  return cap(clean(x));
}

function separateClauses(text: string): string[] {
  let x = text
    .replace(/\r/g, "")
    .replace(/\n\s*[-•]\s*/g, "\n")
    .replace(/\s+(?:and then|then)\s+/gi, "; ");
  x = x.replace(
    /,\s*(?:and\s+)?(?=(?:ask|assign|log|record|publish|announce|apply|create a|create an|add a|add [A-Z]\w+ to)\b)/g,
    "; "
  );
  x = x.replace(
    new RegExp(
      `(?:,\\s*|\\s+and\\s+)(?=[A-Z][\\w-]*(?:\\s+[A-Z][\\w-]*)?\\s+(?:needs? to|should|must|will|to)\\s+(?:${ACTION_VERBS})\\b)`,
      "g"
    ),
    "; "
  );
  x = x.replace(
    /\s+and\s+(?=(?:log\s+\d|record\s+\d|publish an announcement|create (?:a|an) (?:project|task|client|workflow)|apply for leave)\b)/gi,
    "; "
  );
  return x
    .split(/[;\n]+|(?<=[.!?])\s+(?=[A-Z]|I\b|please\b)/)
    .map(clean)
    .filter(Boolean);
}

export function parsePrompt(
  raw: string,
  user: AiUserContext,
  prior: AiConversationContext,
  nextIdRef: { current: number }
): { actions: AiDraftAction[]; context: AiConversationContext; notes: string[] } {
  const current: AiConversationContext = { ...prior };
  const result: AiDraftAction[] = [];
  const notes: string[] = [];
  let lastPerson = "";

  const pushDraft = (type: AiActionType, fields: Record<string, string>, source: string) => {
    result.push(createDraft(nextIdRef.current++, user, type, fields, source));
  };

  const clauses = separateClauses(raw);
  for (const original of clauses) {
    let s = original.trim();
    if (!s) continue;
    const pm = projectMention(s);
    if (pm) current.project = pm;

    const lead = s.match(/^(?:for|regarding|on|in)\s+(?:the\s+)?(.+?)(?:\s+project)?\s*[:,]\s*(.+)$/i);
    if (lead && (/^[A-Z]/.test(lead[1]) || pm)) {
      current.project = pm || clean(lead[1]);
      s = lead[2].trim();
    }
    const project = current.project || "";

    if (/^(?:please\s+)?(?:create|set up|start|add)\s+(?:a\s+)?(?:new\s+)?project\b/i.test(s)) {
      const name = pick(s, /project\s+(?:(?:called|named)\s+)?(.+?)(?:\s+for\s+|,|$)/i, project);
      const client = pick(s, /\bfor\s+(.+?)(?:,|\s+with\s+|$)/i, current.client || "");
      current.project = name || project;
      current.client = client;
      const manager = pick(s, /(?:with|assign)\s+(.+?)\s+as\s+(?:the\s+)?project manager/i);
      pushDraft(
        "Create project",
        {
          "Project name": current.project,
          Client: client,
          "Project manager": manager,
          Deadline: dueOf(s),
        },
        original
      );
      continue;
    }

    const mgr = pick(
      s,
      /^(?:assign\s+)?([A-Z][\w .-]+?)\s+(?:as\s+(?:the\s+)?project manager|will manage (?:it|the project)|should manage (?:it|the project))/i
    );
    if (mgr) {
      pushDraft("Assign project manager", { Project: project, "Project manager": mgr }, original);
      continue;
    }

    if (/^add\s+.+\s+to\s+(?:the\s+)?(?:project\s+)?team$/i.test(s)) {
      pushDraft(
        "Add project members",
        { Project: project, "Team members": pick(s, /^add\s+(.+?)\s+to\s+/i) },
        original
      );
      continue;
    }

    if (
      /(?:\b(?:log|logged|record|spent|worked)\b.*-?\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?))|(?:\b-?\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?)\b.*\bwork log\b)|(?:\b(?:add|create|submit)\b.*\b(?:work\s+)?log\b)|(?:^\s*(?:please\s+)?log\b)/i.test(
        s
      )
    ) {
      const explicitProject = pick(
        s,
        /\bagainst\s+(?:the\s+)?(.+?)(?=\s+(?:for|on|doing|today|yesterday|tomorrow|task)\b|[,.!?]|$)/i
      );
      const logProject = pm || explicitProject.replace(/\s+project$/i, "") || project;
      const knownTask =
        MOCK_DIRECTORY.flatMap((p) => p.work || [])
          .map((t) => t.task)
          .sort((a, b) => b.length - a.length)
          .find((t) => s.toLowerCase().includes(t.toLowerCase())) || "";
      const task =
        knownTask ||
        pick(
          s,
          /\btask\s+(?:(?:called|named)\s+)?["']?(.+?)(?=["']|\s+(?:in|on|against|for|today|yesterday|tomorrow)\b|[,.!?]|$)/i
        );
      const duration = pick(s, /(-?\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?))/i);
      let activity = pick(s, /(?:\bfor\b|\bon\b)\s+(.+)$/i);
      if (project && activity.toLowerCase().startsWith(project.toLowerCase())) {
        activity = activity.replace(
          new RegExp(`^${project.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(?:for|on|doing)?\\s*`, "i"),
          ""
        );
      }
      if (project) {
        activity = activity.replace(
          new RegExp(`\\s+for\\s+${project.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
          ""
        );
      }
      const date = pick(s, /\b(yesterday|today|tomorrow|\d{4}-\d{2}-\d{2})\b/i, "Today");
      pushDraft(
        "Add work log",
        {
          Project: logProject,
          Task: task,
          Duration: duration,
          Activity: cap(clean(activity)),
          Date: cap(date),
        },
        original
      );
      continue;
    }

    if (/^(?:please\s+)?(?:publish|create|send|draft)\s+(?:an?\s+)?announcement\b|^announce\b/i.test(s)) {
      const msg = pick(s, /(?:announcement\s*[:—-]?\s*|announce\s+)(.+)$/i);
      pushDraft(
        "Publish announcement",
        { Message: msg, Audience: "All employees", Publish: "After confirmation" },
        original
      );
      continue;
    }

    if (/^(?:please\s+)?(?:apply|request)\b.*\bleave\b/i.test(s)) {
      pushDraft(
        "Submit leave request",
        {
          "Leave type": /sick/i.test(s) ? "Sick leave" : "Annual leave",
          From: pick(s, /from\s+(.+?)\s+to\s+/i),
          To: pick(s, /\bto\s+(.+)$/i),
        },
        original
      );
      continue;
    }

    if (/^(?:please\s+)?(?:create|add|set up)\b.*\bworkflow\b/i.test(s)) {
      pushDraft(
        "Create workflow",
        {
          "Workflow name": pick(s, /workflow\s+(?:called|named)\s+(.+?)(?:\s+to\s+|$)/i, "New workflow"),
          Description: s,
          Trigger: /every monday/i.test(s) ? "Every Monday" : pick(s, /\bevery\s+(.+)$/i),
          Status: "Draft",
        },
        original
      );
      continue;
    }

    if (/^(?:please\s+)?(?:create|add)\s+(?:a\s+)?(?:new\s+)?client\b/i.test(s)) {
      const name = pick(s, /client\s+(?:(?:called|named)\s+)?(.+)$/i);
      current.client = name;
      pushDraft("Create client", { "Client name": name }, original);
      continue;
    }

    if (/^(?:please\s+)?(?:create|add)\s+(?:a\s+)?(?:new\s+)?employee\b/i.test(s)) {
      pushDraft(
        "Add employee",
        {
          "Employee name": pick(s, /employee\s+(?:(?:called|named)\s+)?(.+?)(?:\s+to\s+|$)/i),
          Department: pick(s, /to\s+(?:the\s+)?(.+?)(?:\s+department|$)/i),
        },
        original
      );
      continue;
    }

    if (/^(?:generate|prepare|create)\s+(?:a\s+)?(?:monthly\s+|weekly\s+)?report\b/i.test(s)) {
      pushDraft(
        "Generate report",
        { "Report name": s.replace(/^(?:generate|prepare|create)\s+/i, ""), Scope: project },
        original
      );
      continue;
    }

    const listed = s.match(/^(?:please\s+)?(?:create|add|make)\s+(?:initial\s+)?tasks\s+(?:for|to|called|named)\s+(.+)$/i);
    if (listed) {
      const list = listed[1].split(/,\s*|\s+and\s+/i).map(clean).filter(Boolean);
      list.forEach((t) =>
        pushDraft(
          "Create task",
          {
            "Task name": cleanTask(t, project),
            Project: project,
            Deadline: dueOf(t),
            Priority: /high priority/i.test(t) ? "High" : "Normal",
          },
          original
        )
      );
      continue;
    }

    const assigned = s.match(
      /^(?:please\s+)?assign\s+(?:the\s+)?(.+?)(?:\s+task)?\s+to\s+(.+?)(?=\s+(?:due|by|in|on|with|for)\b|,|$)(.*)$/i
    );
    if (assigned) {
      const t = cleanTask(assigned[1], project);
      lastPerson = clean(assigned[2]);
      pushDraft(
        "Assign task",
        {
          "Task name": t,
          Project: project,
          Assignee: lastPerson,
          Deadline: dueOf(s),
          Priority: /high priority/i.test(s) ? "High" : "Normal",
        },
        original
      );
      continue;
    }

    const update = s.match(/^(?:update|move|change|extend)\s+(?:the\s+)?(?:task\s+)?(.+?)\s+(?:deadline\s+)?(?:to|by)\s+(.+)$/i);
    if (update && /\b(task|deadline)\b/i.test(s)) {
      pushDraft(
        "Update task",
        {
          "Task name": cleanTask(update[1], project),
          Project: project,
          Deadline: dueOf(s) || clean(update[2]),
        },
        original
      );
      continue;
    }

    let person = "";
    let activity = s;
    const persona =
      s.match(/^(?:please\s+)?(?:ask|tell|have|get)\s+([A-Z][\w-]*(?:\s+[A-Z][\w-]*)??)\s+to\s+(.+)$/i) ||
      s.match(/^([A-Z][\w-]*(?:\s+[A-Z][\w-]*)??)\s+(?:needs?\s+to|should|must|will|has to|to)\s+(.+)$/i);
    if (persona) {
      person = clean(persona[1]);
      activity = persona[2];
      lastPerson = person;
    } else if (/^also\s+/i.test(activity)) {
      activity = activity.replace(/^also\s+/i, "");
      person = lastPerson;
    } else if (/^(?:he|she|they)\s+(?:should|needs? to|must|will)\s+/i.test(activity)) {
      activity = activity.replace(/^(?:he|she|they)\s+(?:should|needs? to|must|will)\s+/i, "");
      person = lastPerson;
    } else if (/^we\s+(?:need to|should|must|have to)\s+/i.test(activity)) {
      activity = activity.replace(/^we\s+(?:need to|should|must|have to)\s+/i, "");
    }

    const explicitTask = /^(?:please\s+)?(?:create|add|make)\s+(?:a\s+)?(?:new\s+)?task\b/i.test(activity);
    if (persona || explicitTask || VERB_START.test(activity)) {
      const parts = activity
        .split(new RegExp(`(?:,\\s*(?:and\\s+)?|\\s+(?:and|also)\\s+)(?=(?:${ACTION_VERBS})\\b)`, "i"))
        .map(clean)
        .filter(Boolean);
      parts.forEach((t) => {
        const name = cleanTask(t, project);
        if (name) {
          pushDraft(
            "Create task",
            {
              "Task name": name,
              Project: project,
              Assignee: person,
              Deadline: dueOf(t),
              Priority: /urgent|high priority/i.test(t) ? "High" : "Normal",
            },
            original
          );
        }
      });
      continue;
    }

    if (/^(?:for|regarding)\s+.+$/i.test(s) && project) continue;
    notes.push(`No clear action in: “${s}”.`);
  }

  return { actions: result, context: current, notes };
}

export function tryFollowUpEdit(
  text: string,
  queue: AiDraftAction[]
): {
  handled: boolean;
  queue: AiDraftAction[];
  reply?: string;
  updatedProject?: string;
  focusId?: number;
  ids?: number[];
} {
  const s = text.trim();
  const pending = queue.filter((a) => a.status === "draft");
  if (!pending.length) return { handled: false, queue };

  const deadlineMatch = s.match(
    /^(?:please\s+)?(?:change|set|move|update|make)\s+(?:the\s+)?(?:deadline|due date)\s+(?:of|for)\s+(.+?)\s+to\s+(.+)$/i
  );
  const assignMatch = s.match(
    /^(?:please\s+)?(?:assign|reassign)\s+(?:the\s+)?(.+?)\s+to\s+(.+)$/i
  );
  const ctxMatch = s.match(
    /^(?:these|all(?: of)?(?: the)?(?: tasks| actions)?)\s+(?:are|belong|should be|go)\s+(?:for|to|in|on)\s+(.+)$/i
  );
  const globalMatch = s.match(/^(?:use|set|change)\s+(?:the\s+)?project\s+(?:to\s+)?(.+)$/i);

  if (ctxMatch || globalMatch) {
    const project = clean((ctxMatch || globalMatch)![1]);
    const nextQueue = queue.map((a) =>
      a.status === "draft" && "Project" in a.fields
        ? { ...a, fields: { ...a.fields, Project: project }, reviewed: false }
        : a
    );
    return {
      handled: true,
      queue: nextQueue,
      updatedProject: project,
      reply: `Updated the project for all applicable pending records to ${project}. These actions will need to be reviewed again.`,
    };
  }

  if (deadlineMatch || assignMatch) {
    const match = (deadlineMatch || assignMatch)!;
    const name = clean(match[1]).toLowerCase().replace(/\s+task$/, "");
    const hits = pending.filter(
      (a) => a.fields["Task name"] && a.fields["Task name"].toLowerCase().includes(name)
    );
    if (hits.length === 1) {
      const field = deadlineMatch ? "Deadline" : "Assignee";
      const val = clean(match[2]);
      const targetId = hits[0].id;
      const nextQueue = queue.map((a) => {
        if (a.id !== targetId) return a;
        const updated = resetPeopleField(
          { ...a, fields: { ...a.fields, [field]: val }, reviewed: false },
          field
        );
        return updated;
      });
      return {
        handled: true,
        queue: nextQueue,
        focusId: targetId,
        ids: [targetId],
        reply: `Updated ${field.toLowerCase()} for “${draftTitle(hits[0])}”. Please review the amended task again.`,
      };
    }
    if (hits.length > 1) {
      return {
        handled: true,
        queue,
        reply:
          "I found multiple matching draft tasks. Please use the exact task name or edit the relevant record in the review queue.",
      };
    }
  }

  return { handled: false, queue };
}
