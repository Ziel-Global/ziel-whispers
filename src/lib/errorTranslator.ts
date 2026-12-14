import i18n from "@/i18n";
import { isArabicActive, toArabicDigits } from "@/lib/formatters";
import { toast } from "sonner";

type ErrorPatternRule = {
  pattern: RegExp;
  translate: (match: RegExpMatchArray) => string;
};

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF]/;

const ERROR_PATTERN_RULES: ErrorPatternRule[] = [
  // Network & connectivity
  {
    pattern: /failed to fetch|network\s?error|networkerror|load failed|fetch failed|err_network/i,
    translate: () => i18n.t("errors:network"),
  },
  // Auth / Session
  {
    pattern: /invalid login credentials|invalid email or password/i,
    translate: () => i18n.t("errors:invalidCredentials"),
  },
  {
    pattern: /email not confirmed/i,
    translate: () => i18n.t("errors:emailNotConfirmed"),
  },
  {
    pattern: /user already registered|already been registered|email.*already exists/i,
    translate: () => i18n.t("errors:userAlreadyExists"),
  },
  {
    pattern: /new password should be different from the old password/i,
    translate: () => i18n.t("errors:samePassword"),
  },
  {
    pattern: /password should be at least (\d+) characters/i,
    translate: (m) => `يجب أن تتكون كلمة المرور من ${toArabicDigits(m[1], "ar")} أحرف على الأقل.`,
  },
  {
    pattern: /password.*(weak|short|requirements)/i,
    translate: () => i18n.t("errors:weakPassword"),
  },
  {
    pattern: /account has been deactivated/i,
    translate: () => i18n.t("errors:accountDeactivated"),
  },
  {
    pattern: /session has expired due to inactivity/i,
    translate: () => i18n.t("errors:sessionExpiredInactivity"),
  },
  {
    pattern: /session.*expired|jwt expired|refresh token|invalid token/i,
    translate: () => i18n.t("errors:sessionExpired"),
  },
  {
    pattern: /too many requests|rate limit|over_email_send_rate_limit/i,
    translate: () => i18n.t("errors:rateLimited"),
  },
  // Permissions / RLS / Access Denied
  {
    pattern: /access denied|not authorized|unauthorized|forbidden|permission denied|row-level security/i,
    translate: () => i18n.t("errors:permissionDenied"),
  },
  // Database constraints
  {
    pattern: /duplicate key value|already exists|unique constraint/i,
    translate: () => i18n.t("errors:duplicateRecord"),
  },
  {
    pattern: /violates foreign key constraint|still referenced/i,
    translate: () => i18n.t("errors:foreignKeyViolation"),
  },
  {
    pattern: /not found|no rows|does not exist/i,
    translate: () => i18n.t("errors:notFound"),
  },
  // Attendance domain errors
  {
    pattern: /already clocked in/i,
    translate: () => i18n.t("errors:alreadyClockedIn"),
  },
  {
    pattern: /already clocked out/i,
    translate: () => i18n.t("errors:alreadyClockedOut"),
  },
  {
    pattern: /not clocked in|no active clock.?in/i,
    translate: () => i18n.t("errors:notClockedIn"),
  },
  // Leave domain errors
  {
    pattern: /overlap.*leave|leave.*overlap|already has a leave/i,
    translate: () => i18n.t("errors:leaveOverlap"),
  },
  {
    pattern: /insufficient.*leave|exceeds.*leave|not enough.*leave|leave balance/i,
    translate: () => i18n.t("errors:insufficientLeave"),
  },
  {
    pattern: /past date|cannot.*in the past|date.*cannot be earlier/i,
    translate: () => i18n.t("errors:pastDateNotAllowed"),
  },
  // Generic "Failed to <action>" patterns from frontend catch blocks
  {
    pattern: /^failed to (load|fetch)\s+(.+)$/i,
    translate: () => "تعذر تحميل البيانات. يرجى المحاولة مرة أخرى.",
  },
  {
    pattern: /^failed to (save|update)\s+(.+)$/i,
    translate: () => "تعذر حفظ التغييرات. يرجى المحاولة مرة أخرى.",
  },
  {
    pattern: /^failed to (create|add)\s+(.+)$/i,
    translate: () => "تعذر إنشاء السجل. يرجى المحاولة مرة أخرى.",
  },
  {
    pattern: /^failed to (delete|remove)\s+(.+)$/i,
    translate: () => "تعذر حذف العنصر. يرجى المحاولة مرة أخرى.",
  },
  {
    pattern: /^failed to (submit|send)\s+(.+)$/i,
    translate: () => "تعذر الإرسال. يرجى المحاولة مرة أخرى.",
  },
];

export function extractRawErrorMessage(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (typeof error === "object") {
    const e = error as Record<string, unknown>;
    if (typeof e.message === "string") return e.message;
    if (typeof e.error_description === "string") return e.error_description;
    if (typeof e.error === "string") return e.error;
    if (typeof e.details === "string") return e.details;
  }
  return "";
}

/**
 * Translates an API/backend/frontend error into Arabic ONLY when the app is in Arabic mode.
 * When in English mode, returns the original error message unchanged.
 */
export function translateError(error: unknown, fallbackKey = "errors:generic"): string {
  const raw = extractRawErrorMessage(error).trim();

  if (!isArabicActive()) {
    return raw || i18n.t(fallbackKey);
  }

  if (!raw) {
    return i18n.t(fallbackKey);
  }

  // Already translated to Arabic — ensure digits are Eastern Arabic
  if (ARABIC_CHAR_REGEX.test(raw)) {
    return toArabicDigits(raw, "ar");
  }

  for (const rule of ERROR_PATTERN_RULES) {
    const match = raw.match(rule.pattern);
    if (match) {
      return rule.translate(match);
    }
  }

  // Fallback for unmatched English API/system errors in Arabic mode
  return i18n.t(fallbackKey);
}

let isToastPatched = false;

/**
 * Installs a lightweight interceptor on `sonner`'s `toast.error` so that any
 * raw API error string passed to `toast.error(...)` is automatically translated
 * to Arabic when the active language is Arabic (and untouched in English).
 */
export function installArabicToastErrorInterceptor() {
  if (isToastPatched) return;
  isToastPatched = true;

  const originalError = toast.error.bind(toast);
  (toast as any).error = (message: any, data?: any) => {
    if (!isArabicActive()) {
      return originalError(message, data);
    }
    const nextMessage = typeof message === "string" ? translateError(message) : message;
    const nextData =
      data && typeof data.description === "string"
        ? { ...data, description: translateError(data.description) }
        : data;
    return originalError(nextMessage, nextData);
  };
}
