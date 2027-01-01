import type {
  AiActionSchema,
  AiActionType,
  AiDirectoryPerson,
  AiProjectSummary,
  AiPromptTemplate,
  AiRole,
  AiSampleCard,
} from "./types";

export const INITIAL_MEETING_PROMPT =
  "For CaptainGo, Ahmed needs to fix the login errors by Friday. Sara should redesign the dashboard by Tuesday. Ali should add API rate limiting and update the API documentation. I spent 2 hours on API development for CaptainGo.";

export const KNOWN_PROJECTS = [
  "CaptainGo",
  "Customer Portal",
  "DigiStaff",
  "Windoorpedia",
  "Masail",
  "Residual",
  "Project Alpha",
  "Ziel One",
];

export const ACTION_SCHEMAS: Record<AiActionType, AiActionSchema> = {
  "Create task": {
    ic: "task",
    module: "Tasks",
    required: ["Task name", "Project"],
    fields: ["Task name", "Project", "Assignee", "Deadline", "Priority", "Description"],
  },
  "Assign task": {
    ic: "task",
    module: "Tasks",
    required: ["Task name", "Assignee", "Project"],
    fields: ["Task name", "Project", "Assignee", "Deadline", "Priority", "Description"],
  },
  "Update task": {
    ic: "edit",
    module: "Tasks",
    required: ["Task name", "Project"],
    fields: ["Task name", "Project", "Assignee", "Deadline", "Priority", "Description"],
  },
  "Create project": {
    ic: "folder",
    module: "Projects",
    required: ["Project name", "Client"],
    fields: ["Project name", "Client", "Project manager", "Deadline", "Description"],
  },
  "Assign project manager": {
    ic: "user",
    module: "Projects",
    required: ["Project", "Project manager"],
    fields: ["Project", "Project manager"],
  },
  "Add project members": {
    ic: "users",
    module: "Projects",
    required: ["Project", "Team members"],
    fields: ["Project", "Team members"],
  },
  "Add work log": {
    ic: "clock",
    module: "Work Logs",
    required: ["Project", "Duration", "Activity", "Date"],
    fields: ["Employee", "Project", "Task", "Duration", "Activity", "Date"],
  },
  "Create client": {
    ic: "client",
    module: "Clients",
    required: ["Client name"],
    fields: ["Client name", "Description"],
  },
  "Add employee": {
    ic: "user",
    module: "Employees",
    required: ["Employee name", "Department"],
    fields: ["Employee name", "Department", "Role"],
  },
  "Publish announcement": {
    ic: "mega",
    module: "Announcements",
    required: ["Message", "Audience"],
    fields: ["Message", "Audience", "Publish"],
  },
  "Submit leave request": {
    ic: "calendar",
    module: "Leave",
    required: ["Leave type", "From", "To"],
    fields: ["Employee", "Leave type", "From", "To", "Reason"],
  },
  "Create workflow": {
    ic: "workflow",
    module: "Workflows",
    required: ["Workflow name", "Description", "Trigger"],
    fields: ["Workflow name", "Description", "Trigger", "Status"],
  },
  "Generate report": {
    ic: "chart",
    module: "Reports",
    required: ["Report name"],
    fields: ["Report name", "Scope", "Period"],
  },
};

