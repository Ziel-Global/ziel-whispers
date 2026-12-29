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
6. **Multi-Tenant Architecture**: Strict workspace-level isolation using `tenant_id` foreign keys and `AS RESTRICTIVE` PostgreSQL RLS policies evaluated via `current_tenant_id()`, with Platform SSA-controlled feature modes (`all` vs. `attendance_only`) and language toggles (`arabic_enabled`, `french_enabled`).
7. **Multi-Language & Multilingual User Content**: Full UI localization (English, Arabic RTL, French) powered by `i18next` across 17 namespaces, plus a future-proof `JSONB` `translations` architecture with dual-language `<LocalizedInput>` / `<LocalizedTextarea>` inputs for all user-entered database content.

---

## 2. Technology Stack & Runtime Architecture

| Layer | Technologies & Libraries |
|---|---|
| **Framework & Core** | React 18 (`react`, `react-dom`), TypeScript 5.8+, Vite 5.4+ (SWC compiler) |
| **Styling & Design System** | Tailwind CSS 3.4+, PostCSS, `tailwindcss-animate`, `class-variance-authority`, `tailwind-merge`, `clsx` |
| **Component Primitives** | Radix UI primitives (`@radix-ui/*`), Shadcn UI structure, Lucide React icons (`lucide-react`) |
| **Data Fetching & State** | TanStack React Query v5 (`@tanstack/react-query`), React Context (`AuthContext`, `LanguageContext`) |
| **Internationalization (i18n)** | `i18next` v27+, `react-i18next` v18+, `@radix-ui/react-direction` (RTL/LTR), `date-fns/locale` (`ar`, `fr`) |
| **Backend & Database** | Domain-grouped Supabase Edge Functions (Deno + Hono under `/api/api-*`), PostgreSQL 14+, `pg_cron`, Double-Lock PostgREST Guard + Row Level Security |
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
- **Rule**: Do not update `tasks.status_id` directly without going through the validated workflow pipeline.
- **Standard Flow**: Use `workflowsApi.declareStageOutcome(...)` / `workflowsApi.changeTaskStatus(...)` (backed by `declare_stage_outcome` RPC inside `api-workflows`) or submit a daily log with `declared_outcome_status_id` via `logsApi`.
- **Admin Overrides**: Must insert an audit log entry in `audit_logs` specifying actor and justification.

### 2b. Zero Direct Database Queries from Frontend (Double-Lock REST API Boundary)
- **Rule**: Never import `@supabase/supabase-js` or call PostgREST (`/rest/v1/*`) directly from browser code.
- **Implementation**: All browser requests must flow exclusively through the typed REST SDK in `src/lib/api/` -> `/api/api-*` (proxied to the 14 domain-grouped Hono Edge Functions in `supabase/functions/api-*`). Every Edge Function validates the caller's Bearer JWT (`_shared/auth.ts`), executes queries via `createCallerClient(accessToken)` (preserving all 211 PostgreSQL RLS policies), and attaches the Vault-matched `x-internal-api-secret` header (from Supabase Edge Function Secrets — never `.env` or source code).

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

### 12. Late Arrival Tracking & Automated Leave Deductions
- **Rule**: Clock-ins exceeding effective shift start + grace period are flagged with `is_late = true` and `minutes_late` equal to total minutes from effective shift start to clock-in (grace period included).
- **Late Deductions**: Optional per-tenant switch (`late_deduction_periods`). When enabled, cumulative counted late minutes (excluding waived rows in `late_waivers`) reaching a full working day (`get_tenant_working_day_minutes`) automatically record a `late_deductions` row. Recounting is strictly idempotent; waivers and corrections auto-restore days, while manual reversals keep minutes consumed.

### 13. Platform-Managed Multi-Language Support (Arabic RTL & French)
- **Rule**: Only Platform Super Super Admins (`platform_role()`) can toggle `tenants.arabic_enabled` and `tenants.french_enabled` via `TenantDetailPage.tsx` (`set_tenant_arabic_enabled` / `set_tenant_french_enabled` RPCs). Tenants cannot toggle language availability themselves.
- **Rule**: Both toggles are independent (default `false`), and the TopBar dropdown language switcher (`TopBar.tsx`, `EmployeePortalTopBar.tsx`) is hidden on `/login` and `/super-admin/*`. Arabic sets `dir="rtl"` with Eastern Arabic numerals; French and English keep `dir="ltr"`.

