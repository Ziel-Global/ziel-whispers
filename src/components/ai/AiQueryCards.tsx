import { AiIcon } from "./AiIcon";
import { AiErrorCard } from "./AiErrorCard";
import { MOCK_DIRECTORY, MOCK_PROJECTS } from "./mockData";
import {
  canReadProject,
  canSeePrivate,
  canSeeWork,
  deniedRead,
  getSelfPerson,
  managedProject,
  sameText,
  visiblePeople,
  workForPerson,
} from "./mockAiEngine";
import { isAdminRole, isClientRoleAi, isManagerRole } from "./roleMapping";
import type { AiAnswer, AiDirectoryPerson, AiDraftAction, AiUserContext } from "./types";

interface AiQueryCardsProps {
  answer: AiAnswer;
  user: AiUserContext;
  executedRecords: AiDraftAction[];
  onChoosePerson: (personId: string, question: string, kind: string) => void;
  onSelectRecoveryPrompt: (prompt: string) => void;
}

function StatusPill({ status }: { status: string }) {
  const cls =
    status === "In progress"
      ? "progress"
      : status === "In review" || status === "Review"
      ? "review"
      : "todo";
  return <span className={`ziel-ai-query-status ${cls}`}>{status}</span>;
}

function PersonHeader({ person }: { person: AiDirectoryPerson }) {
  return (
    <div className="ziel-ai-query-person-header">
      <div className="ziel-ai-query-avatar">{person.initials}</div>
      <div>
        <b>{person.name}</b>
        <small>
          {person.role} · {person.department}
        </small>
      </div>
      <span className="ziel-ai-query-empid">{person.id}</span>
    </div>
  );
}

function QueryFooter({ source }: { source: string }) {
  return (
    <div className="ziel-ai-query-footer">
      <AiIcon name="shield" size="sm" />
      <span>{source} · Demo data</span>
      <span className="ziel-ai-readonly-label">Read-only</span>
    </div>
  );
}