export const MOCK_DIRECTORY: AiDirectoryPerson[] = [
  {
    id: "EMP-001",
    name: "Mustasam Abbasi",
    role: "Administrator",
    department: "Management",
    initials: "MA",
    leave: { annual: 24, used: 16, pending: 2, sick: 8 },
    projects: ["CaptainGo", "DigiStaff", "Windoorpedia"],
    work: [],
    hours: 29,
  },
  {
    id: "EMP-041",
    name: "Ali Hassan",
    role: "Senior Software Engineer",
    department: "Engineering",
    initials: "AH",
    leave: { annual: 24, used: 11, pending: 1, sick: 7 },
    projects: ["CaptainGo", "Windoorpedia"],
    work: [
      { task: "API rate limiting", project: "CaptainGo", status: "In progress", due: "28 Dec" },
      { task: "Integration documentation", project: "CaptainGo", status: "In progress", due: "30 Dec" },
      { task: "Product search optimisation", project: "Windoorpedia", status: "To do", due: "04 Jan" },
    ],
    hours: 34,
  },
  {
    id: "EMP-052",
    name: "Ayesha Siddiqui",
    role: "UI/UX Designer",
    department: "Design",
    initials: "AS",
    leave: { annual: 24, used: 9, pending: 0, sick: 8 },
    projects: ["CaptainGo", "DigiStaff"],
    work: [
      { task: "Mobile checkout redesign", project: "CaptainGo", status: "In progress", due: "29 Dec" },
      { task: "Employee dashboard wireframes", project: "DigiStaff", status: "In review", due: "30 Dec" },
      { task: "Design system updates", project: "DigiStaff", status: "To do", due: "05 Jan" },
    ],
    hours: 31,
  },
  {
    id: "EMP-036",
    name: "Ahmed Khan",
    role: "Project Manager",
    department: "Delivery",
    initials: "AK",
    leave: { annual: 24, used: 14, pending: 2, sick: 6 },
    projects: ["CaptainGo"],
    work: [
      { task: "Sprint delivery and planning", project: "CaptainGo", status: "In progress", due: "29 Dec" },
    ],
    hours: 36,
  },
  {
    id: "EMP-078",
    name: "Ahmed Raza",
    role: "Software Engineer",
    department: "Engineering",
    initials: "AR",
    leave: { annual: 24, used: 10, pending: 0, sick: 9 },
    projects: ["Windoorpedia"],
    work: [
      { task: "Product catalogue integration", project: "Windoorpedia", status: "In progress", due: "06 Jan" },
    ],
    hours: 32,
  },
  {
    id: "EMP-045",
    name: "Sara Malik",
    role: "QA Lead",
    department: "Quality Assurance",
    initials: "SM",
    leave: { annual: 24, used: 13, pending: 1, sick: 7 },
    projects: ["CaptainGo", "DigiStaff"],
    work: [
      { task: "Checkout regression testing", project: "CaptainGo", status: "In progress", due: "29 Dec" },
      { task: "Workforce module test cases", project: "DigiStaff", status: "In review", due: "04 Jan" },
    ],
    hours: 33,
  },
  {
    id: "EMP-064",
    name: "Omar Farooq",
    role: "Backend Engineer",
    department: "Engineering",
    initials: "OF",
    leave: { annual: 24, used: 8, pending: 0, sick: 8 },
    projects: ["DigiStaff"],
    work: [
      { task: "Staffing API integration", project: "DigiStaff", status: "In progress", due: "05 Jan" },
    ],
    hours: 35,
  },
];

export const MOCK_PROJECTS: AiProjectSummary[] = [
  { name: "CaptainGo", manager: "Ahmed Khan", progress: 76, status: "On track", milestone: "28 Dec" },
  { name: "DigiStaff", manager: "Sara Malik", progress: 64, status: "On track", milestone: "30 Dec" },
  { name: "Windoorpedia", manager: "Ali Hassan", progress: 80, status: "Review", milestone: "04 Jan" },
];

export const PLANNING_WINDOW = "28 Dec 2026 – 1 Jan 2027";
export const PERFORMANCE_WINDOW = "30 Nov – 24 Dec 2026";

export interface PlanningMetricBlock {
  booked: number;
  capacity: number;
  done: number;
  onTime: number;
  open: number;
  reopened: number;
}

export interface PlanningProfile extends PlanningMetricBlock {
  id: string;
  discipline: string;
  skills: string[];
  projectMetrics: Record<string, PlanningMetricBlock>;
}

