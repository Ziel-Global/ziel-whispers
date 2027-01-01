import { AiIcon } from "./AiIcon";
import {
  draftDetail,
  draftIssue,
  draftTitle,
  missingFields,
  pendingPeople,
  readyForReview,
  stateLabel,
  summarizeActionCounts,
} from "./mockAiEngine";
import type { AiDraftAction, AiUserContext } from "./types";

interface AiActionProposalCardProps {
  ids: number[];
  queue: AiDraftAction[];
  records: AiDraftAction[];
  user: AiUserContext;
  onFocusRecord: (recordId: number) => void;
}

export function AiActionProposalCard({
  ids,
  queue,
  records,
  user,
  onFocusRecord,
}: AiActionProposalCardProps) {
  const items = ids
    .map((id) => queue.find((a) => a.id === id) || records.find((a) => a.id === id))
    .filter(Boolean) as AiDraftAction[];

  if (!items.length) return null;

  const reviewedCount = items.filter((a) => a.reviewed).length;
  const allDone = items.every((a) => a.status === "executed");
  const allClosed = items.every((a) => a.status !== "draft");
  const nextDraftToReview =
    items.find((a) => a.status === "draft" && !a.reviewed) || items[0];

  return (
    <div className="ziel-ai-response-card" data-testid="ziel-ai-proposal-card">
      <div className="ziel-ai-response-card-header">
        <strong>
          {items.length} individual action{items.length === 1 ? "" : "s"}
        </strong>
        <span className={`ziel-ai-status-badge ${allDone ? "done" : ""}`}>
          {allDone
            ? "Executed (demo)"
            : allClosed
            ? "Plan closed"
            : `${reviewedCount} of ${items.length} reviewed`}
        </span>
      </div>

      <div className="ziel-ai-summary-strip">
        {summarizeActionCounts(items).map((summary, idx) => (
          <span key={idx}>{summary}</span>
        ))}
      </div>

      <div className="ziel-ai-action-rows">
        {items.map((a) => {
          const isDraft = a.status === "draft";
          const isReadyReviewed =
            a.reviewed && readyForReview(user, a, records);
          const hasMissingOrBlocked =
            Boolean(draftIssue(user, a, records)) ||
            missingFields(a).length > 0 ||
            pendingPeople(user, a).length > 0;
          const badgeClass =
            a.status === "executed" || isReadyReviewed
              ? "done"
              : hasMissingOrBlocked
              ? "missing"
              : "";

          return (
            <button
              key={a.id}
              type="button"
              className="ziel-ai-response-action"
              disabled={!isDraft}
              onClick={() => isDraft && onFocusRecord(a.id)}
            >
              <div className="ziel-ai-action-icon">
                <AiIcon name={a.ic} size="sm" />
              </div>
              <div className="ziel-ai-record-info">
                <b>{draftTitle(a)}</b>
                <small>
                  {a.type} · {draftDetail(user, a)}
                </small>
              </div>
              <span className={`ziel-ai-item-state ${badgeClass}`}>
                {stateLabel(user, a, records)}
              </span>
              <AiIcon name="chevron" size="sm" />
            </button>
          );
        })}
      </div>

      <div className="ziel-ai-response-card-footer">
        <span>
          {allClosed
            ? "Review history for completed changes"
            : "Each action must be reviewed separately"}
        </span>
        {!allClosed && nextDraftToReview && (
          <button
            type="button"
            className="ziel-ai-text-btn"
            onClick={() => onFocusRecord(nextDraftToReview.id)}
          >
            <span>Review queue</span>
            <AiIcon name="chevron" size="sm" />
          </button>
        )}
      </div>
    </div>
  );
}
