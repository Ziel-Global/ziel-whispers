# Ziel Log System — Master AI Agent Context & Engineering Guidelines

> **Target Audience**: AI Coding Agents & Autonomous Assistants  
> **Status**: Mandatory System Protocol  
> **Project Root**: `ziel-whispers` (Ziel Log System / Ziel CMS)

---

## 1. High-Level Project Overview & Mission

Ziel Log System is an enterprise engineering intelligence, workforce analytics, attendance management, and project execution platform. It replaces manual work reporting, informal time tracking, and rigid project management tools with a single, highly auditable operating system.

### Core Value Propositions:
1. **Hour-Attributed Progress Tracking**: Work status advancement is tied to validated, hour-attributed daily work logs.
2. **Read-Only Kanban Invariant**: Workflow status cannot be updated arbitrarily via drag-and-drop on boards; status moves require accountable log submissions, auditable admin overrides, or declarative system automations.
3. **Generalized Project Engine**: Projects act as the universal execution container. Structural layers (Phases, Sprints, Milestones) are completely modular and toggled via configuration, with no hardcoded methodology enums.
4. **Timezone Standardization**: All shifts, lateness math, missed log calculations, leave year transitions, and cron schedules strictly align to **Pakistan Standard Time (PKT, Asia/Karachi, UTC+5)**.
5. **Multi-Role Collaboration & Governance**: Tailored experiences for Administrators, HR / Operational Managers (`hr_manager`), Project Managers (`project_manager`), Internal Engineers (`employee`), External Client Members (`client`, `client member`), and Platform Super Super Admins (`Master_SSA`, `Provisioning_SSA`, `Support_SSA`) with strict Row Level Security (RLS) isolation.
6. **Multi-Tenant Architecture**: Strict workspace-level isolation using `tenant_id` foreign keys and `AS RESTRICTIVE` PostgreSQL RLS policies evaluated via `current_tenant_id()`.

---

## 2. Technology Stack & Runtime Architecture

| Layer | Technologies & Libraries |
|---|---|
| **Framework & Core** | React 18 (`react`, `react-dom`), TypeScript 5.8+, Vite 5.4+ (SWC compiler) |
| **Styling & Design System** | Tailwind CSS 3.4+, PostCSS, `tailwindcss-animate`, `class-variance-authority`, `tailwind-merge`, `clsx` |
| **Component Primitives** | Radix UI primitives (`@radix-ui/*`), Shadcn UI structure, Lucide React icons (`lucide-react`) |
| **Data Fetching & State** | TanStack React Query v5 (`@tanstack/react-query`), React Context (`AuthContext`) |
| **Backend & Database** | Supabase (`@supabase/supabase-js` v2.103+), PostgreSQL 14+, `pg_cron`, Row Level Security |
| **Form Handling & Validation** | React Hook Form (`react-hook-form` v7.61+), Zod (`zod` v3.25+), `@hookform/resolvers` |
| **Date & Time Utilities** | Date-fns (`date-fns` v3.6+), `@vvo/tzdb` |
| **Charts & Reporting** | Recharts (`recharts` v2.15+), HTML2Canvas (`html2canvas`), jsPDF (`jspdf`, `jspdf-autotable`) |
| **Feedback & Notifications** | Sonner toast (`sonner`), Radix Tooltip & Dialog primitives |
| **Testing & Quality** | Vitest (`vitest`), Playwright (`@playwright/test`), ESLint 9 |

---

## 3. Strict Non-Negotiable Architectural Principles

When writing or modifying code in this codebase, any future AI Agent **MUST** adhere to the following invariants:

### 1. The Kanban Board is READ-ONLY
- **Rule**: Never introduce drag-and-drop status advancement or direct inline status dropdowns on Kanban boards.
- **Reason**: The engine's core governance requires all task stage advances to be justified by an hour-attributed log, a system automation trigger, or an audited admin override.