### 14. Future-Proof Multilingual User-Generated Content
- **Rule**: Never hardcode frontend translation maps for user-entered database values (e.g., departments, projects, tasks, announcements, holidays, custom statuses). Static UI labels, system notifications (`notificationTranslator.ts`), and system errors (`errorTranslator.ts`) remain translated by the system.
- **Implementation**: Use `<LocalizedInput>` / `<LocalizedTextarea>` (`src/components/ui/localized-field.tsx`) and `src/lib/localizedContent.ts` (`validateLocalizedField`, `buildTranslationsPayload`, `getLocalizedText`). Under Option A, English UI shows English-only inputs; any active non-English language shows English + active-language inputs and requires both to be filled (or both left empty for optional fields). Translations are stored in `translations JSONB` (`{"<field>": {"ar": "...", "fr": "..."}}`), automatically scaling to any future language added to `LANGUAGE_REGISTRY`.

### 15. Tenant Feature Modes (`all` vs. `attendance_only`)
- **Rule**: Platform SSAs control tenant module visibility via `tenants.feature_mode` (`set_tenant_feature_mode` RPC). All navigation, routes, and reports must check `useTenantFeatures()` (`src/lib/tenantFeatures.ts`) rather than assuming full-suite access.

### 16. Dynamic Tenant Departments
- **Rule**: Do not hardcode static department lists in forms or settings. Tenant departments are stored dynamically in `public.departments` and consumed via `useDepartments()` / `useFilterDepartments()` (`src/hooks/useDepartments.ts`), with localized display via `getDepartmentLabel()`.

### 17. Task Based Logs & Manual Logged Hours (`users.task_timer_enabled`)
- **Rule**: Live task timers (`task_timer_sessions`) and logging mode toggles are strictly restricted to `employee`, `project_manager`, and `hr_manager` roles — `admin`, `client`, `client member`, and Platform SSAs are excluded at both UI and PostgreSQL RLS/RPC levels.
- **Mutually Exclusive Per-User Modes**: Admins switch users in **Employee / Manager Detail → Access Controls** between **Task Based Logs** (`task_timer_enabled = true`, default) and **Manual Logged Hours** (`task_timer_enabled = false`). Disabling Task Based Logs auto-pauses running timers and hides unlogged sessions; `Require Assigned Tasks` (`restrict_logs`) is hidden/forced ON in Task Based mode and configurable only in Manual mode. **Miscellaneous** is removed from all log creation/edit forms across both modes.
- **Single-Task, Server-Locked & Pending-Log Governance**: Only **one active or pending-log task timer** is allowed per user (`uq_task_timer_single_active_per_user`). Controls are `Start`, `Pause`, `Resume`, and `Finish` (no `"Submit Log"` button). Clicking `Pause` or `Finish` (while running) auto-redirects to `/logs/submit` with locked (non-editable) Duration (nearest 1 minute, `1m` floor, enforced server-side in `mark_task_timer_session_logged` and `trg_lock_timer_linked_draft_fields`), Project, Task, and Date. Until the pending log entry is added, `Resume`, `Finish`, and starting/resuming any other task are blocked (`PendingLogRequiredDialog`). Direct manual entry on `/logs/submit` is blocked in Task Based mode, and deleting an unsubmitted timer-linked draft restores the pending timer session (`trg_restore_task_timer_on_draft_delete`).

