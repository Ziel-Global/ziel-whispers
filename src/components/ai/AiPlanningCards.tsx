import { AiIcon } from "./AiIcon";
import { AiErrorCard } from "./AiErrorCard";
import { MOCK_DIRECTORY, MOCK_LEAVE_REQUESTS } from "./mockData";
import {
  canAnalysePerson,
  formatPlanningDate,
  leaveScopeFor,
  managedProject,
  planningPersonnelIssue,
} from "./mockAiEngine";
import { canAccessPlanning, isAdminRole, isManagerRole } from "./roleMapping";
import type { AiAnswer, AiIconName, AiUserContext } from "./types";

interface AiPlanningCardsProps {
  answer: Extract<
    AiAnswer,
    | { kind: "planningStaffing" }
    | { kind: "planningProductivity" }
    | { kind: "planningLeaveRequests" }
    | { kind: "planningLeaveImpact" }
  >;
  user: AiUserContext;
  onPrepareStaffingDrafts: (planId: string) => void;
  onSelectPrompt: (prompt: string) => void;
}

function getPerson(id: string) {
  return MOCK_DIRECTORY.find((p) => p.id === id);
}

function PlanHeader({
  iconName,
  title,
  subtitle,
  label,
}: {
  iconName: AiIconName;
  title: string;
  subtitle: string;
  label: string;
}) {
  return (
    <div className="ziel-ai-plan-head">
      <span className="ziel-ai-plan-mark">
        <AiIcon name={iconName} size="sm" />
      </span>
      <div>
        <b>{title}</b>
        <small>{subtitle}</small>
      </div>
      <span className="ziel-ai-plan-label">{label}</span>
    </div>
  );
}

function PlanMetric({
  label,
  value,
  note,
}: {
  label: string;
  value: string | number;
  note?: string;
}) {
  return (
    <div className="ziel-ai-plan-metric">
      <small>{label}</small>
      <strong>{value}</strong>
      {note && <span>{note}</span>}
    </div>
  );
}

function PlanPerson({ id, sub }: { id: string; sub?: string }) {
  const p = getPerson(id);
  if (!p) return null;
  return (
    <div className="ziel-ai-plan-person">
      <span className="ziel-ai-plan-avatar">{p.initials}</span>
      <div>
        <b>{p.name}</b>
        <small>{sub ?? p.role}</small>
      </div>
    </div>
  );
}

function PlanNote({ text }: { text: string }) {
  return (
    <div className="ziel-ai-plan-note">
      <AiIcon name="info" size="sm" />
      <span>{text}</span>
    </div>
  );
}

function PlanFooter({ text }: { text: string }) {
  return (
    <div className="ziel-ai-plan-footer">
      <AiIcon name="shield" size="sm" />
      <span>Illustrative data · {text}</span>
      <b>Advisory only</b>
    </div>
  );
}

