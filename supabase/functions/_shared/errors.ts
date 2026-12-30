export interface SafeApiError {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

/**
 * Maps Ziel One v1.4 Section 12.7 machine-readable error codes to stable HTTP statuses.
 */
const DOMAIN_ERROR_STATUS_MAP: Record<string, number> = {
  NO_ACTIVE_ATTENDANCE: 400,
  PENDING_LOG: 409,
  TIMER_ALREADY_RUNNING: 409,
  ON_BREAK: 409,
  SESSION_CLOSING: 409,
  SESSION_EXPIRED: 409,
  LOG_DEADLINE_EXPIRED: 409,
  EXTENSION_LIMIT: 400,
  CONFIRM_REQUIRED: 409,
  STALE_STATE: 409,
  INVALID_CATEGORY: 400,
  INVALID_DESCRIPTION: 400,
  TASK_UNAVAILABLE: 409,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  IDEMPOTENCY_CONFLICT: 409,
  OFFLINE: 503,
  UNKNOWN_OUTCOME: 503,
  CONFIGURATION_ERROR: 422,
  SERVICE_UNAVAILABLE: 503,
};

/**
 * Sanitizes database / PostgREST errors so internal table names, column names,
 * SQL constraints, and schema details are never leaked to the browser.
 * Preserves structured `ZIEL_ERR::{...}` domain errors from Section 12.7.
 */
export function sanitizeError(err: unknown, fallbackMessage = "Request could not be completed"): SafeApiError {
  if (!err || typeof err !== "object") {
    return { status: 500, code: "INTERNAL_ERROR", message: fallbackMessage };
  }

  const pgCode = "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  const rawMessage = "message" in err ? String((err as { message?: unknown }).message ?? "") : "";
  const lower = rawMessage.toLowerCase();

  // Structured Ziel One v1.4 domain errors raised by public._raise_domain_error()
  if (rawMessage.startsWith("ZIEL_ERR::")) {
    try {
      const parsed = JSON.parse(rawMessage.slice("ZIEL_ERR::".length));
      const code =
        typeof parsed?.code === "string" && parsed.code.trim()
          ? parsed.code.trim()
          : "BUSINESS_RULE_VIOLATION";
      const message =
        typeof parsed?.message === "string" && parsed.message.trim()
          ? stripSchemaLeak(parsed.message) || fallbackMessage
          : fallbackMessage;
      const status = DOMAIN_ERROR_STATUS_MAP[code] ?? 400;
      const details =
        parsed?.details && typeof parsed.details === "object" && !Array.isArray(parsed.details)
          ? (parsed.details as Record<string, unknown>)
          : undefined;
      return details ? { status, code, message, details } : { status, code, message };
    } catch {
      // Fall through to standard P0001 handling if malformed
    }
  }

  // Business-rule exceptions explicitly raised by our PostgreSQL triggers/RPCs (P0001)
  // preserve safe user-facing messages while stripping any SQL/table identifiers.
  if (pgCode === "P0001") {
    const cleaned = stripSchemaLeak(rawMessage) || fallbackMessage;
    return { status: 400, code: "BUSINESS_RULE_VIOLATION", message: cleaned };
  }

  if (pgCode === "23505") {
    return { status: 409, code: "CONFLICT", message: "A record with these details already exists." };
  }

  if (pgCode === "23503") {
    return { status: 400, code: "INVALID_REFERENCE", message: "Referenced record was not found or cannot be removed while in use." };
  }

  if (pgCode === "22P02") {
    return { status: 400, code: "INVALID_INPUT", message: "Invalid input format." };
  }

  if (pgCode === "42501" || lower.includes("row-level security") || lower.includes("permission denied")) {
    return { status: 403, code: "FORBIDDEN", message: "You do not have permission to perform this action." };
  }

  if (pgCode === "PGRST116") {
    return { status: 404, code: "NOT_FOUND", message: "Requested resource was not found." };
  }

  if (lower.includes("jwt") || lower.includes("token") || lower.includes("unauthorized")) {
    return { status: 401, code: "UNAUTHORIZED", message: "Authentication required. Please sign in again." };
  }

  return { status: 500, code: "INTERNAL_ERROR", message: fallbackMessage };
}

function stripSchemaLeak(msg: string): string {
  // Never expose raw relation/column/constraint syntax in user-facing responses.
  if (/\b(relation|column|constraint|violates|schema|table)\s+"[^"]+"/i.test(msg)) {
    return "";
  }
  return msg.trim();
}
