import i18n, { SupportedLanguage } from "@/i18n";

export type TranslationsMap = Record<string, Record<string, string>>;

export interface LanguageMetadata {
  code: SupportedLanguage;
  shortCode: string;
  nativeName: string;
  englishName: string;
  dir: "ltr" | "rtl";
}

/**
 * Central language registry. Adding any future language here automatically
 * enables dual-input fields and database translation storage across all forms.
 */
export const LANGUAGE_REGISTRY: Record<SupportedLanguage, LanguageMetadata> = {
  en: {
    code: "en",
    shortCode: "EN",
    nativeName: "English",
    englishName: "English",
    dir: "ltr",
  },
  ar: {
    code: "ar",
    shortCode: "العربية",
    nativeName: "العربية",
    englishName: "Arabic",
    dir: "rtl",
  },
  fr: {
    code: "fr",
    shortCode: "FR",
    nativeName: "Français",
    englishName: "French",
    dir: "ltr",
  },
};

export function getLanguageMeta(lang?: string): LanguageMetadata {
  const code = (lang || i18n.language || "en") as SupportedLanguage;
  return LANGUAGE_REGISTRY[code] ?? LANGUAGE_REGISTRY.en;
}

/**
 * Resolves a database-stored text field for the currently active language,
 * falling back to the English base column if no translation exists.
 */
export function getLocalizedText(
  baseValue: string | null | undefined,
  translations: TranslationsMap | null | undefined,
  field: string,
  lang?: string
): string {
  const fallback = baseValue ?? "";
  const activeLang = (lang || i18n.language || "en") as SupportedLanguage;
  if (activeLang === "en" || !translations) return fallback;

  const localized = translations?.[field]?.[activeLang];
  if (typeof localized === "string" && localized.trim().length > 0) {
    return localized;
  }
  return fallback;
}

/**
 * Reads an existing translation value for a specific field & language (for edit forms).
 */
export function getFieldTranslation(
  translations: TranslationsMap | null | undefined,
  field: string,
  lang: string
): string {
  if (!translations || lang === "en") return "";
  const val = translations?.[field]?.[lang];
  return typeof val === "string" ? val : "";
}

/**
 * Merges updated field translations for the active non-English language into an
 * existing `translations` JSONB object without overwriting other languages.
 */
export function buildTranslationsPayload(
  existing: TranslationsMap | null | undefined,
  activeLang: SupportedLanguage,
  fieldValues: Record<string, string | null | undefined>
): TranslationsMap {
  const result: TranslationsMap = {};

  if (existing && typeof existing === "object") {
    for (const [field, langMap] of Object.entries(existing)) {
      if (langMap && typeof langMap === "object") {
        result[field] = { ...langMap };
      }
    }
  }

  if (activeLang === "en") {
    return result;
  }

  for (const [field, rawVal] of Object.entries(fieldValues)) {
    const trimmed = (rawVal ?? "").trim();
    if (!result[field]) {
      result[field] = {};
    }
    if (trimmed.length > 0) {
      result[field][activeLang] = trimmed;
    } else {
      delete result[field][activeLang];
    }
    if (Object.keys(result[field]).length === 0) {
      delete result[field];
    }
  }

  return result;
}

export interface LocalizedValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Enforces Option A dual-input validation:
 * - In English: validates only the English value.
 * - In any non-English language:
 *   - If required: BOTH English and the active language must be filled.
 *   - If optional: BOTH can be empty, OR if either is filled, BOTH must be filled.
 */
export function validateLocalizedField(
  enValue: string | null | undefined,
  localizedValue: string | null | undefined,
  activeLang: SupportedLanguage,
  options: { required?: boolean; minLength?: number; fieldLabel?: string } = {}
): LocalizedValidationResult {
  const { required = false, minLength = 0, fieldLabel } = options;
  const enTrimmed = (enValue ?? "").trim();
  const locTrimmed = (localizedValue ?? "").trim();
  const langName = getLanguageMeta(activeLang).nativeName;

  if (activeLang === "en") {
    if (required && !enTrimmed) {
      return {
        valid: false,
        error: fieldLabel
          ? i18n.t("common:localizedField.requiredSingle", { field: fieldLabel })
          : i18n.t("common:localizedField.requiredGeneric"),
      };
    }
    if (minLength > 0 && enTrimmed.length > 0 && enTrimmed.length < minLength) {
      return {
        valid: false,
        error: i18n.t("common:localizedField.minLengthSingle", { count: minLength }),
      };
    }
    return { valid: true };
  }

  // Non-English active language
  if (required) {
    if (!enTrimmed || !locTrimmed) {
      return {
        valid: false,
        error: fieldLabel
          ? i18n.t("common:localizedField.bothRequiredNamed", { field: fieldLabel, language: langName })
          : i18n.t("common:localizedField.bothRequired", { language: langName }),
      };
    }
  } else {
    // Optional field: either both empty or both filled
    if ((enTrimmed && !locTrimmed) || (!enTrimmed && locTrimmed)) {
      return {
        valid: false,
        error: fieldLabel
          ? i18n.t("common:localizedField.bothRequiredOptionalNamed", { field: fieldLabel, language: langName })
          : i18n.t("common:localizedField.bothRequiredOptional", { language: langName }),
      };
    }
  }

  if (minLength > 0) {
    if (
      (enTrimmed.length > 0 && enTrimmed.length < minLength) ||
      (locTrimmed.length > 0 && locTrimmed.length < minLength)
    ) {
      return {
        valid: false,
        error: i18n.t("common:localizedField.minLengthBoth", { count: minLength, language: langName }),
      };
    }
  }

  return { valid: true };
}
