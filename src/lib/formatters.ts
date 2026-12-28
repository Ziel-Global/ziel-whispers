import { format as dateFnsFormat, formatDistanceToNow as dateFnsDistance } from "date-fns";
import { ar, fr } from "date-fns/locale";
import i18n, { SupportedLanguage } from "@/i18n";

const EASTERN_ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

export function getActiveLanguage(lang?: string): SupportedLanguage {
  const active = (lang || i18n.language || "en") as SupportedLanguage;
  if (active === "ar" || active === "fr") return active;
  return "en";
}

export function isArabicActive(lang?: string): boolean {
  return getActiveLanguage(lang) === "ar";
}

export function isFrenchActive(lang?: string): boolean {
  return getActiveLanguage(lang) === "fr";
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
  const active = getActiveLanguage(lang);
  if (value === null || value === undefined || Number.isNaN(value)) {
    return active === "ar" ? "٠" : "0";
  }
  const locale = active === "ar" ? "ar-EG" : active === "fr" ? "fr-FR" : "en-US";
  const formatted = new Intl.NumberFormat(locale, options).format(value);
  return active === "ar" ? toArabicDigits(formatted, "ar") : formatted;
}

export function formatPercent(
  value: number | null | undefined,
  decimals = 0,
  lang?: string
): string {
  const active = getActiveLanguage(lang);
  if (value === null || value === undefined || Number.isNaN(value)) {
    if (active === "ar") return "٠٪";
    if (active === "fr") return "0 %";
    return "0%";
  }
  const num = formatNumber(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }, active);
  if (active === "ar") return `${num}٪`;
  if (active === "fr") return `${num} %`;
  return `${num}%`;
}

export function formatHours(
  hours: number | null | undefined,
  _decimals = 1,
  lang?: string
): string {
  const active = getActiveLanguage(lang);
  const raw = Number(hours ?? 0);
  if (!Number.isFinite(raw) || raw === 0) {
    if (active === "ar") return "٠ س";
    if (active === "fr") return "0 h";
    return "0h";
  }

  const sign = raw < 0 ? "-" : "";
  const totalMinutes = Math.round(Math.abs(raw) * 60);
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;

  const hStr = formatNumber(hrs, { maximumFractionDigits: 0 }, active);
  const mStr = formatNumber(mins, { maximumFractionDigits: 0 }, active);

  if (hrs === 0) {
    if (active === "ar") return `${sign}${mStr} د`;
    if (active === "fr") return `${sign}${mStr} min`;
    return `${sign}${mStr}m`;
  }
  if (mins === 0) {
    if (active === "ar") return `${sign}${hStr} س`;
    if (active === "fr") return `${sign}${hStr} h`;
    return `${sign}${hStr}h`;
  }
  if (active === "ar") return `${sign}${hStr} س ${mStr} د`;
  if (active === "fr") return `${sign}${hStr} h ${mStr} min`;
  return `${sign}${hStr}h ${mStr}m`;
}

export function formatDate(
  date: Date | string | number | null | undefined,
  pattern = "MMM d, yyyy",
  lang?: string
): string {
  if (!date) return "—";
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "—";
  const active = getActiveLanguage(lang);
  const dateLocale = active === "ar" ? ar : active === "fr" ? fr : undefined;
  const formatted = dateFnsFormat(d, pattern, dateLocale ? { locale: dateLocale } : undefined);
  return active === "ar" ? toArabicDigits(formatted, "ar") : formatted;
}

export function formatRelativeTime(
  date: Date | string | number | null | undefined,
  lang?: string
): string {
  if (!date) return "—";
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "—";
  const active = getActiveLanguage(lang);
  const dateLocale = active === "ar" ? ar : active === "fr" ? fr : undefined;
  const formatted = dateFnsDistance(d, { addSuffix: true, locale: dateLocale });
  return active === "ar" ? toArabicDigits(formatted, "ar") : formatted;
}
