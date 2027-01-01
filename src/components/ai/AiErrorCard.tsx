import { AiIcon } from "./AiIcon";
import type { AiIssue } from "./types";

interface AiErrorCardProps {
  error: AiIssue | null | undefined;
  compact?: boolean;
  onSelectRecoveryPrompt?: (prompt: string) => void;
}

export function AiErrorCard({
  error,
  compact = false,
  onSelectRecoveryPrompt,
}: AiErrorCardProps) {
  if (!error) return null;

  const isValidation = error.kind === "validation";

  return (
    <div
      className={`ziel-ai-permission-card ${isValidation ? "is-validation" : ""}`}
      role="status"
      data-testid={isValidation ? "ziel-ai-validation-card" : "ziel-ai-denied-card"}
      style={compact ? { margin: "0 0 7px", boxShadow: "none", borderRadius: 8 } : undefined}
    >
      <div
        className="ziel-ai-permission-head"
        style={compact ? { padding: "9px", gap: 7 } : undefined}
      >
        <div
          className="ziel-ai-permission-mark"
          style={compact ? { width: 25, height: 25, borderRadius: 6 } : undefined}
        >
          <AiIcon name={isValidation ? "info" : "shield"} size="sm" />
        </div>
        <div className="ziel-ai-permission-heading">
          <strong style={compact ? { fontSize: 11.5 } : undefined}>{error.title}</strong>
          {!compact && (
            <small>{isValidation ? "Validation required" : "Access denied"}</small>
          )}
        </div>
      </div>

      <div
        className="ziel-ai-permission-body"
        style={compact ? { padding: "9px" } : undefined}
      >
        <p style={compact ? { fontSize: 10.5, margin: 0 } : undefined}>{error.message}</p>
        {error.next && (
          <p
            className="ziel-ai-permission-next"
            style={compact ? { marginTop: 5, fontSize: 10.5 } : undefined}
          >
            <b>{isValidation ? "How to fix:" : "What you can do:"}</b> {error.next}
          </p>
        )}

        {!compact && error.suggestions?.length > 0 && onSelectRecoveryPrompt && (
          <div className="ziel-ai-permission-actions">
            {error.suggestions.map((sug, idx) => (
              <button
                key={`${sug.label}-${idx}`}
                type="button"
                onClick={() => onSelectRecoveryPrompt(sug.prompt)}
              >
                <AiIcon name="arrow" size="sm" />
                <span>{sug.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {!compact && (
        <div className="ziel-ai-permission-foot">
          <span>{error.effect || "No changes made"}</span>
          <span>{error.code}</span>
        </div>
      )}
    </div>
  );
}
