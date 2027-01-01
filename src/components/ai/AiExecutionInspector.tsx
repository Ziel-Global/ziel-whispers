import { AiIcon } from "./AiIcon";
import { AiErrorCard } from "./AiErrorCard";
import { AiPeopleConfirmation } from "./AiPeopleConfirmation";
import { useAiState } from "./AiStateContext";
import {
  draftDetail,
  draftIssue,
  draftTitle,
  hasBlockedDependency,
  isActionReadyToExecute,
  missingFields,
  pendingPeople,
  readyForReview,
  stateLabel,
} from "./mockAiEngine";

const WIDE_FIELDS = new Set([
  "Task name",
  "Project name",
  "Activity",
  "Description",
  "Message",
  "Workflow name",
  "Client name",
  "Employee name",
  "Team members",
  "Report name",
  "Reason",
]);

const TEXTAREA_FIELDS = new Set(["Description", "Message", "Reason"]);

interface AiExecutionInspectorProps {
  mobileVisible: boolean;
  onClose: () => void;
  onViewHistory: () => void;
}

export function AiExecutionInspector({
  mobileVisible,
  onClose,
  onViewHistory,
}: AiExecutionInspectorProps) {
  const {
    user,
    activeChat,
    pendingDrafts,
    activeDraft,
    records,
    history,
    focusRecord,
    focusStepRecord,
    updateDraftField,
    toggleDraftSelected,
    setPersonChoice,
    confirmPerson,
    markActiveReviewed,
    discardDraft,
    discardPlan,
    executeSelected,
  } = useAiState();

  const selectedDrafts = pendingDrafts.filter((a) => a.selected);
  const reviewedCount = selectedDrafts.filter((a) =>
    isActionReadyToExecute(user, a, records)
  ).length;
  const remainingCount = selectedDrafts.length - reviewedCount;
  const blockedDep = hasBlockedDependency(activeChat.queue);
  const invalidCount = selectedDrafts.filter((a) =>
    Boolean(draftIssue(user, a, records))
  ).length;
  const progressPct = selectedDrafts.length
    ? (reviewedCount / selectedDrafts.length) * 100
    : 0;

  const activeIndex = activeDraft ? pendingDrafts.indexOf(activeDraft) : -1;
  const activeValidation = activeDraft ? draftIssue(user, activeDraft, records) : null;
  const activeMissing = activeDraft ? missingFields(activeDraft) : [];
  const activeUnconfirmed = activeDraft ? pendingPeople(user, activeDraft).length : 0;
  const activeReady = activeDraft ? readyForReview(user, activeDraft, records) : false;

  const canExecute =
    selectedDrafts.length > 0 &&
    remainingCount === 0 &&
    !blockedDep &&
    invalidCount === 0;

  const footerStatusText = invalidCount
    ? `${invalidCount} blocked · correct or exclude`
    : blockedDep
    ? "Project creation required"
    : remainingCount
    ? `${remainingCount} awaiting review`
    : "All selected reviewed";

  return (
    <aside
      className={`ziel-ai-right ${mobileVisible ? "is-mobile-visible" : ""}`}
      aria-label="Execution inspector"
      data-testid="ziel-ai-inspector"
    >
      <div className="ziel-ai-right-header">
        <div className="ziel-ai-inspector-head">
          <div className="ziel-ai-inspector-icon">
            <AiIcon name="list" size="sm" />
          </div>
          <div>
            <h2>Execution inspector</h2>
            <p>Review and confirm the proposed records.</p>
          </div>
        </div>
        <button
          type="button"
          className="ziel-ai-icon-btn"
          style={{ border: "1px solid #e7e7ea", background: "#ffffff" }}
          title="Dismiss review"
          aria-label="Dismiss review"
          onClick={onClose}
        >
          <AiIcon name="close" size="sm" />
        </button>
      </div>

      <div className="ziel-ai-right-scroll">
        {!activeDraft ? (
          <div className="ziel-ai-empty-state">
            <div className="ziel-ai-empty-box">
              <AiIcon
                name={history.length > 0 ? "circle-check" : "panel"}
                size="lg"
              />
            </div>
            <h3>
              {history.length > 0 ? "No pending actions" : "No actions to review"}
            </h3>
            <p>
              {history.length > 0
                ? "Confirmed records are available in Action history."
                : "Describe your instructions to create editable, individual drafts here."}
            </p>
          </div>
        ) : (
          <>
            <div className="ziel-ai-review-count">
              <h3>
                {pendingDrafts.length} proposed record
                {pendingDrafts.length === 1 ? "" : "s"}
              </h3>
              <span>
                {reviewedCount}/{selectedDrafts.length} reviewed
              </span>
            </div>

            <div className="ziel-ai-progress-track">
              <div style={{ width: `${progressPct}%` }} />
            </div>

            <div className="ziel-ai-queue-list">
              {pendingDrafts.map((item) => {
                const isActive = item.id === activeDraft.id;
                const itemReadyReviewed =
                  item.reviewed &&
                  item.selected &&
                  readyForReview(user, item, records);
                const itemIssue = draftIssue(user, item, records);
                const itemMissing = missingFields(item).length > 0;
                const itemPeople = pendingPeople(user, item).length > 0;

                const statusText = !item.selected
                  ? "Excluded"
                  : itemIssue
                  ? "Blocked"
                  : itemMissing
                  ? "Needs info"
                  : itemPeople
                  ? "Confirm people"
                  : "Review";

                return (
                  <div
                    key={item.id}
                    className={`ziel-ai-queue-row ${isActive ? "active" : ""}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => focusRecord(item.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        focusRecord(item.id);
                      }
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={item.selected}
                      aria-label={`Include ${draftTitle(item)}`}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => toggleDraftSelected(item.id, e.target.checked)}
                    />
                    <div className="ziel-ai-action-icon">
                      <AiIcon name={item.ic} size="sm" />
                    </div>
                    <div className="ziel-ai-queue-label">
                      <b>{draftTitle(item)}</b>
                      <small>
                        {item.type} · {draftDetail(user, item)}
                      </small>
                    </div>
                    <span
                      className={`ziel-ai-qstate ${
                        itemReadyReviewed ? "ok" : !item.selected ? "off" : ""
                      }`}
                    >
                      {itemReadyReviewed ? (
                        <AiIcon name="circle-check" size="sm" />
                      ) : (
                        statusText
                      )}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="ziel-ai-record-editor">
              <div className="ziel-ai-editor-head">
                <div
                  className="ziel-ai-action-icon"
                  style={{
                    background: "var(--ai-brand-soft)",
                    borderColor: "var(--ai-brand-line)",
                    color: "var(--ai-brand)",
                    width: 31,
                    height: 31,
                  }}
                >
                  <AiIcon name={activeDraft.ic} size="sm" />
                </div>
                <div>
                  <b>{activeDraft.type}</b>
                  <small>
                    Record {activeIndex + 1} of {pendingDrafts.length} ·{" "}
                    {stateLabel(user, activeDraft, records)}
                  </small>
                </div>
                <button
                  type="button"
                  className="ziel-ai-icon-btn"
                  title="Discard this draft"
                  aria-label="Discard this draft"
                  onClick={() => discardDraft(activeDraft.id)}
                >
                  <AiIcon name="close" size="sm" />
                </button>
              </div>

              <div className="ziel-ai-source-text">
                <b>From your prompt:</b> {activeDraft.source}
              </div>

              <AiPeopleConfirmation
                draft={activeDraft}
                user={user}
                onSelectPerson={setPersonChoice}
                onConfirmPerson={confirmPerson}
              />

              <div className="ziel-ai-editor-fields">
                {Object.entries(activeDraft.fields).map(([key, val]) => {
                  const isWide =
                    WIDE_FIELDS.has(key) ||
                    Object.keys(activeDraft.fields).length === 1;
                  const isRequired = activeDraft.required.includes(key);
                  const isMissing = isRequired && !String(val ?? "").trim();
                  const isFieldErr = activeValidation?.field === key;
                  const cls = [
                    isMissing ? "missing-field" : "",
                    isFieldErr ? "field-error" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");

                  return (
                    <div
                      key={key}
                      className={`ziel-ai-field ${isWide ? "wide" : ""}`}
                    >
                      <label>
                        {key}
                        {isRequired && <span className="ziel-ai-req"> *</span>}
                      </label>

                      {key === "Employee" ? (
                        <input
                          type="text"
                          aria-label="Signed-in employee"
                          readOnly
                          value={user.name}
                        />
                      ) : key === "Priority" ? (
                        <select
                          aria-label={key}
                          value={val || "Normal"}
                          onChange={(e) => updateDraftField(key, e.target.value)}
                        >
                          {["Low", "Normal", "High", "Urgent"].map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : TEXTAREA_FIELDS.has(key) ? (
                        <textarea
                          aria-label={key}
                          className={cls}
                          value={val}
                          placeholder={isRequired ? "Required" : "Optional"}
                          onChange={(e) => updateDraftField(key, e.target.value)}
                        />
                      ) : (
                        <input
                          type="text"
                          aria-label={key}
                          className={cls}
                          value={val}
                          placeholder={
                            isRequired ? "Required — not specified" : "Not specified"
                          }
                          onChange={(e) => updateDraftField(key, e.target.value)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {activeValidation && (
                <div className="ziel-ai-review-validation">
                  <AiErrorCard error={activeValidation} compact />
                </div>
              )}

              {(activeMissing.length > 0 || activeUnconfirmed > 0) && (
                <div className="ziel-ai-review-help">
                  {activeMissing.length > 0
                    ? `Complete ${activeMissing.join(", ")}. `
                    : ""}
                  {activeUnconfirmed > 0
                    ? "Confirm every team member before marking reviewed."
                    : ""}
                </div>
              )}

              <div className="ziel-ai-editor-actions">
                <button
                  type="button"
                  className={`ziel-ai-record-review ${
                    activeDraft.reviewed ? "reviewed" : ""
                  }`}
                  disabled={!activeDraft.selected || !activeReady}
                  onClick={markActiveReviewed}
                >
                  <AiIcon
                    name={activeDraft.reviewed ? "circle-check" : "check"}
                    size="sm"
                  />
                  <span>
                    {activeDraft.reviewed
                      ? "Reviewed — edit to revisit"
                      : "Mark as reviewed"}
                  </span>
                </button>

                <div className="ziel-ai-record-controls">
                  <button
                    type="button"
                    title="Previous record"
                    aria-label="Previous record"
                    disabled={activeIndex <= 0}
                    onClick={() => focusStepRecord(-1)}
                  >
                    <AiIcon
                      name="chevron"
                      size="sm"
                      style={{ transform: "rotate(180deg)" }}
                    />
                  </button>
                  <button
                    type="button"
                    title="Next record"
                    aria-label="Next record"
                    disabled={activeIndex >= pendingDrafts.length - 1}
                    onClick={() => focusStepRecord(1)}
                  >
                    <AiIcon name="chevron" size="sm" />
                  </button>
                </div>
              </div>
            </div>

            <div className="ziel-ai-queue-note">
              <AiIcon name="shield" size="sm" />
              <span>
                Every selected record must be reviewed. Editing a reviewed record
                returns it to pending review.
              </span>
            </div>
          </>
        )}
      </div>

      <div className="ziel-ai-right-footer">
        {!activeDraft ? (
          history.length > 0 ? (
            <button
              type="button"
              className="ziel-ai-secondary-btn"
              onClick={onViewHistory}
            >
              View action history
            </button>
          ) : null
        ) : (
          <>
            <div className="ziel-ai-button-note">
              <span>
                <strong>{selectedDrafts.length}</strong> selected action
                {selectedDrafts.length === 1 ? "" : "s"}
              </span>
              <span>{footerStatusText}</span>
            </div>
            <button
              type="button"
              className="ziel-ai-primary-btn"
              disabled={!canExecute}
              onClick={executeSelected}
            >
              <AiIcon name="check" size="sm" />
              <span>
                Confirm &amp; execute {selectedDrafts.length} action
                {selectedDrafts.length === 1 ? "" : "s"}
              </span>
            </button>
            <button
              type="button"
              className="ziel-ai-secondary-btn"
              onClick={discardPlan}
            >
              Discard draft plan
            </button>
            <div className="ziel-ai-right-footnote">Demo execution only</div>
          </>
        )}
      </div>
    </aside>
  );
}