### 18. Domain-Grouped REST API Layer & Double-Lock Security (In Progress — Phases 0–2 & Chunks 3A–3C Complete)
- **Rule**: All migrated domains must communicate strictly through the frontend REST SDK (`src/lib/api/*`) targeting `/api/<domain>/*` (proxied to Hono-powered Supabase Edge Functions in `supabase/functions/api-*`), never direct `supabase.from(...)` / `supabase.rpc(...)` / `supabase.storage` calls.
- **Double-Lock Architecture**: Edge Functions execute queries with the caller's JWT (`createCallerClient`) so all PostgreSQL RLS policies remain active, while attaching an internal header (`x-internal-api-secret` read exclusively from Supabase Secrets—never `.env` or source code) verified by `public.enforce_internal_api_secret()` via Supabase Vault once final lockdown (Phase 6) is enabled.
- **No Hardcoded Secrets**: `.env` and `.env.example` must never contain backend secrets or service-role keys.
- **Completed Domains (Phases 1–2 & Chunks 3A–3C)**:
  - **Phase 1**: `api-auth` (login, SSO OTP, SSA 2FA, bootstrap `/me`, heartbeat, password update, logout), `api-storage` (authenticated image uploads & `/media/:bucket/*` proxy), `api-settings` (system settings, work context, branding, dynamic departments, audit logs), and `api-comms` (notifications with 30s polling replacing Realtime, announcements).
  - **Phase 2**: `api-logs` (daily logs, drafts, submission, task timers, admin log review/rules, missing-log check, Team Activity), `api-attendance` (clock in/out, monthly calendar, admin attendance corrections, auto-clockout acks, late deductions & waivers), and `api-leaves` (leave & WFH requests/approvals, daily capacity limits, company holidays, leave balances, bulk remote access).
  - **Chunk 3A**: `api-workflows` (workflow templates, stages/ordering, transition rules, task stage moves, dependencies, quick task create & optimistic version-checked updates).
  - **Chunk 3B**: `api-clients` (clients directory CRUD/archive/bulk-delete, project client action items & completion/blocker cascade, portal messages, and action-item chat with 10s polling replacing Realtime).
  - **Chunk 3C**: `api-projects` (projects directory & CRUD/CSV import, phases & sprints, project members/roles/KV settings, schedule/timeline data & comment counts).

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
   - Never define static business lists (e.g., `ROLES`, `EMP_TYPES`, shift defaults) locally within a page or component.
   - Always export and import them from a single canonical constants source (`src/lib/constants.ts` or `src/types/`). Note: **Departments** are dynamic per-tenant records in `public.departments` consumed via `useDepartments()`.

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

### 4.6 Continuous Documentation Maintenance Rule (MANDATORY AFTER EVERY TASK)
As an AI agent working on this codebase, you **MUST** keep all `.md` documentation files (`.docs/agents.md`, `.docs/features-logic.md`, `.docs/database-schema.md`, and `README.md` when applicable) 100% synchronized with the actual codebase after **every** completed task.