export const MOCK_PLANNING_PROFILES: PlanningProfile[] = [
  {
    id: "EMP-041",
    discipline: "Backend engineering",
    skills: ["API integration", "Backend architecture", "Documentation"],
    capacity: 40,
    booked: 28,
    done: 12,
    onTime: 11,
    open: 3,
    reopened: 1,
    projectMetrics: {
      CaptainGo: { booked: 20, capacity: 28, done: 8, onTime: 7, open: 2, reopened: 1 },
      Windoorpedia: { booked: 8, capacity: 12, done: 4, onTime: 4, open: 1, reopened: 0 },
    },
  },
  {
    id: "EMP-052",
    discipline: "UI/UX design",
    skills: ["Product design", "Prototyping", "Design systems"],
    capacity: 40,
    booked: 22,
    done: 9,
    onTime: 8,
    open: 3,
    reopened: 0,
    projectMetrics: {
      CaptainGo: { booked: 14, capacity: 24, done: 5, onTime: 5, open: 1, reopened: 0 },
      DigiStaff: { booked: 8, capacity: 16, done: 4, onTime: 3, open: 2, reopened: 0 },
    },
  },
  {
    id: "EMP-036",
    discipline: "Delivery management",
    skills: ["Sprint planning", "Stakeholder management", "Delivery coordination"],
    capacity: 40,
    booked: 32,
    done: 10,
    onTime: 9,
    open: 1,
    reopened: 0,
    projectMetrics: {
      CaptainGo: { booked: 32, capacity: 40, done: 10, onTime: 9, open: 1, reopened: 0 },
    },
  },
  {
    id: "EMP-078",
    discipline: "Backend engineering",
    skills: ["Product catalogue", "API integration", "Data modelling"],
    capacity: 40,
    booked: 22,
    done: 8,
    onTime: 7,
    open: 1,
    reopened: 1,
    projectMetrics: {
      Windoorpedia: { booked: 22, capacity: 40, done: 8, onTime: 7, open: 1, reopened: 1 },
    },
  },
  {
    id: "EMP-045",
    discipline: "QA and testing",
    skills: ["Regression testing", "Test planning", "Quality assurance"],
    capacity: 40,
    booked: 26,
    done: 14,
    onTime: 13,
    open: 2,
    reopened: 0,
    projectMetrics: {
      CaptainGo: { booked: 18, capacity: 24, done: 9, onTime: 8, open: 1, reopened: 0 },
      DigiStaff: { booked: 8, capacity: 16, done: 5, onTime: 5, open: 1, reopened: 0 },
    },
  },
  {
    id: "EMP-064",
    discipline: "Backend engineering",
    skills: ["API development", "Database design", "Integrations"],
    capacity: 40,
    booked: 24,
    done: 10,
    onTime: 10,
    open: 1,
    reopened: 0,
    projectMetrics: {
      DigiStaff: { booked: 24, capacity: 40, done: 10, onTime: 10, open: 1, reopened: 0 },
    },
  },
];

export interface StaffingStream {
  key: string;
  role: string;
  task: string;
  need: number;
  pattern: RegExp;
}

export const STAFFING_STREAMS: StaffingStream[] = [
  {
    key: "backend",
    role: "Backend engineering",
    task: "Plan API architecture and integration",
    need: 12,
    pattern: /\b(?:backend|api|database|integration|engineering|development)\b/i,
  },
  {
    key: "design",
    role: "UI/UX design",
    task: "Define user journeys and initial interface design",
    need: 12,
    pattern: /\b(?:ui|ux|ui\/ux|design|frontend|front.end|wireframes?)\b/i,
  },
  {
    key: "qa",
    role: "QA and testing",
    task: "Prepare test plan and acceptance criteria",
    need: 8,
    pattern: /\b(?:qa|test(?:ing)?|quality|regression)\b/i,
  },
  {
    key: "delivery",
    role: "Delivery management",
    task: "Prepare milestone plan and delivery risks",
    need: 6,
    pattern: /\b(?:manager|management|delivery|planning|coordination|project lead)\b/i,
  },
];

export interface MockLeaveRequest {
  id: string;
  person: string;
  from: string;
  to: string;
  days: number;
  status: "Pending";
  hoursByProject: Record<string, number>;
}

export const MOCK_LEAVE_REQUESTS: MockLeaveRequest[] = [
  {
    id: "LR-1042",
    person: "EMP-041",
    from: "2026-12-28",
    to: "2026-12-30",
    days: 3,
    status: "Pending",
    hoursByProject: { CaptainGo: 16, Windoorpedia: 8 },
  },
  {
    id: "LR-1043",
    person: "EMP-052",
    from: "2026-12-29",
    to: "2026-12-30",
    days: 2,
    status: "Pending",
    hoursByProject: { CaptainGo: 8, DigiStaff: 8 },
  },
  {
    id: "LR-1044",
    person: "EMP-064",
    from: "2026-12-30",
    to: "2026-12-31",
    days: 2,
    status: "Pending",
    hoursByProject: { DigiStaff: 16 },
  },
];

export const PLANNED_WORK_EFFORT: Record<string, number> = {
  "API rate limiting": 8,
  "Integration documentation": 6,
  "Product search optimisation": 8,
  "Mobile checkout redesign": 8,
  "Employee dashboard wireframes": 6,
  "Design system updates": 6,
  "Staffing API integration": 10,
  "Checkout regression testing": 8,
  "Workforce module test cases": 6,
};