### 2. Task Status Mutation Path
- **Rule**: Do not perform direct `supabase.from('tasks').update({ status_id })` from user-facing screens without executing through the validated pipeline.
- **Standard Flow**: Use `supabase.rpc('declare_stage_outcome', ...)` or submit a daily log with `declared_outcome_status_id`.
- **Admin Overrides**: Must insert an audit log entry in `audit_logs` specifying actor and justification.

### 3. Task Optimistic Concurrency Locking
- **Rule**: Every mutation to `tasks.status_id` or `tasks.assigned_to` must account for the `tasks.version` column.
- **Implementation**: Verify the task version before write. Stale writes must fail gracefully and prompt the user to refresh rather than silently overwriting concurrent changes.

### 4. PKT Timezone Consistency (UTC+5)
- **Rule**: Never use raw local browser timestamps (`new Date().toISOString()`) for business dates, deadlines, or lateness math.
- **Implementation**: Always use `getPKTDateString()`, `getPKTISOString()`, or `formatPKTTime()` from `@/hooks/useWorkSettings`. All daily logs, attendance records, and leave requests operate in PKT (`Asia/Karachi`).

### 5. Annual Leave Year Boundary
- **Rule**: Do not compute leave quotas based on the calendar year (Jan 1–Dec 31).
- **Implementation**: The company leave year strictly begins **June 1st** and concludes **May 31st** of the subsequent year (`getCurrentLeaveYear()` in `@/lib/utils.ts`).

### 6. Subtask Hierarchy Limits
- **Rule**: Subtask nesting depth is strictly **1**. Subtasks cannot have subtasks.
- **Rule**: Child tasks must belong to the exact same `project_id` as their parent task.
- **Rule**: Completing a parent task with `require_subtasks_done = true` must be blocked if any child subtask is not yet in the `done` category.

### 7. Soft Status Retirement
- **Rule**: Never delete a `workflow_statuses` row if tasks or transitions reference it.
- **Implementation**: Set `retired = true`. Exclude retired statuses from new task creation and transition selectors, but preserve them in historical cards, audit logs, and analytics.

### 8. Multi-Tenant Data Isolation & Platform SSA Separation
- **Rule**: All table queries and mutations must respect multi-tenant scoping via `tenant_id`.
- **Implementation**: Tables are secured via `AS RESTRICTIVE` policies backed by `public.current_tenant_id()`. Platform Super Super Admins operate strictly under the `/super-admin` route with secondary session OTP verification (`sessionStorage.getItem("ziel_ssa_otp_verified")`) and must never be inserted into tenant user tables or project memberships.

### 9. Approved Leave Work Blocker Invariant
- **Rule**: Employees with approved full-day leave cannot clock in or log daily work hours on those dates.
- **Implementation**: Enforced at the database engine level via `trg_prevent_clock_in_on_approved_leave` and `trg_prevent_daily_log_on_approved_leave` (raising error `P0001`). Frontend forms must pre-validate this condition using `leave_requests` and notify the user with friendly toasts rather than causing unhandled database exceptions. Hourly/half-day leaves (`hours IS NOT NULL`) permit clock-in for the remainder of the day.

### 10. Automated Task Completion Timestamp Synchronization
- **Rule**: Never manually set or overwrite `tasks.completed_at` with arbitrary client timestamps.
- **Implementation**: Managed entirely by `trg_sync_task_completed_at`. The database automatically sets `completed_at = NOW()` when a task enters a status with `category = 'done'` and resets `completed_at = NULL` if the task is moved back to an active state.

### 11. Task Log Restriction (`users.restrict_logs`)
- **Rule**: When an employee has `restrict_logs = true` (default), they are strictly prohibited from submitting logs against non-assigned or "Other" tasks.
- **Implementation**: The "Other" task selector is hidden/disabled in `LogSubmit.tsx` unless `restrict_logs = false`. For users allowed to log "Other", the backend RPC `create_task_for_other_log` automatically generates an in-progress task under the selected project.