export function AiPlanningCards({
  answer,
  user,
  onPrepareStaffingDrafts,
  onSelectPrompt,
}: AiPlanningCardsProps) {
  if (
    !canAccessPlanning(user.role) ||
    answer.actorId !== user.id ||
    (isManagerRole(user.role) && (!answer.project || !managedProject(user, answer.project)))
  ) {
    return (
      <AiErrorCard
        error={planningPersonnelIssue(user)}
        onSelectRecoveryPrompt={onSelectPrompt}
      />
    );
  }

  if (answer.kind === "planningStaffing") {
    const validChoices = answer.choices.filter((c) =>
      c.candidates.every((x) => canAnalysePerson(user, x.id, answer.project || ""))
    );
    if (validChoices.length !== answer.choices.length) {
      return (
        <AiErrorCard
          error={planningPersonnelIssue(user)}
          onSelectRecoveryPrompt={onSelectPrompt}
        />
      );
    }

    const recommended = validChoices
      .filter((c) => (c.candidates[0]?.free ?? -1) >= c.need)
      .map((c) => c.candidates[0]);
    const totalFree = recommended.reduce((n, c) => n + c.free, 0);

    return (
      <div className="ziel-ai-plan-card" data-testid="ziel-ai-staffing-card">
        <PlanHeader
          iconName="users"
          title="Recommended project team"
          subtitle={answer.project || "Project not specified"}
          label="Staffing plan"
        />
        <div className="ziel-ai-plan-body">
          <div className="ziel-ai-plan-metrics">
            <PlanMetric label="Workstreams" value={validChoices.length} note="Initial scope" />
            <PlanMetric
              label="Capacity covered"
              value={`${answer.covered}/${validChoices.length}`}
              note="Indicative"
            />
            <PlanMetric
              label="Net headroom"
              value={`${totalFree}h`}
              note="If pending leave approved"
            />
          </div>

          <div className="ziel-ai-plan-caption">
            <b>Next-week allocation</b>
            <span>{answer.window}</span>
          </div>

          {validChoices.map((c) => {
            const lead = c.candidates[0];
            const alts = c.candidates.slice(1);
            return (
              <div key={c.key} className="ziel-ai-plan-stream">
                <div className="ziel-ai-plan-stream-head">
                  <div>
                    <b>{c.role}</b>
                    <small>{c.task}</small>
                  </div>
                  <span>{c.need}h estimated</span>
                </div>

                {lead ? (
                  <>
                    <div className="ziel-ai-plan-recommend">
                      <PlanPerson id={lead.id} sub={lead.skill} />
                      <div className="ziel-ai-plan-rec-stat">
                        <strong>{lead.free}h</strong>
                        <small>headroom</small>
                      </div>
                      <span
                        className={`ziel-ai-plan-fit ${lead.free < c.need ? "warn" : ""}`}
                      >
                        {lead.free >= c.need ? "Suggested" : "Capacity gap"}
                      </span>
                    </div>

                    <div className="ziel-ai-plan-capacity">
                      <span>
                        <i
                          style={{
                            width: `${Math.min(100, (lead.booked / lead.capacity) * 100)}%`,
                          }}
                        />
                      </span>
                      <small>
                        {lead.booked} / {lead.capacity}h scheduled
                        {lead.reserve ? ` · ${lead.reserve}h pending leave` : ""} ·{" "}
                        {lead.onTime}% on time ({lead.done} completed)
                      </small>
                    </div>

                    {alts.length > 0 && (
                      <div className="ziel-ai-plan-alternates">
                        <small>Alternatives</small>
                        {alts.map((alt) => (
                          <div key={alt.id}>
                            <span>{getPerson(alt.id)?.name || alt.id}</span>
                            <b>{alt.free}h free</b>
                            <span>{alt.onTime}% on time</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="ziel-ai-plan-gap">
                    No matching profile in the permitted resource pool.
                  </div>
                )}
              </div>
            );
          })}

          <PlanNote text="Suggested using skills, recent on-time delivery and conservative unbooked headroom if pending leave is approved. Leave affects the schedule only, not employee performance. Confirm actual allocation, task complexity and availability." />

          <div className="ziel-ai-plan-actions">
            {answer.project && recommended.length > 0 && answer.planId ? (
              <button
                type="button"
                className="ziel-ai-plan-btn primary"
                onClick={() => onPrepareStaffingDrafts(answer.planId!)}
              >
                <span>
                  {isAdminRole(user.role) && !answer.existing
                    ? "Prepare project & staffing drafts"
                    : "Prepare task assignment drafts"}
                </span>
                <AiIcon name="arrow" size="sm" />
              </button>
            ) : answer.project ? (
              <button
                type="button"
                className="ziel-ai-plan-btn"
                onClick={() =>
                  onSelectPrompt(
                    `Recommend resources for 4 hours of QA testing on ${answer.project}.`
                  )
                }
              >
                <span>Refine staffing requirements</span>
                <AiIcon name="arrow" size="sm" />
              </button>
            ) : (
              <button
                type="button"
                className="ziel-ai-plan-btn"
                onClick={() => onSelectPrompt("Plan a new project called ")}
              >
                <span>Name the project and refine</span>
                <AiIcon name="arrow" size="sm" />
              </button>
            )}
          </div>
        </div>
        <PlanFooter text="Skills, allocation and delivery records" />
      </div>
    );
  }

  if (answer.kind === "planningProductivity") {
    if (answer.rows.some((x) => !canAnalysePerson(user, x.id, answer.project || ""))) {
      return (
        <AiErrorCard
          error={planningPersonnelIssue(user)}
          onSelectRecoveryPrompt={onSelectPrompt}
        />
      );
    }

    const completed = answer.rows.reduce((n, x) => n + x.done, 0);
    const onTime = answer.rows.reduce((n, x) => n + x.onTime, 0);
    const groups = [...new Set(answer.rows.map((x) => x.discipline))];
    const backend = answer.rows.filter((x) => x.discipline === "Backend engineering");
    const best =
      backend.length > 1
        ? backend.reduce((a, b) =>
            a.rate > b.rate || (a.rate === b.rate && a.done >= b.done) ? a : b
          )
        : null;

    return (
      <div className="ziel-ai-plan-card" data-testid="ziel-ai-productivity-card">
        <PlanHeader
          iconName="chart"
          title="Delivery performance comparison"
          subtitle={answer.scope}
          label="Last 4 weeks"
        />
        <div className="ziel-ai-plan-body">
          <div className="ziel-ai-plan-metrics">
            <PlanMetric label="Completed" value={completed} note="Sample tasks" />
            <PlanMetric
              label="On-time delivery"
              value={completed ? `${Math.round((onTime / completed) * 100)}%` : "—"}
              note="Weighted by tasks"
            />
            <PlanMetric
              label="People"
              value={answer.rows.length}
              note="In permitted scope"
            />
          </div>

          <div className="ziel-ai-plan-caption">
            <b>Delivery window</b>
            <span>{answer.window}</span>
          </div>

          {groups.map((disc) => {
            const rs = answer.rows.filter((x) => x.discipline === disc);
            return (
              <div key={disc} style={{ display: "grid", gap: 7 }}>
                <div className="ziel-ai-plan-caption">
                  <b>{disc}</b>
                  <span>
                    {rs.length} comparable profile{rs.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="ziel-ai-plan-table-wrap">
                  <table className="ziel-ai-plan-table">
                    <thead>
                      <tr>
                        <th>Team member</th>
                        <th>Completed</th>
                        <th>On time</th>
                        <th>Reopened</th>
                        <th>Free next wk</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rs.map((x) => (
                        <tr key={x.id}>
                          <td>
                            <PlanPerson id={x.id} sub="" />
                          </td>
                          <td>
                            <b>{x.done}</b>
                          </td>
                          <td>
                            <div className="ziel-ai-plan-minibar">
                              <b>{x.rate}%</b>
                              <span>
                                <i style={{ width: `${x.rate}%` }} />
                              </span>
                            </div>
                            <small>
                              {x.onTime}/{x.done}
                            </small>
                          </td>
                          <td>{x.reopened}</td>
                          <td>{x.available}h</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}

          {best && (
            <PlanNote
              text={`${getPerson(best.id)?.name || best.id} has the highest on-time completion rate among the displayed backend profiles (${best.onTime}/${best.done} tasks). This is one indicator, not an overall productivity score.`}
            />
          )}

          <PlanNote text="Task counts do not measure effort or overall employee performance. Compare similar roles and verify complexity and quality. Free hours are estimated headroom if pending leave is approved, shown separately from delivery measures. No automatic employee ranking or leave decision." />
        </div>
        <PlanFooter text="Completed tasks, on-time delivery, reopened tasks" />
      </div>
    );
  }

  if (answer.kind === "planningLeaveRequests") {
    const requests = MOCK_LEAVE_REQUESTS.filter(
      (r) =>
        answer.requestIds.includes(r.id) &&
        leaveScopeFor(user, r, answer.project || "").length > 0
    );

    return (
      <div className="ziel-ai-plan-card" data-testid="ziel-ai-leave-requests-card">
        <PlanHeader
          iconName="calendar"
          title="Pending leave requests"
          subtitle={answer.project || "Permitted projects"}
          label={`${requests.length} pending`}
        />
        <div className="ziel-ai-plan-body">
          {requests.map((r) => (
            <div key={r.id} className="ziel-ai-plan-request">
              <PlanPerson
                id={r.person}
                sub={`${r.id} · ${r.days} working day${r.days === 1 ? "" : "s"}`}
              />
              <div style={{ flex: 1, minWidth: 120 }}>
                <b style={{ display: "block", fontSize: 10.5 }}>
                  {formatPlanningDate(r.from)} – {formatPlanningDate(r.to)}
                </b>
                <small style={{ color: "var(--ai-brand-dark)", fontSize: 10 }}>
                  Pending review
                </small>
              </div>
              <button
                type="button"
                className="ziel-ai-plan-btn primary"
                onClick={() =>
                  onSelectPrompt(
                    `What impact will leave request ${r.id} have${
                      answer.project ? ` on ${answer.project}` : ""
                    }?`
                  )
                }
              >
                <span>Assess impact</span>
                <AiIcon name="arrow" size="sm" />
              </button>
            </div>
          ))}
          <PlanNote text="Only scheduling information is included. Leave reasons and medical or personal information are not shown." />
        </div>
        <PlanFooter text="Pending leave schedule" />
      </div>
    );
  }

  // planningLeaveImpact
  const req = MOCK_LEAVE_REQUESTS.find((r) => r.id === answer.requestId);
  const scope = req ? leaveScopeFor(user, req, answer.project || "") : [];
  if (!req || !scope.length || answer.scopes.some((p) => !scope.includes(p))) {
    return (
      <AiErrorCard
        error={planningPersonnelIssue(user)}
        onSelectRecoveryPrompt={onSelectPrompt}
      />
    );
  }

  const atRisk = answer.tasks.filter((t) => t.during).length;
  const effort = answer.tasks.reduce((sum, t) => sum + (t.effort || 0), 0);
  const cover = answer.cover.filter(
    (c) => canAnalysePerson(user, c.id, answer.project || "") || isAdminRole(user.role)
  );
  const personName = getPerson(answer.person)?.name || "Employee";

  return (
    <div className="ziel-ai-plan-card" data-testid="ziel-ai-leave-impact-card">
      <PlanHeader
        iconName="calendar"
        title="Leave impact assessment"
        subtitle={`${req.id} · ${req.status}`}
        label="Schedule risk"
      />
      <div className="ziel-ai-plan-body">
        <div className="ziel-ai-plan-leave-person">
          <PlanPerson
            id={answer.person}
            sub={`${formatPlanningDate(req.from)} – ${formatPlanningDate(req.to)}`}
          />
          <span className="ziel-ai-plan-fit neutral">{req.days} working days</span>
        </div>

        <div className="ziel-ai-plan-metrics">
          <PlanMetric
            label="Capacity affected"
            value={`${answer.lost}h`}
            note="Scoped planned allocation"
          />
          <PlanMetric
            label="Tasks due during"
            value={atRisk}
            note="Review handover"
          />
          <PlanMetric
            label="Effort to review"
            value={`${effort}h`}
            note="Affected tasks estimate"
          />
        </div>

        <div className="ziel-ai-plan-caption">
          <b>Deliverables to review</b>
          <span>During or within 2 days after leave</span>
        </div>

        {answer.tasks.length > 0 ? (
          <div className="ziel-ai-plan-table-wrap">
            <table className="ziel-ai-plan-table">
              <thead>
                <tr>
                  <th>Deliverable</th>
                  <th>Due</th>
                  <th>Est.</th>
                  <th>Risk</th>
                </tr>
              </thead>
              <tbody>
                {answer.tasks.map((t, i) => (
                  <tr key={`${t.task}-${i}`}>
                    <td>
                      <b>{t.task}</b>
                      <small>{t.project}</small>
                    </td>
                    <td>{t.due}</td>
                    <td>{t.effort === null ? "—" : `${t.effort}h`}</td>
                    <td>
                      <span
                        className={`ziel-ai-plan-fit ${t.during ? "warn" : "neutral"}`}
                      >
                        {t.risk}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ziel-ai-plan-gap">
            No matching near-term deliverables in the permitted projects.
          </div>
        )}

        <div className="ziel-ai-plan-caption">
          <b>Milestone exposure</b>
        </div>
        {answer.milestones.map((m) => (
          <div key={m.name} className="ziel-ai-plan-milestone">
            <b>{m.name}</b>
            <span>{m.due}</span>
            <span
              className={`ziel-ai-plan-fit ${
                m.risk === "Milestone during leave" ? "warn" : "neutral"
              }`}
            >
              {m.risk}
            </span>
          </div>
        ))}

        <div className="ziel-ai-plan-caption">
          <b>Coverage options</b>
          <span>Skill-matched availability</span>
        </div>
        {cover.length > 0 ? (
          cover.map((c) => (
            <div key={c.id} className="ziel-ai-plan-cover">
              <PlanPerson
                id={c.id}
                sub={
                  c.existing
                    ? "Already on affected project"
                    : "Outside project · approval required"
                }
              />
              <strong style={{ fontSize: 11, whiteSpace: "nowrap" }}>
                {c.free}h free
              </strong>
            </div>
          ))
        ) : (
          <div className="ziel-ai-plan-gap">
            No same-discipline substitute within your current project scope. Coordinate
            with an authorised resource manager for cross-project cover.
          </div>
        )}

        <div className="ziel-ai-plan-next">
          <b>Suggested contingency</b>
          <ol>
            <li>Confirm handover ownership before the leave starts.</li>
            <li>Review critical deliverables and agree revised dates or cover.</li>
            <li>
              Validate the capacity estimate with the team; retain the manager’s normal
              leave approval workflow.
            </li>
          </ol>
        </div>

        <PlanNote text="The estimate uses scheduled project hours overlapping the pending leave and near-term task due dates. It is not a judgement on the employee or a recommendation to reject leave." />

        <div className="ziel-ai-plan-actions">
          <button
            type="button"
            className="ziel-ai-plan-btn"
            onClick={() => onSelectPrompt(`What is ${personName} working on?`)}
          >
            <span>Review current assignments</span>
            <AiIcon name="arrow" size="sm" />
          </button>
          <button
            type="button"
            className="ziel-ai-plan-btn primary"
            onClick={() =>
              onSelectPrompt(
                `For ${answer.scopes[0]}, create a task called Prepare delivery handover checklist before ${formatPlanningDate(req.from)}.`
              )
            }
          >
            <span>Draft handover task</span>
            <AiIcon name="arrow" size="sm" />
          </button>
        </div>
      </div>
      <PlanFooter text="Leave schedule, project allocation, task due dates" />
    </div>
  );
}