export const WELCOME_SAMPLES: AiSampleCard[] = [
  { label: "Meeting notes", icon: "message", prompt: INITIAL_MEETING_PROMPT, sub: "Extract four individual tasks and a work log." },
  { label: "Set up a project", icon: "folder", prompt: "Create a project called Customer Portal for ABC Limited. Ahmed will manage it. Add Ali and Sara to the team. Create tasks for UI design, API development and testing.", sub: "Create a project and separate task drafts." },
  { label: "Add work log", icon: "clock", prompt: "Log 3 hours against CaptainGo for API development.", sub: "Create a structured work log." },
  { label: "Assign multiple tasks", icon: "task", prompt: "For CaptainGo, assign dashboard redesign to Ahmed due Friday, and ask Sara to test the checkout flow by Monday.", sub: "Identify and review each task separately." },
  { label: "Create announcement", icon: "mega", prompt: "Publish an announcement: Team meeting tomorrow at 10 AM.", sub: "Draft an organisation-wide message." },
  { label: "Request leave", icon: "calendar", prompt: "Apply for annual leave from Monday to Wednesday.", sub: "Prepare a leave request." },
  { label: "Create workflow", icon: "workflow", prompt: "Create a workflow to remind managers about pending approvals every Monday.", sub: "Prepare a recurring automation." },
  { label: "My leave balance", icon: "calendar", prompt: "How many leaves do I have left?", sub: "See available annual leave, used days and pending requests." },
  { label: "Ali’s work", icon: "user", prompt: "What is Ali working on?", sub: "View current assignments, project and due dates." },
  { label: "Ayesha’s work", icon: "user", prompt: "What is Ayesha working on?", sub: "Find current tasks and delivery status." },
  { label: "Project team", icon: "users", prompt: "Who is working on CaptainGo?", sub: "See the people assigned to a project." },
  { label: "Project status", icon: "folder", prompt: "What is the status of CaptainGo?", sub: "See progress and the next milestone." },
  { label: "My tasks", icon: "task", prompt: "What am I working on?", sub: "See your own tasks and due dates." },
  { label: "My logged hours", icon: "clock", prompt: "How many hours have I logged this week?", sub: "View your own weekly work-log total." },
  { label: "My projects", icon: "folder", prompt: "Which projects am I assigned to?", sub: "See the projects available to your account." },
  { label: "Add my work log", icon: "clock", prompt: "Log 2 hours against CaptainGo for API testing.", sub: "Prepare a log on an assigned project." },
  { label: "Request leave", icon: "calendar", prompt: "Apply for annual leave from Monday to Wednesday.", sub: "Prepare your own leave request." },
  { label: "Recommend project team", icon: "users", prompt: "Plan a new project called Customer Portal for ABC Limited. Recommend the best team for UI design, API development, QA and delivery management.", sub: "Skills, availability and workstream recommendations." },
  { label: "Compare productivity", icon: "chart", prompt: "Who is the most productive resource? Compare recent delivery performance within similar roles.", sub: "Compare on-time completion, quality and capacity." },
  { label: "Assess leave impact", icon: "calendar", prompt: "What impact will Ali’s pending leave request have on CaptainGo?", sub: "See capacity loss, delivery risks and coverage options." },
  { label: "Pending leave requests", icon: "calendar", prompt: "Show pending leave requests for CaptainGo.", sub: "Review the pending schedule and assess delivery impact." },
  { label: "Recommend project resources", icon: "users", prompt: "Recommend the best team for API development, UI design and testing on CaptainGo.", sub: "Review scoped skills and project capacity." },
];