### 12. Late Arrival Penalty & Audited Waiver Flow
- **Rule**: Late clock-ins past shift grace periods are automatically flagged with `is_late = true` and `minutes_late`.
- **Implementation**: Any waiver or excusal of a late arrival must be performed by authorized Admin/HR personnel via the `waive_late_attendance` RPC, requiring a mandatory justification stored in `attendance.late_waived_reason`.

---

## 4. Strict Code Quality & Component Standards

### 4.1 Component-Based Architecture & Reusability Mandate (STRICT)
All future development in this codebase **MUST** be strictly component-based and prioritize reusable components:

1. **Pages as Orchestrators Only**:
   - Page files (`src/pages/*.tsx`) must **never** be monoliths. A page file should solely orchestrate data hooks, layout containers, and subcomponents.
   - Target line count: **under 300 lines** per page. Hard maximum: **500 lines**.
   - Sub-views, tabs, modal forms, and complex sections must always be isolated into focused, reusable components.

2. **Mandatory Reuse of Existing Functionality (Single Source of Truth)**:
   - Before building any new UI element or functionality, you **MUST inspect existing components** in `src/components/ui/`, `src/components/`, and `src/hooks/`.
   - **Never rewrite or duplicate existing logic or UI inline**.
   - If a page requires:
     - **Status display**: Consume a shared `<StatusBadge />`, do not create ad-hoc local `statusBadge` functions.
     - **Page header / Search / Filters**: Consume shared `<PageHeader />` and `<SearchInput />` components.
     - **Initials / Avatars**: Use `getInitials()` from `@/lib/utils.ts` or a shared `<UserAvatar />`, never write inline string-splitting math.
     - **Toggles / Switches**: Use `@/components/ui/switch`, never write custom toggle switches (e.g. `UdToggle`).
     - **List rows / Table cards**: Consume `@/components/ui/data-row.tsx`.
     - **CSV Importers**: Standardize on a shared modal wrapper rather than reimplementing file reader tables.

3. **Component Extraction Requirement**:
   - If a visual pattern, modal, filter set, or card is used in **more than one place** (or is logically independent), it **MUST be extracted into a reusable component**.
   - Place generic UI elements in `src/components/ui/` or `src/components/shared/`.
   - Place domain-specific reusable components in `src/components/<domain>/` (e.g. `src/components/employees/`, `src/components/projects/`, `src/components/executive/`).

4. **Canonical Constants & Utilities**:
   - Never define static business lists (e.g., `DEPARTMENTS`, `ROLES`, `EMP_TYPES`, shift defaults) locally within a page or component.
   - Always export and import them from a single canonical constants source (`src/lib/constants.ts` or `src/types/`).

### 4.2 Monolith Prevention & Directory Separation
- Place page tabs in `src/components/<feature>/tabs/`.
- Place modals and dialogs in `src/components/<feature>/dialogs/`.
- Place slide-over panels in `src/components/<feature>/sheets/`.
- Extract data fetching, mutation state, and filter logic into custom hooks in `src/hooks/use<Feature>Data.ts`.

### 4.3 State Management & TanStack Query Rules
1. **Query Keys**: Use descriptive, array-based query keys with relevant dependencies:
   ```typescript
   // Correct
   queryKey: ["my-logs-range", user?.id, startDate, endDate]
   queryKey: ["project-tasks", projectId, sprintId, statusFilter]
   ```
2. **Invalidation**: Always invalidate queries upon mutation success:
   ```typescript
   queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] });
   ```
3. **No Redundant Local State**: Avoid duplicating query response data into local `useState` unless specifically editing a draft form.

### 4.4 Form Handling & Validation
- **React Hook Form + Zod**: All user input forms (employees, tasks, projects, clients, daily logs, settings) must define a strict Zod schema with user-friendly error messages.
- Always use `zodResolver(schema)` and bind errors to Shadcn UI `<FormMessage />` or input error states.

