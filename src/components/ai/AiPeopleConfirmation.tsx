import { AiIcon } from "./AiIcon";
import {
  chosenPerson,
  confirmedPerson,
  matchPeople,
  pendingPeople,
  peopleSlots,
  sameText,
  visiblePeople,
} from "./mockAiEngine";
import { isManagerRole } from "./roleMapping";
import type { AiDraftAction, AiUserContext } from "./types";

interface AiPeopleConfirmationProps {
  draft: AiDraftAction;
  user: AiUserContext;
  onSelectPerson: (slotKey: string, personId: string) => void;
  onConfirmPerson: (slotKey: string) => void;
}

export function AiPeopleConfirmation({
  draft,
  user,
  onSelectPerson,
  onConfirmPerson,
}: AiPeopleConfirmationProps) {
  const slots = peopleSlots(draft);
  if (!slots.length) return null;

  const pending = pendingPeople(user, draft);
  const confirmedCount = slots.length - pending.length;
  const project = draft.fields.Project || "";
  const candidatePool = visiblePeople(user).filter(
    (p) =>
      !isManagerRole(user.role) ||
      !project ||
      (p.projects || []).some((proj) => sameText(proj, project))
  );

  return (
    <div className="ziel-ai-people-check" data-testid="ziel-ai-people-confirmation">
      <div className="ziel-ai-people-head">
        <div>
          <b>Confirm team members</b>
          <small>Match each name to the correct employee.</small>
        </div>
        <span
          className={`ziel-ai-people-count ${
            confirmedCount === slots.length ? "all" : ""
          }`}
        >
          {confirmedCount}/{slots.length} confirmed
        </span>
      </div>

      {slots.map((slot) => {
        const choice = chosenPerson(user, draft, slot);
        const confirmed = confirmedPerson(user, draft, slot);
        const matches = matchPeople(user, slot.name);
        const matchLabel = confirmed
          ? "Confirmed"
          : matches.length > 1
          ? "Multiple matches"
          : matches.length === 1
          ? "Suggested match"
          : "Select employee";

        return (
          <div key={slot.key} className="ziel-ai-person-box">
            <div className="ziel-ai-person-caption">
              <span>
                {slot.field} from prompt: <b>{slot.name}</b>
              </span>
              <span
                className={`ziel-ai-person-match ${confirmed ? "confirmed" : ""}`}
              >
                {matchLabel}
              </span>
            </div>

            <div className="ziel-ai-person-picker">
              <div className="ziel-ai-person-avatar">{choice?.initials || "?"}</div>
              <div className="ziel-ai-person-info">
                <select
                  aria-label={`Employee for ${slot.name}`}
                  value={choice?.id || ""}
                  onChange={(e) => onSelectPerson(slot.key, e.target.value)}
                >
                  <option value="">Choose an employee</option>
                  {candidatePool.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.department}
                    </option>
                  ))}
                </select>
                <div className="ziel-ai-person-role">
                  {choice
                    ? `${choice.role} · ${choice.id}`
                    : "Choose the exact employee record"}
                </div>
              </div>
            </div>

            <button
              type="button"
              className={`ziel-ai-confirm-person ${confirmed ? "confirmed" : ""}`}
              disabled={!choice || Boolean(confirmed)}
              onClick={() => onConfirmPerson(slot.key)}
            >
              <AiIcon name={confirmed ? "circle-check" : "check"} size="sm" />
              <span>{confirmed ? "Member confirmed" : "Confirm team member"}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
