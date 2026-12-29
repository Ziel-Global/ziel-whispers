export interface SafeApiError {
  status: number;
  code: string;
  message: string;
}

/**
 * Sanitizes database / PostgREST errors so internal table names, column names,
 * SQL constraints, and schema details are never leaked to the browser.
 */
export function sanitizeError(err: unknown, fallbackMessage = "Request could not be completed"): SafeApiError {
  if (!err || typeof err !== "object") {
    return { status: 500, code: "INTERNAL_ERROR", message: fallbackMessage };
  }

  const pgCode = "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  const rawMessage = "message" in err ? String((err as { message?: unknown }).message ?? "") : "";
  const lower = rawMessage.toLowerCase();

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