export const PROMPT_TEMPLATES: AiPromptTemplate[] = [
  { type: "question", label: "My leave balance", icon: "calendar", text: "How many leaves do I have left?", topic: "Leave management" },
  { type: "question", label: "Employee’s current workload", icon: "user", text: "What is Ali working on?", topic: "Employees · Tasks" },
  { type: "question", label: "Compare team workloads", icon: "users", text: "What are Ali and Ayesha working on?", topic: "Employees · Tasks" },
  { type: "question", label: "Find the project team", icon: "users", text: "Who is working on CaptainGo?", topic: "Projects · Employees" },
  { type: "question", label: "Check project progress", icon: "folder", text: "What is the status of CaptainGo?", topic: "Projects" },
  { type: "question", label: "Weekly work hours", icon: "clock", text: "How many hours has Ali logged this week?", topic: "Work logs" },
  { type: "question", label: "Employee leave balance", icon: "calendar", text: "How many leaves does Ayesha have left?", topic: "Leave management" },
  { type: "action", label: "Extract tasks from instructions", icon: "message", text: INITIAL_MEETING_PROMPT, topic: "Tasks · Work logs" },
  { type: "action", label: "Create a project and team", icon: "folder", text: "Create a project called Customer Portal for ABC Limited. Ahmed will manage it. Add Ali and Ayesha to the team. Create tasks for UI design, API development and testing.", topic: "Projects · Employees · Tasks" },
  { type: "action", label: "Create a new task", icon: "task", text: "For CaptainGo, Ayesha should prepare the mobile dashboard design by Friday.", topic: "Tasks · Employees" },
  { type: "action", label: "Assign two tasks", icon: "task", text: "For CaptainGo, assign dashboard redesign to Ayesha due Friday, and ask Ali to test the checkout flow by Monday.", topic: "Tasks" },
  { type: "action", label: "Record work hours", icon: "clock", text: "Log 3 hours against CaptainGo for API development.", topic: "Work logs" },
  { type: "action", label: "Apply for leave", icon: "calendar", text: "Apply for annual leave from Monday to Wednesday.", topic: "Leave management" },
  { type: "action", label: "Publish announcement", icon: "mega", text: "Publish an announcement: Team meeting tomorrow at 10 AM.", topic: "Announcements" },
  { type: "action", label: "Create reminder workflow", icon: "workflow", text: "Create a workflow to remind managers about pending approvals every Monday.", topic: "Workflows" },
  { type: "action", label: "Add a new client", icon: "client", text: "Create a client called ABC Technologies.", topic: "Clients" },
  { type: "question", label: "My current tasks", icon: "task", text: "What am I working on?", topic: "My tasks" },
  { type: "question", label: "My logged hours", icon: "clock", text: "How many hours have I logged this week?", topic: "Work logs" },
  { type: "question", label: "My assigned projects", icon: "folder", text: "Which projects am I assigned to?", topic: "My projects" },
  { type: "planning", label: "Plan a new project and recommend a team", icon: "users", text: "Plan a new project called Customer Portal for ABC Limited. Recommend the best team for UI design, API development, QA and delivery management.", topic: "Staffing · Resource capacity" },
  { type: "planning", label: "Recommend resources for an existing project", icon: "users", text: "Recommend the best team for API development, UI design and testing on CaptainGo.", topic: "Project planning · Resource capacity" },
  { type: "planning", label: "Compare delivery productivity", icon: "chart", text: "Who is the most productive resource on CaptainGo? Compare recent delivery performance within similar roles.", topic: "Delivery performance" },
  { type: "planning", label: "Assess impact of a leave request", icon: "calendar", text: "What impact will Ali’s pending leave request have on CaptainGo?", topic: "Leave management · Capacity and milestones" },
  { type: "planning", label: "Find pending leave requests", icon: "calendar", text: "Show pending leave requests for CaptainGo.", topic: "Leave management · Pending requests" },
  { type: "planning", label: "Create a project with staffing advice", icon: "folder", text: "Create a project called Customer Portal for ABC Limited and recommend the best team for design, API development and QA.", topic: "Projects · Editable action drafts" },
];

export function canUseTemplate(index: number, role: AiRole): boolean {
  if (role === "Admin") return true;
  if (role === "Client Member") return [4, 18].includes(index);
  if (role === "Manager") {
    return [0, 1, 2, 3, 4, 9, 10, 11, 12, 16, 17, 18, 20, 21, 22, 23].includes(index);
  }
  return [0, 4, 11, 12, 16, 17, 18].includes(index);
}

export interface WelcomeSection {
  title: string;
  sampleIndices: number[];
}

export function getWelcomeSections(role: AiRole): WelcomeSection[] {
  if (role === "Client Member") {
    return [{ title: "Ask about your shared projects", sampleIndices: [11, 14] }];
  }
  if (role === "Employee") {
    return [
      { title: "Ask about your work", sampleIndices: [7, 12, 14] },
      { title: "Get work done", sampleIndices: [13, 15, 16] },
    ];
  }
  if (role === "Manager") {
    return [
      { title: "Ask about your business", sampleIndices: [7, 8, 11] },
      { title: "Plan & make decisions", sampleIndices: [21, 18, 19, 20] },
      { title: "Get work done", sampleIndices: [2, 15, 16] },
    ];
  }
  return [
    { title: "Ask about your business", sampleIndices: [7, 8, 10] },
    { title: "Plan & make decisions", sampleIndices: [17, 18, 19, 20] },
    { title: "Get work done", sampleIndices: [0, 1, 2] },
  ];
}
