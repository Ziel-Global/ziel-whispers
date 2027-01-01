export type ActivityPeriod = "Today" | "Yesterday" | "This week" | "This month" | "Custom";

export type ActivityView =
  | "Team view"
  | "Project view"
  | "Task view"
  | "Timeline"
  | "Exceptions";

export type ActivitySort = "Recent activity" | "Most hours" | "Name";

export type ExceptionKey =
  | "over"
  | "overdue"
  | "long"
  | "stale"
  | "estimate"
  | "blocked"
  | "noLog";

export interface TeamActivityFilters {
  period: ActivityPeriod;
  from: string;
  to: string;
  view: ActivityView;
  dept: string;
  employee: string;
  project: string;
  client: string;
  status: string;
  manager: string;
  q: string;
  flag: ExceptionKey | "";
  sort: ActivitySort;
  showAll: boolean;
}

export interface ActivityUser {
  id: string;
  full_name: string;
  department: string;
  designation: string;
  role: string;
  status: string;
  reports_to: string | null;
  managerName: string | null;
  avatar_url: string | null;
  working_days_of_week: number[];
  translations?: Record<string, any> | null;
  attendanceStatus: string;
  sessionState?: "ACTIVE" | "ON_BREAK" | "CLOSING" | "CLOSED" | "NONE";
  confirmedEndAt?: string | null;
  ianaTimezone?: string | null;
  pendingLogsCount?: number;
  missedLogsCount?: number;
}

export interface ActivityProject {
  id: string;
  name: string;
  slug: string;
  client_id: string | null;
  clientName: string;
  status: string;
  translations?: Record<string, any> | null;
}

export interface ActivityTask {
  id: string;
  shortCode: string;
  title: string;
  project_id: string;
  projectName: string;
  projectSlug: string;
  clientName: string;
  assigned_to: string | null;
  assigneeName: string;
  status_id: string;
  statusName: string;
  statusCategory: "todo" | "in_progress" | "done" | string;
  estimated_hours: number | null;
  due_date: string | null;
  started_at: string | null;
  created_at: string;
  is_flagged: boolean;
  hasOpenBlocker: boolean;
  translations?: Record<string, any> | null;
}

export interface ActivitySession {
  id: string;
  source: "timer" | "log" | "timer_log";
  userId: string;
  userName: string;
  projectId: string | null;
  projectName: string;
  taskId: string | null;
  task: ActivityTask | null;
  date: string; // YYYY-MM-DD in session/policy IANA timezone
  ianaTimezone?: string | null;
  startAt: number | null; // epoch ms
  endAt: number | null; // epoch ms
  durationMinutes: number;
  durationSeconds: number;
  running: boolean;
  isDraft?: boolean;
  statusLabel: string;
  description: string;
}

export interface TaskFlags {
  over: boolean;
  overdue: boolean;
  long: boolean;
  stale: boolean;
  estimate: boolean;
  blocked: boolean;
}

export interface EmployeeActivityGroup {
  user: ActivityUser;
  tasks: ActivityTask[];
  allRecords: ActivitySession[];
  periodRecords: ActivitySession[];
  periodMinutes: number;
  lastDate: string;
  lastEndAt: number;
  noLog: boolean;
  isRunning: boolean;
}

export interface ProjectActivityGroup {
  project: ActivityProject;
  tasks: ActivityTask[];
  periodRecords: ActivitySession[];
  periodMinutes: number;
  peopleCount: number;
  lastDate: string;
  isRunning: boolean;
}

export interface TeamActivityLiveStats {
  activeCount: number;
  onBreakCount: number;
  closingCount: number;
  runningTimersCount: number;
  pendingObligationsCount: number;
  missedObligationsCount: number;
}

export interface TeamActivityComputed {
  range: [string, string];
  todayPKT: string;
  policyTimezone: string;
  liveStats: TeamActivityLiveStats;
  groups: EmployeeActivityGroup[];
  records: ActivitySession[];
  tasks: ActivityTask[];
  projects: ProjectActivityGroup[];
  counts: Record<ExceptionKey, number>;
  exceptionsCount: number;
  capacityMinutes: number;
  totalMinutes: number;
  confirmedSeconds?: number;
  unverifiedSeconds?: number;
  runningSessions: ActivitySession[];
  taskTotalMinutes: Map<string, number>;
  taskTotalSeconds: Map<string, number>;
  taskRecordsMap: Map<string, ActivitySession[]>;
  taskPeriodRecordsMap: Map<string, ActivitySession[]>;
  taskFlagsMap: Map<string, TaskFlags>;
  taskAgeDaysMap: Map<string, number>;
}