### 4.5 Notifications & User Feedback
- Use `sonner` (`toast.success`, `toast.error`, `toast.warning`, `toast.info`).
- Do not mix legacy alert methods or create conflicting modal stacks.

### 4.6 Continuous Documentation Maintenance Rule
As an AI agent working on this codebase, you must keep the `.docs` folder perfectly synchronized with the actual codebase.

Whenever you implement a new feature, alter business logic, change a database schema, or modify access roles:
1. You MUST proactively update the relevant sections in [`.docs/features-logic.md`](file:///d:/Ziel/Ziel%20Log%20System/ziel-whispers/.docs/features-logic.md) and [`.docs/database-schema.md`](file:///d:/Ziel/Ziel%20Log%20System/ziel-whispers/.docs/database-schema.md) in the same response/commit as your code changes.
2. Do not wait for the user to explicitly ask you to update the documentation.
3. Only update the documentation for structural, logical, or database changes. Do not update documentation for pure UI styling tweaks, typo fixes, or minor refactors that do not change system behavior.

### 4.7 Zero-Emoji Design Invariant (STRICT)
- **Mandatory Rule**: Do NOT use emojis anywhere in the system UI (headings, titles, dropdowns, buttons, toasts, tables, badges, cards, or sidebar menus).
- **Icons Standard**: Use clean, modern SVG vector icons from `lucide-react` exclusively.
- **Tone & Typography**: Maintain clean, professional, enterprise-grade typography. Never insert decorative Unicode pictograms, emoticons, or emojis.

---

## 5. File System & Directory Map

```
ziel-whispers/
├── .docs/                               # Complete System Documentation
│   ├── agents.md                        # Master AI Context & Engineering Rules (this file)
│   ├── features-logic.md                # Exhaustive business rules & data flows
│   └── database-schema.md               # 53 tables, columns, relations & RPC functions
├── src/
│   ├── components/                      # Modular UI Components
│   │   ├── admin/                       # Administrative dialogs & tables
│   │   ├── alerts/                      # Alerts center & early warning widgets
│   │   ├── analytics/                   # Workforce intelligence charts & workbench
│   │   ├── dashboard/                   # Summary metric cards & team widgets
│   │   ├── department/                  # Departmental performance & staffing tabs
│   │   ├── employee/                    # Individual employee profile sheets & tabs
│   │   ├── employees/                   # Employee directory tables & filter toolbars
│   │   ├── executive/                   # Executive leadership KPI widgets
│   │   ├── leave-admin/                 # Leave approval tabs & calendar views
│   │   ├── log-submit/                  # Daily log entry forms & draft history
│   │   ├── logs-admin/                  # Org-wide daily log oversight tables
│   │   ├── platform-admin/              # Multi-tenant SSA console & tenant cards
│   │   ├── project/                     # Project execution tabs, panels & kanban
│   │   ├── projects/                    # Project directory cards & filters
│   │   ├── reports/                     # CSV & PDF export report builders
│   │   ├── settings/                    # Tenant branding & system settings tabs
│   │   ├── skills/                      # Skill badges, matrices & evaluation modals
│   │   ├── team-lead/                   # Squad leadership metrics & allocations
│   │   ├── ui/                          # Radix / Shadcn reusable primitives
│   │   └── workflow/                    # Graph previews & status badges
│   ├── contexts/
│   │   └── AuthContext.tsx              # Auth state, tenant resolver & session heartbeat
│   ├── hooks/                           # Custom React Query & business logic hooks
│   │   ├── useAlertsEngine.ts           # Early warning anomaly detection
│   │   ├── useAnalyticsFilters.ts       # Shared date range & department filters
│   │   ├── useComplianceAndClientData.ts# Client health & policy compliance metrics
│   │   ├── useDepartmentAnalyticsData.ts# Departmental utilization & attrition data
│   │   ├── useEmployeeDashboardData.ts  # Employee self-service metrics hub
│   │   ├── useEmployeeProfileData.ts    # Employee profile state aggregator
│   │   ├── useExecutiveAnalyticsData.ts # Executive KPI & delivery trend queries
│   │   ├── useLeaveAdminData.ts         # Leave management state aggregator
│   │   ├── useLogSubmitData.ts          # Daily log submission orchestrator
│   │   ├── useProjectAndDeliveryData.ts # Delivery velocity & critical path queries
│   │   ├── useProjectDetailData.ts      # Project detail state & query hub
│   │   ├── useSkillMetricsData.ts       # Skill matrix & gap analysis queries
│   │   ├── useTaskCollaborators.ts      # Multi-contributor task attachment hook
│   │   ├── useTaskVersionCheck.ts       # Optimistic concurrency version check
│   │   ├── useTeamLeadData.ts           # Team lead dashboard data orchestrator
│   │   └── useWorkSettings.ts           # Shift times, PKT timezone & lateness math
│   ├── integrations/
│   │   └── supabase/                    # Supabase client singleton & types
│   │       ├── client.ts                # Initialized client singleton
│   │       └── types.ts                 # Database type interfaces
│   ├── layouts/
│   │   └── AppLayout.tsx                # Master app chrome (Sidebar, TopBar, Alerts)
│   ├── lib/                             # Core domain utilities & engines
│   │   ├── adminProjectNav.ts           # Admin project detail tab definitions
│   │   ├── alerts/                      # Rule-based threshold alerts engine
│   │   ├── analytics-filter-utils.ts    # Workforce analytics filter mappers
│   │   ├── attendance.ts                # Attendance session math & lateness logic
│   │   ├── clientTaskBuckets.ts         # Simplified client status buckets
│   │   ├── constants.ts                 # Single source of truth constants (ROLES, DEPARTMENTS)
│   │   ├── dependencies.ts              # Finish-to-start task dependency validator
│   │   ├── exportEngine.ts              # CSV export engine with PKT formatting
│   │   ├── exportWorkflowPdf.ts         # Workflow template PDF generation
│   │   ├── financialEngine.ts           # Project revenue, cost & burn rate calculators
│   │   ├── kpiTargetConfig.ts           # Enterprise KPI benchmarks & target definitions
│   │   ├── metrics.ts                   # Core engineering metrics & lead time algorithms
│   │   ├── notification-helpers.ts      # In-app notification dispatcher
│   │   ├── projectActivityFeed.ts       # Audit and status change feed serializer
│   │   ├── projectBurndown.ts           # Sprint velocity & burndown calculators
│   │   ├── projectRolesService.ts       # Project-defined roles API
│   │   ├── projectSettingsService.ts    # Project settings KV access layer
│   │   ├── spofEngine.ts                # Single Point of Failure talent risk analyzer
│   │   ├── taskComments.ts              # Task discussion thread service
│   │   ├── taskTypesService.ts          # Dynamic task classifications API
│   │   ├── tenantTheme.ts               # Dynamic CSS token injector for tenant branding
│   │   ├── utils.ts                     # Leave year, slugs, avatars, formatters
│   │   └── workflow.ts                  # Workflow transitions & permission resolver
│   ├── pages/                           # Top-level route views (38 Views)
│   │   ├── AlertsCenter.tsx             # Enterprise early warning and anomaly alerts
│   │   ├── AnalyticsWorkbench.tsx       # Interactive workforce analytics explorer
│   │   ├── Announcements.tsx            # Company-wide announcements broadcast
│   │   ├── AttendanceAdmin.tsx          # Org-wide attendance management & late waivers
│   │   ├── AuditLog.tsx                 # Centralized compliance & governance event log
│   │   ├── Clients.tsx                  # Client organizations & client member management
│   │   ├── Dashboard.tsx                # Daily employee / manager operational dashboard
│   │   ├── DepartmentDashboard.tsx      # Departmental headcount & performance overview
│   │   ├── EmployeeNew.tsx              # Employee onboarding form
│   │   ├── EmployeeProfile.tsx          # Comprehensive employee profile & records view
│   │   ├── Employees.tsx                # Employee directory & filter table
│   │   ├── ExecutiveDashboard.tsx       # C-Suite KPI metrics, utilization & trends
│   │   ├── FinancialsDashboard.tsx      # Project profitability, revenue & cost analysis
│   │   ├── KpiSettings.tsx              # Organizational KPI threshold configuration
│   │   ├── LeaveAdmin.tsx               # Leave request approvals & WFH management
│   │   ├── Login.tsx                    # User authentication login
│   │   ├── LogsAdmin.tsx                # Org-wide daily work log oversight & review
│   │   ├── LogSubmit.tsx                # Daily work log entry & outcome declaration
│   │   ├── MyAttendance.tsx             # Employee clock-in/out & personal calendar
│   │   ├── MyLeave.tsx                  # Employee leave requests & balance tracking
│   │   ├── MyLogs.tsx                   # Personal daily work log history & drafts
│   │   ├── MyProfile.tsx                # Current user profile & password management
│   │   ├── NotFound.tsx                 # 404 route fallback
│   │   ├── Notifications.tsx            # In-app notification inbox
│   │   ├── PhaseEditPage.tsx            # Project phase structure & milestone editor
│   │   ├── PlatformAdmin.tsx            # Multi-tenant root administration console
│   │   ├── PlatformAdminsPage.tsx       # Platform SSA credential management
│   │   ├── PlatformAnalyticsPage.tsx    # Multi-tenant platform telemetry & usage
│   │   ├── ProjectDetail.tsx            # Project execution dashboard & kanban board
│   │   ├── ProjectNew.tsx               # Project creation & configuration wizard
│   │   ├── Projects.tsx                 # Project directory & health index
│   │   ├── Reports.tsx                  # Workforce intelligence & exportable reports
│   │   ├── SetPassword.tsx              # Mandatory first-login password setter
│   │   ├── Settings.tsx                 # Tenant branding & global system settings
│   │   ├── SkillsStaffingDashboard.tsx  # Skill matrix, gap analysis & staffing planner
│   │   ├── SuperAdminLogin.tsx          # Isolated 2FA login for Super Super Admins
│   │   ├── TeamLeadDashboard.tsx        # Squad lead delivery & allocation dashboard
│   │   ├── TenantsPage.tsx              # Tenant provisioning & workspace lifecycle
│   │   └── WorkflowTemplates.tsx        # Workflow builder & transition state editor
│   ├── types/                           # Supplemental TypeScript interfaces
│   │   └── skills.ts                    # Skill metrics & proficiency definitions
│   └── utils/
│       └── logDateUtils.ts              # Log edit window & working day math
└── supabase/
    └── migrations/                      # PostgreSQL migrations, triggers & RLS policies
```

---

## 6. Master Technical Documentation Index

When you need deep architectural or schema specifications, refer directly to:
1. **Detailed Business Logic & Feature Workflows**:
   👉 See [`.docs/features-logic.md`](file:///d:/Ziel/Ziel%20Log%20System/ziel-whispers/.docs/features-logic.md)
   *Covers exact step-by-step algorithms, conditions, and validations for every module in the platform.*

2. **Database Schema & Relational Specifications**:
   👉 See [`.docs/database-schema.md`](file:///d:/Ziel/Ziel%20Log%20System/ziel-whispers/.docs/database-schema.md)
   *Covers all 53 database tables across 12 functional domains, columns, data types, check constraints, foreign keys, triggers, and RPC functions.*

3. **Codebase Maintainability & Component Audit**:
   👉 See [`CODEBASE_MAINTAINABILITY_AUDIT.md`](file:///d:/Ziel/Ziel%20Log%20System/ziel-whispers/CODEBASE_MAINTAINABILITY_AUDIT.md)
   *Identifies oversized files, technical debt, and recommended refactoring decompositions.*
