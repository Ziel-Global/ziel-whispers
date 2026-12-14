import { format as dateFnsFormat, formatDistanceToNow as dateFnsDistance } from "date-fns";
import { ar } from "date-fns/locale";
import i18n, { SupportedLanguage } from "@/i18n";

const EASTERN_ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

export function isArabicActive(lang?: string): boolean {
  const active = (lang || i18n.language || "en") as SupportedLanguage;
  return active === "ar";
}

/**
 * Converts ASCII digits (0-9) to Eastern Arabic numerals (٠-٩) when Arabic is active.
 */
export function toArabicDigits(value: string | number | null | undefined, lang?: string): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (!isArabicActive(lang)) return str;
  return str.replace(/[0-9]/g, (d) => EASTERN_ARABIC_DIGITS[Number(d)]);
}

/**
 * Converts Eastern Arabic numerals (٠-٩) back to ASCII digits (0-9) for parsing numeric inputs.
 */
export function toWesternDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (d) => String(EASTERN_ARABIC_DIGITS.indexOf(d)));
}

export function formatNumber(
  value: number | null | undefined,
  options?: Intl.NumberFormatOptions,
  lang?: string
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return isArabicActive(lang) ? "٠" : "0";
  const arabic = isArabicActive(lang);
  const formatted = new Intl.NumberFormat(arabic ? "ar-EG" : "en-US", options).format(value);
  return arabic ? toArabicDigits(formatted, "ar") : formatted;
}

export function formatPercent(
  value: number | null | undefined,
  decimals = 0,
  lang?: string
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return isArabicActive(lang) ? "٠٪" : "0%";
  }
  const num = formatNumber(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }, lang);
  return isArabicActive(lang) ? `${num}٪` : `${num}%`;
}

export function formatHours(
  hours: number | null | undefined,
  decimals = 1,
  lang?: string
): string {
  const num = formatNumber(hours ?? 0, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }, lang);
  return isArabicActive(lang) ? `${num} س` : `${num}h`;
}

export function formatDate(
  date: Date | string | number | null | undefined,
  pattern = "MMM d, yyyy",
  lang?: string
): string {
  if (!date) return "—";
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "—";
  const arabic = isArabicActive(lang);
  const formatted = dateFnsFormat(d, pattern, arabic ? { locale: ar } : undefined);
  return arabic ? toArabicDigits(formatted, "ar") : formatted;
}

export function formatRelativeTime(
  date: Date | string | number | null | undefined,
  lang?: string
): string {
  if (!date) return "—";
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "—";
  const arabic = isArabicActive(lang);
  const formatted = dateFnsDistance(d, { addSuffix: true, locale: arabic ? ar : undefined });
  return arabic ? toArabicDigits(formatted, "ar") : formatted;
}
