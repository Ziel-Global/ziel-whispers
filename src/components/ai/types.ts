export type AiRole = "Admin" | "Manager" | "Employee" | "Client Member";

export type AiIconName =
  | "ai-mono"
  | "search"
  | "mic"
  | "spark"
  | "user"
  | "users"
  | "clock"
  | "log"
  | "calendar"
  | "client"
  | "folder"
  | "task"
  | "chart"
  | "mega"
  | "workflow"
  | "plus"
  | "chevron"
  | "arrow"
  | "history"
  | "message"
  | "check"
  | "circle-check"
  | "shield"
  | "info"
  | "close"
  | "edit"
  | "panel"
  | "list";

export interface AiUserContext {
  id: string;
  /** Directory employee ID used for mock self-service lookups */
  directoryId: string;
  name: string;
  initials: string;
  role: AiRole;
  rawRole: string;
  department?: string;
  /** Assigned projects for mock scoping */
  projects: string[];
  /** Managed projects (Manager role) */
  managed: string[];
}

export type AiActionType =
  | "Create task"
  | "Assign task"
  | "Update task"
  | "Create project"
  | "Assign project manager"
  | "Add project members"
  | "Add work log"
  | "Create client"
  | "Add employee"
  | "Publish announcement"
  | "Submit leave request"
  | "Create workflow"
  | "Generate report";

export interface AiActionSchema {
  ic: AiIconName;
  module: string;
  required: string[];
  fields: string[];
}

export interface AiEmployeeRef {
  field: string;
  employeeId?: string;
  name?: string;
}

export interface AiDraftAction {
  id: number;
  actorId: string;
  type: AiActionType;
  module: string;
  ic: AiIconName;
  fields: Record<string, string>;
  required: string[];
  source: string;
  selected: boolean;
  reviewed: boolean;
  status: "draft" | "executed" | "discarded";
  peopleChoices: Record<string, string>;
  peopleConfirmed: Record<string, string>;
  employeeRefs?: AiEmployeeRef[];
}

export interface AiPersonSlot {
  key: string;
  name: string;
  field: "Assignee" | "Project manager" | "Team members";
}

export interface AiErrorSuggestion {
  label: string;
  prompt: string;
}

export interface AiIssue {
  code: string;
  title: string;
  message: string;
  next: string;
  kind: "permission" | "validation";
  field: string;
  suggestions: AiErrorSuggestion[];
  effect: string;
}

export interface AiWorkItem {
  task: string;
  project: string;
  status: "In progress" | "In review" | "To do" | "Review";
  due: string;
}

export interface AiLeaveBalance {
  annual: number;
  used: number;
  pending: number;
  sick: number;
}

export interface AiDirectoryPerson {
  id: string;
  name: string;
  role: string;
  department: string;
  initials: string;
  leave: AiLeaveBalance;
  projects?: string[];
  work?: AiWorkItem[];
  hours?: number;
}

export interface AiProjectSummary {
  name: string;
  manager: string;
  progress: number;
  status: "On track" | "Review";
  milestone: string;
}

export interface AiStaffingCandidate {
  id: string;
  skill: string;
  free: number;
  reserve: number;
  baseFree: number;
  booked: number;
  capacity: number;
  done: number;
  onTime: number;
  reopened: number;
  match: "Capacity fits" | "Capacity gap";
  existing: boolean;
}

export interface AiStaffingChoice {
  role: string;
  key: string;
  need: number;
  task: string;
  candidates: AiStaffingCandidate[];
}

export interface AiPerformanceRow {
  id: string;
  discipline: string;
  done: number;
  onTime: number;
  rate: number;
  reopened: number;
  open: number;
  available: number;
}

export interface AiLeaveImpactTask extends AiWorkItem {
  effort: number | null;
  risk: string;
  during: boolean;
  after: boolean;
}

export interface AiLeaveCoverOption {
  id: string;
  free: number;
  existing: boolean;
  projects: string[];
}

export interface AiLeaveMilestoneRisk {
  name: string;
  due: string;
  risk: string;
}

export type AiAnswer =
  | { kind: "error"; error: AiIssue }
  | { kind: "account"; role: AiRole; projects: string[] }
  | { kind: "projects"; projects: string[] }
  | { kind: "choice"; people: string[]; question: string; queryKind: string }
  | { kind: "leave"; people: string[] }
  | { kind: "work"; people: string[]; snapshot?: Record<string, AiWorkItem[]> }
  | { kind: "hours"; people: string[] }
  | { kind: "team"; project: string }
  | { kind: "project"; project: string }
  | { kind: "metric"; title: string; value: string; source: string }
  | {
      kind: "planningStaffing";
      planId?: string;
      project: string;
      existing: boolean;
      client: string;
      choices: AiStaffingChoice[];
      scope: string;
      covered: number;
      window: string;
      actorId: string;
    }
  | {
      kind: "planningProductivity";
      project: string;
      rows: AiPerformanceRow[];
      scope: string;
      window: string;
      actorId: string;
    }
  | {
      kind: "planningLeaveRequests";
      project: string;
      requestIds: string[];
      actorId: string;
    }
  | {
      kind: "planningLeaveImpact";
      requestId: string;
      project: string;
      person: string;
      scopes: string[];
      lost: number;
      tasks: AiLeaveImpactTask[];
      cover: AiLeaveCoverOption[];
      milestones: AiLeaveMilestoneRisk[];
      window: string;
      actorId: string;
    };

export interface AiChatMessage {
  id?: string;
  type: "user" | "assistant";
  text: string;
  time: number;
  ids?: number[];
  answer?: AiAnswer;
  issues?: AiIssue[];
  notes?: string[];
  planningSuggestion?: { project: string; client: string } | null;
}

export interface AiConversationContext {
  project: string;
  client: string;
}

export interface AiQueryContext {
  kind: string;
  people: string[];
}

export interface AiQueryChoices {
  question: string;
  kind: string;
  people: string[];
}

export interface AiChatSession {
  id: string;
  createdAt: number;
  updatedAt: number;
  title: string;
  example: boolean;
  messages: AiChatMessage[];
  queue: AiDraftAction[];
  activeId: number | null;
  conversationContext: AiConversationContext;
  detected: string[];
  queryContext: AiQueryContext;
  queryChoices: AiQueryChoices | null;
  composer: string;
}

export interface AiHistoryBatch {
  id: string;
  time: string;
  actions: AiDraftAction[];
}

export type AiPromptCategory = "all" | "question" | "action" | "planning";

export interface AiPromptTemplate {
  type: "question" | "action" | "planning";
  label: string;
  icon: AiIconName;
  text: string;
  topic: string;
}

export interface AiSampleCard {
  label: string;
  icon: AiIconName;
  prompt: string;
  sub: string;
}

export type AiWorkspaceTab = "chat" | "activity";