export function AiQueryCards({
  answer,
  user,
  executedRecords,
  onChoosePerson,
  onSelectRecoveryPrompt,
}: AiQueryCardsProps) {
  if (answer.kind === "error") {
    return (
      <AiErrorCard
        error={answer.error}
        onSelectRecoveryPrompt={onSelectRecoveryPrompt}
      />
    );
  }

  const resolvePerson = (id: string): AiDirectoryPerson | undefined => {
    if (id === user.directoryId) return getSelfPerson(user);
    return MOCK_DIRECTORY.find((p) => p.id === id);
  };

  if (answer.kind === "account" || answer.kind === "projects") {
    const list = (answer.projects || []).filter((p) => canReadProject(user, p));
    return (
      <div className="ziel-ai-query-card" data-testid="ziel-ai-query-card">
        <div className="ziel-ai-query-heading">
          <b>
            {answer.kind === "account"
              ? "Signed-in account"
              : isClientRoleAi(user.role)
              ? "Shared projects"
              : "Assigned projects"}
          </b>
          <span>{user.role}</span>
        </div>
        <div className="ziel-ai-leave-body" style={{ gridTemplateColumns: "1fr" }}>
          <div>
            <b>
              {answer.kind === "account"
                ? user.name
                : `${list.length} project${list.length === 1 ? "" : "s"}`}
            </b>
            <p style={{ marginTop: 7, lineHeight: 1.8, color: "var(--ai-muted)" }}>
              {list.length ? list.join(" · ") : "No projects assigned"}
            </p>
          </div>
        </div>
        <QueryFooter source="Account permissions" />
      </div>
    );
  }

  // Re-verify read permissions on render (RBAC-05)
  if ("project" in answer && answer.project && !canReadProject(user, answer.project)) {
    return (
      <AiErrorCard
        error={deniedRead(user)}
        onSelectRecoveryPrompt={onSelectRecoveryPrompt}
      />
    );
  }

  if (isClientRoleAi(user.role) && answer.kind !== "project") {
    return (
      <AiErrorCard
        error={deniedRead(user)}
        onSelectRecoveryPrompt={onSelectRecoveryPrompt}
      />
    );
  }

  if (answer.kind === "metric") {
    if (!isAdminRole(user.role)) {
      return (
        <AiErrorCard
          error={deniedRead(user)}
          onSelectRecoveryPrompt={onSelectRecoveryPrompt}
        />
      );
    }
    return (
      <div className="ziel-ai-query-card" data-testid="ziel-ai-query-card">
        <div className="ziel-ai-metric-answer">
          <span>{answer.title}</span>
          <strong>{answer.value}</strong>
        </div>
        <QueryFooter source={answer.source} />
      </div>
    );
  }

  if (answer.kind === "project") {
    const project = MOCK_PROJECTS.find((p) => sameText(p.name, answer.project));
    if (!project) return null;
    return (
      <div className="ziel-ai-query-card" data-testid="ziel-ai-query-card">
        <div className="ziel-ai-query-heading">
          <b>{project.name}</b>
          <StatusPill status={project.status} />
        </div>
        <div className="ziel-ai-leave-body">
          <div className="ziel-ai-leave-highlight">
            <span>Delivery progress</span>
            <strong>{project.progress}%</strong>
            <div className="ziel-ai-leave-track">
              <i style={{ width: `${project.progress}%` }} />
            </div>
          </div>
          <div className="ziel-ai-leave-metrics">
            {!isClientRoleAi(user.role) && (
              <div>
                <span>Project manager</span>
                <b>{project.manager}</b>
              </div>
            )}
            <div>
              <span>Next milestone</span>
              <b>{project.milestone}</b>
            </div>
          </div>
        </div>
        <QueryFooter source="Project records" />
      </div>
    );
  }

  if (answer.kind === "team") {
    if (!isAdminRole(user.role) && !isManagerRole(user.role)) {
      return (
        <AiErrorCard
          error={deniedRead(user)}
          onSelectRecoveryPrompt={onSelectRecoveryPrompt}
        />
      );
    }
    const members = visiblePeople(user).filter((p) =>
      (p.projects || []).some((proj) => sameText(proj, answer.project))
    );
    return (
      <div className="ziel-ai-query-card" data-testid="ziel-ai-query-card">
        <div className="ziel-ai-query-heading">
          <b>{answer.project} team</b>
          <span>
            {members.length} team member{members.length === 1 ? "" : "s"}
          </span>
        </div>
        {members.map((p) => (
          <div key={p.id}>
            <PersonHeader person={p} />
          </div>
        ))}
        <QueryFooter source="Project team directory" />
      </div>
    );
  }

  // People-based queries: choice, leave, work, hours
  const people = ("people" in answer ? answer.people : [])
    .map(resolvePerson)
    .filter(Boolean) as AiDirectoryPerson[];

  const blockedPeople = people.some((p) =>
    answer.kind === "work" ? !canSeeWork(user, p) : !canSeePrivate(user, p)
  );
  if (blockedPeople) {
    return (
      <AiErrorCard
        error={deniedRead(user)}
        onSelectRecoveryPrompt={onSelectRecoveryPrompt}
      />
    );
  }

  if (answer.kind === "choice") {
    return (
      <div className="ziel-ai-query-card" data-testid="ziel-ai-choice-card">
        <div className="ziel-ai-query-heading">
          <b>Choose the employee</b>
          <span>Confirm identity</span>
        </div>
        {people.map((p) => (
          <button
            key={p.id}
            type="button"
            className="ziel-ai-query-choice"
            onClick={() => onChoosePerson(p.id, answer.question, answer.queryKind)}
          >
            <PersonHeader person={p} />
            <AiIcon name="chevron" size="sm" />
          </button>
        ))}
      </div>
    );
  }

  if (answer.kind === "leave") {
    return (
      <>
        {people.map((p) => {
          const l = p.leave;
          const remaining = l.annual - l.used;
          const afterPending = Math.max(0, remaining - l.pending);
          return (
            <div key={p.id} className="ziel-ai-query-card" data-testid="ziel-ai-leave-card">
              <PersonHeader person={p} />
              <div className="ziel-ai-leave-body">
                <div className="ziel-ai-leave-highlight">
                  <div>
                    <span>Annual leave remaining</span>
                    <strong>
                      {remaining} <small>days</small>
                    </strong>
                  </div>
                  <div className="ziel-ai-leave-track">
                    <i style={{ width: `${Math.min(100, (l.used / l.annual) * 100)}%` }} />
                  </div>
                  <div className="ziel-ai-leave-caption">
                    {l.used} of {l.annual} days used
                  </div>
                </div>
                <div className="ziel-ai-leave-metrics">
                  <div>
                    <span>Annual entitlement</span>
                    <b>{l.annual} days</b>
                  </div>
                  <div>
                    <span>Pending requests</span>
                    <b>{l.pending} days</b>
                  </div>
                  <div>
                    <span>After pending approval</span>
                    <b>{afterPending} days</b>
                  </div>
                  <div>
                    <span>Sick leave balance</span>
                    <b>{l.sick} days</b>
                  </div>
                </div>
              </div>
              <QueryFooter source={`Leave records · ${p.name}`} />
            </div>
          );
        })}
      </>
    );
  }

  if (answer.kind === "work") {
    return (
      <>
        {people.map((p) => {
          const rawWork = answer.snapshot?.[p.id] ?? workForPerson(user, p, executedRecords);
          const work = rawWork.filter(
            (t) =>
              !isManagerRole(user.role) ||
              p.id === user.directoryId ||
              managedProject(user, t.project)
          );
          const inProgress = work.filter((t) => t.status === "In progress").length;
          return (
            <div key={p.id} className="ziel-ai-query-card" data-testid="ziel-ai-work-card">
              <PersonHeader person={p} />
              <div className="ziel-ai-query-heading">
                <b>Assigned work</b>
                <span>
                  {work.length} task{work.length === 1 ? "" : "s"} · {inProgress} in progress
                </span>
              </div>
              <div className="ziel-ai-query-table-wrap">
                <table className="ziel-ai-query-table">
                  <thead>
                    <tr>
                      <th>Task / project</th>
                      <th>Status</th>
                      <th>Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {work.length > 0 ? (
                      work.map((t, i) => (
                        <tr key={`${t.task}-${i}`}>
                          <td>
                            <b>{t.task}</b>
                            <small>{t.project}</small>
                          </td>
                          <td>
                            <StatusPill status={t.status} />
                          </td>
                          <td>{t.due}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={3}>No assigned tasks in the demo data.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <QueryFooter source={`Task records · ${p.name}`} />
            </div>
          );
        })}
      </>
    );
  }

  if (answer.kind === "hours") {
    return (
      <>
        {people.map((p) => (
          <div key={p.id} className="ziel-ai-query-card" data-testid="ziel-ai-hours-card">
            <PersonHeader person={p} />
            <div className="ziel-ai-metric-answer">
              <span>Hours logged this week</span>
              <strong>{p.hours ?? 0} h</strong>
            </div>
            <QueryFooter source={`Work log records · ${p.name}`} />
          </div>
        ))}
      </>
    );
  }

  return null;
}
