import * as React from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLanguageMeta } from "@/lib/localizedContent";
import { cn } from "@/lib/utils";

export interface LocalizedInputProps
  extends Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> {
  value: string;
  onChange: (value: string) => void;
  translatedValue: string;
  onTranslatedChange: (value: string) => void;
  translatedPlaceholder?: string;
  containerClassName?: string;
  inline?: boolean;
}

/**
 * Future-proof dual-language Input:
 * - In English mode: renders a single standard Input.
 * - In any non-English mode (Arabic, French, or future languages): renders
 *   both an English (LTR) input and an active-language (RTL/LTR) input.
 */
export function LocalizedInput({
  value,
  onChange,
  translatedValue,
  onTranslatedChange,
  placeholder,
  translatedPlaceholder,
  containerClassName,
  className,
  inline = false,
  ...rest
}: LocalizedInputProps) {
  const { language } = useLanguage();
  const { t } = useTranslation("common");

  if (language === "en") {
    return (
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={className}
        {...rest}
      />
    );
  }

  const activeMeta = getLanguageMeta(language);

  return (
    <div
      className={cn(
        inline ? "grid grid-cols-1 sm:grid-cols-2 gap-2" : "space-y-2",
        containerClassName
      )}
    >
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            EN
          </span>
          <span className="text-[11px] text-muted-foreground">
            {t("localizedField.english")}
          </span>
        </div>
        <Input
          dir="ltr"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={className}
          {...rest}
        />
      </div>

      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
            {activeMeta.shortCode}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {activeMeta.nativeName}
          </span>
        </div>
        <Input
          dir={activeMeta.dir}
          value={translatedValue}
          onChange={(e) => onTranslatedChange(e.target.value)}
          placeholder={translatedPlaceholder ?? placeholder}
          className={className}
          disabled={rest.disabled}
          maxLength={rest.maxLength}
          required={rest.required}
        />
      </div>
    </div>
  );
}

export interface LocalizedTextareaProps
  extends Omit<React.ComponentProps<typeof Textarea>, "value" | "onChange"> {
  value: string;
  onChange: (value: string) => void;
  translatedValue: string;
  onTranslatedChange: (value: string) => void;
  translatedPlaceholder?: string;
  containerClassName?: string;
}

/**
 * Future-proof dual-language Textarea:
 * - In English mode: renders a single standard Textarea.
 * - In any non-English mode (Arabic, French, or future languages): renders
 *   both an English (LTR) textarea and an active-language (RTL/LTR) textarea.
 */
export function LocalizedTextarea({
  value,
  onChange,
  translatedValue,
  onTranslatedChange,
  placeholder,
  translatedPlaceholder,
  containerClassName,
  className,
  ...rest
}: LocalizedTextareaProps) {
  const { language } = useLanguage();
  const { t } = useTranslation("common");

  if (language === "en") {
    return (
      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={className}
        {...rest}
      />
    );
  }

  const activeMeta = getLanguageMeta(language);

  return (
    <div className={cn("space-y-2.5", containerClassName)}>
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            EN
          </span>
          <span className="text-[11px] text-muted-foreground">
            {t("localizedField.english")}
          </span>
        </div>
        <Textarea
          dir="ltr"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={className}
          {...rest}
        />
      </div>

      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
            {activeMeta.shortCode}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {activeMeta.nativeName}
          </span>
        </div>
        <Textarea
          dir={activeMeta.dir}
          value={translatedValue}
          onChange={(e) => onTranslatedChange(e.target.value)}
          placeholder={translatedPlaceholder ?? placeholder}
          className={className}
          disabled={rest.disabled}
          rows={rest.rows}
          maxLength={rest.maxLength}
          required={rest.required}
        />
      </div>
    </div>
  );
}