1. **New Features (Additions)**: Whenever a new feature, module, role rule, invariant, table, column, trigger, or RPC is implemented and completed, you **MUST** immediately add it to all relevant `.md` files in the same response/commit.
2. **Modifications**: Whenever an existing feature, business rule, architecture pattern, directory structure, or database schema is changed, you **MUST** update all affected sections across every relevant `.md` file to match the new behavior.
3. **Reverts & Removals**: Whenever a feature, setting, route, file, table, column, trigger, or RPC is **reverted or removed**, you **MUST** immediately revert or remove its corresponding entries from all `.md` files so that no stale, deprecated, or deleted behavior remains documented.
4. **Completion Gate**: Do not wait for the user to ask you to update documentation. A task is **not complete** until all affected `.md` files accurately reflect the final state of the codebase.
5. **Scope**: Apply this rule to all functional, structural, behavioral, architectural, or database changes (purely cosmetic styling tweaks, typo fixes, or behavior-preserving internal refactors do not require documentation changes unless file paths or component structure change).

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
│   └── database-schema.md               # 57 tables, columns, relations & RPC functions
├── src/
│   ├── components/                      # Modular UI Components
│   │   ├── admin/                       # Administrative dialogs & tables
│   │   ├── alerts/                      # Alerts center & early warning widgets
│   │   ├── announcements/               # Announcement detail & rich-text form drawers
│   │   ├── audit/                       # Audit event detail slide-over drawer
│   │   ├── analytics/                   # Workforce intelligence charts & workbench
│   │   ├── dashboard/                   # Summary metric cards & team widgets
│   │   ├── department/                  # Departmental performance & staffing tabs
│   │   ├── employee/                    # Individual employee profile sheets & tabs
│   │   ├── employees/                   # Employee directory tables & filter toolbars
│   │   ├── executive/                   # Executive leadership KPI widgets
│   │   ├── leave-admin/                 # Leave approval tabs & calendar views
│   │   ├── log-submit/                  # Daily log entry forms & draft history
│   │   ├── logs-admin/                  # Org-wide daily log oversight tables
│   │   ├── platform-admin/              # Multi-tenant SSA console, tenant cards & feature toggles
│   │   ├── portal/                      # Dedicated Employee Portal top bar, profile & views
│   │   ├── project/                     # Project execution tabs, panels & kanban
│   │   ├── projects/                    # Project directory cards & filters
│   │   ├── reports/                     # CSV & PDF export report builders
│   │   ├── settings/                    # Tenant branding, departments & system settings tabs
│   │   ├── shared/                      # Reusable Ziel One charts, data table & allocation heatmap
│   │   ├── skills/                      # Skill badges, matrices & evaluation modals
│   │   ├── task-timer/                  # TaskTimerControl, ActiveTimersPopover, PendingLogRequiredDialog & TimerPrefillBanner
│   │   ├── team-activity/               # Team Activity workspace, tabs, drawers & dedicated CSS
│   │   ├── team-lead/                   # Squad leadership metrics & allocations
│   │   ├── ui/                          # Radix / Shadcn primitives & LocalizedInput/Textarea
│   │   └── workflow/                    # Graph previews & status badges
│   ├── contexts/
│   │   ├── AuthContext.tsx              # Auth state, tenant resolver & session heartbeat
│   │   └── LanguageContext.tsx          # Active language, availableLanguages & RTL/LTR provider
│   ├── i18n/                            # i18next config & 17 namespaces × (en, ar, fr)
│   │   ├── index.ts                     # SupportedLanguage ("en" | "ar" | "fr") & resources
│   │   └── locales/{en,ar,fr}/*.json    # Localized UI strings (17 namespaces per language)
│   ├── hooks/                           # Custom React Query & business logic hooks
│   │   ├── useAlertsEngine.ts           # Early warning anomaly detection
│   │   ├── useAnalyticsFilters.ts       # Shared date range & department filters
│   │   ├── useComplianceAndClientData.ts# Client health & policy compliance metrics
│   │   ├── useDepartmentAnalyticsData.ts# Departmental utilization & attrition data
│   │   ├── useDepartments.ts            # Dynamic per-tenant departments & localized labels
│   │   ├── useEmployeeDashboardData.ts  # Employee self-service metrics hub
│   │   ├── useEmployeeProfileData.ts    # Employee profile state aggregator
│   │   ├── useExecutiveAnalyticsData.ts # Executive KPI & delivery trend queries
│   │   ├── useLeaveAdminData.ts         # Leave management state aggregator
│   │   ├── useLogSubmitData.ts          # Daily log submission orchestrator
│   │   ├── useProjectAndDeliveryData.ts # Delivery velocity & critical path queries
│   │   ├── useProjectDetailData.ts      # Project detail state & query hub
│   │   ├── useSkillMetricsData.ts       # Skill matrix & gap analysis queries
│   │   ├── useTaskCollaborators.ts      # Multi-contributor task attachment hook
│   │   ├── useTaskTimers.ts             # Server-anchored parallel task timer hook & RPC mutations
│   │   ├── useTaskVersionCheck.ts       # Optimistic concurrency version check
│   │   ├── useTeamActivityData.ts       # Team Activity data aggregator (timers + submitted logs)
│   │   ├── useTeamLeadData.ts           # Team lead dashboard data orchestrator
│   │   └── useWorkSettings.ts           # Shift times, PKT timezone & lateness math
│   ├── integrations/
│   │   └── supabase/                    # Generated TypeScript DB types (no browser client — removed in Phase 6)
│   │       └── types.ts                 # Database type interfaces
│   ├── layouts/
│   │   └── AppLayout.tsx                # Master app chrome (Sidebar, TopBar, Alerts)
│   ├── lib/                             # Core domain utilities & engines
│   │   ├── adminProjectNav.ts           # Admin project detail tab definitions
│   │   ├── api/                         # Typed REST API client & domain SDK modules (Phase 0/1+)
│   │   │   ├── client.ts                # Central fetch wrapper, token refresh & ApiError normalization
│   │   │   ├── auth.ts                  # Auth, SSO, SSA 2FA, session bootstrap & heartbeat API
│   │   │   ├── storage.ts               # Authenticated uploads & proxied media URLs
│   │   │   ├── settings.ts              # System settings, work context, branding, departments & audit logs
│   │   │   ├── comms.ts                 # Notifications (polling, dispatch & fanout), announcements & sidebar badges API
│   │   │   ├── logs.ts                  # Daily logs, drafts, task timers, logs admin & team activity API
│   │   │   ├── attendance.ts            # Clock in/out, admin attendance, auto-clockouts & late deductions API
│   │   │   ├── leaves.ts                # Leave & WFH requests, capacity, holidays & leave balances API
│   │   │   ├── workflows.ts             # Workflow templates, stages, transitions, dependencies & task stage moves API
│   │   │   ├── clients.ts               # Clients directory, action items, action-item chat & portal messages API
│   │   │   ├── projects.ts              # Projects directory, phases/sprints, members/roles, settings KV & schedule API
│   │   │   ├── tasks.ts                 # Project detail hub, tasks CRUD, parent/subtasks, blockers, comments, deps, collaborators & automations API
│   │   │   ├── employees.ts             # Employee directory, onboarding/invites, self-profile, access controls & lifecycle management API
│   │   │   ├── analytics.ts             # Skills/staffing, operational & executive dashboards, alerts, financials & reporting API
│   │   │   └── platform.ts              # Multi-tenant SSA console: tenant provisioning, feature/language toggles, audit logs & SSA roles API
│   │   ├── alerts/                      # Rule-based threshold alerts engine
│   │   ├── analytics-filter-utils.ts    # Workforce analytics filter mappers
│   │   ├── attendance.ts                # Attendance session math & lateness logic
│   │   ├── clientTaskBuckets.ts         # Simplified client status buckets
│   │   ├── constants.ts                 # Single source of truth constants (ROLES, DEPARTMENTS)
│   │   ├── dependencies.ts              # Finish-to-start task dependency validator
│   │   ├── errorTranslator.ts           # Automatic toast.error translation (AR / FR)
│   │   ├── exportEngine.ts              # CSV export engine with PKT formatting
│   │   ├── exportWorkflowPdf.ts         # Workflow template PDF generation
│   │   ├── financialEngine.ts           # Project revenue, cost & burn rate calculators
│   │   ├── formatters.ts                # Locale-aware numbers, percentages, hours & dates
│   │   ├── kpiTargetConfig.ts           # Enterprise KPI benchmarks & target definitions
│   │   ├── lateDeductions.ts            # Late-arrival leave deduction & waiver helpers
│   │   ├── localizedContent.ts          # JSONB translations reader, merger & dual validator
│   │   ├── metrics.ts                   # Core engineering metrics & lead time algorithms
│   │   ├── notification-helpers.ts      # In-app notification dispatcher
│   │   ├── notificationTranslator.ts    # System notification title/message translator (AR / FR)
│   │   ├── projectActivityFeed.ts       # Audit and status change feed serializer
│   │   ├── projectBurndown.ts           # Sprint velocity & burndown calculators
│   │   ├── projectRolesService.ts       # Project-defined roles API
│   │   ├── projectSettingsService.ts    # Project settings KV access layer
│   │   ├── spofEngine.ts                # Single Point of Failure talent risk analyzer
│   │   ├── taskComments.ts              # Task discussion thread service
│   │   ├── taskTimer.ts                 # Task Based Logs eligibility, state helpers, 1m-floor rounding & duration utils
│   │   ├── taskTypesService.ts          # Dynamic task classifications API
│   │   ├── tenantFeatures.ts            # Tenant feature mode & language capability resolver
│   │   ├── tenantTheme.ts               # Dynamic CSS token injector for tenant branding
│   │   ├── utils.ts                     # Leave year, slugs, avatars, formatters
│   │   ├── workflow.ts                  # Workflow transitions & permission resolver
│   │   └── workingDays.ts               # Custom working_days_of_week schedule helpers
│   ├── pages/                           # Top-level route views (38 Views)
│   ├── styles/
│   │   └── zielRedesign.css             # Shared scoped Ziel One redesign tokens & components (.zr-page)
│   │   ├── AlertsCenter.tsx             # Enterprise early warning and anomaly alerts
│   │   ├── AnalyticsWorkbench.tsx       # Interactive workforce analytics explorer
│   │   ├── Announcements.tsx            # Company-wide announcements broadcast
│   │   ├── AttendanceAdmin.tsx          # Org-wide attendance management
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
│   │   ├── TeamActivity.tsx             # Admin/PM task-linked Team Activity monitoring workspace
│   │   ├── TeamLeadDashboard.tsx        # Squad lead delivery & allocation dashboard
│   │   ├── TenantDetailPage.tsx         # SSA tenant inspection, feature/language toggles & audit logs
│   │   ├── TenantsPage.tsx              # Tenant provisioning & workspace lifecycle
│   │   └── WorkflowTemplates.tsx        # Workflow builder & transition state editor
│   ├── types/                           # Supplemental TypeScript interfaces
│   │   └── skills.ts                    # Skill metrics & proficiency definitions
│   └── utils/
│       └── logDateUtils.ts              # Log edit window & working day math
└── supabase/
    ├── functions/
    │   ├── _shared/                     # Shared Hono app factory, JWT auth middleware, RLS client & error sanitizer
    │   ├── api-auth/                    # REST API: login, SSO, SSA 2FA, /me bootstrap, heartbeat, logout
    │   ├── api-storage/                 # REST API: validated image uploads & public media proxy
    │   ├── api-settings/                # REST API: system settings, work context, branding, departments & audit logs
    │   ├── api-comms/                   # REST API: notifications, project fanout, announcements & sidebar badges
    │   ├── api-logs/                    # REST API: daily logs, drafts, task timers, logs admin & team activity
    │   ├── api-attendance/              # REST API: clock in/out, attendance admin, auto-clockouts & late deductions
    │   ├── api-leaves/                  # REST API: leaves, WFH, capacity limits, holidays & leave balances
    │   ├── api-workflows/               # REST API: workflow templates, stages, transitions, dependencies & stage moves
    │   ├── api-clients/                 # REST API: clients directory, action items, chat & portal messages
    │   ├── api-projects/                # REST API: projects CRUD, phases/sprints, members/roles, KV settings & schedule
    │   ├── api-tasks/                   # REST API: project detail hub, tasks CRUD, parent/subtasks, blockers, comments, deps, collaborators & automations
    │   ├── api-employees/               # REST API: employee directory, invites, self-profile, access controls & lifecycle management
    │   ├── api-analytics/               # REST API: skills/staffing, operational & executive dashboards, alerts, financials & reports
    │   └── api-platform/                # REST API: SSA multi-tenant console, provisioning, feature/language toggles & platform roles
    └── migrations/                      # PostgreSQL migrations, triggers, RLS policies & double-lock API guard
```

---

## 6. Master Technical Documentation Index

When you need deep architectural or schema specifications, refer directly to:
1. **Detailed Business Logic & Feature Workflows**:
   👉 See [`.docs/features-logic.md`](file:///d:/Ziel/Ziel%20Log%20System/ziel-whispers/.docs/features-logic.md)
   *Covers exact step-by-step algorithms, conditions, and validations for every module in the platform.*

2. **Database Schema & Relational Specifications**:
   👉 See [`.docs/database-schema.md`](file:///d:/Ziel/Ziel%20Log%20System/ziel-whispers/.docs/database-schema.md)
   *Covers all 57 database tables across 12 functional domains, columns, data types, check constraints, foreign keys, triggers, and RPC functions.*

3. **Codebase Maintainability & Component Audit**:
   👉 See [`CODEBASE_MAINTAINABILITY_AUDIT.md`](file:///d:/Ziel/Ziel%20Log%20System/ziel-whispers/CODEBASE_MAINTAINABILITY_AUDIT.md)
   *Identifies oversized files, technical debt, and recommended refactoring decompositions.*
