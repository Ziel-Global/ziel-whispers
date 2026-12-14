import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Clock } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatHHMM12h, normalizeHHMM } from "@/lib/hourlyLeave";
import { formatNumber, toArabicDigits } from "@/lib/formatters";

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const MINUTES = [0, 15, 30, 45] as const;

type Period = "AM" | "PM";

function toHHMM(hour12: number, minute: number, period: Period): string {
  const h24 = period === "AM" ? (hour12 === 12 ? 0 : hour12) : hour12 === 12 ? 12 : hour12 + 12;
  return `${String(h24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function parseHHMM(hhmm?: string | null): { hour12: number; minute: number; period: Period } | null {
  const norm = normalizeHHMM(hhmm);
  if (!norm) return null;
  const [h24, m] = norm.split(":").map(Number);
  const period: Period = h24 >= 12 ? "PM" : "AM";
  const hour12 = h24 % 12 || 12;
  return { hour12, minute: m, period };
}

export interface QuarterHourTimePickerProps {
  id?: string;
  label: string;
  value: string;
  onChange: (hhmm: string) => void;
  validTimes: string[];
  disabled?: boolean;
  hasError?: boolean;
  placeholder?: string;
  isNextDayTime?: (hhmm: string) => boolean;
}

export function QuarterHourTimePicker({
  id,
  label,
  value,
  onChange,
  validTimes,
  disabled = false,
  hasError = false,
  placeholder,
  isNextDayTime,
}: QuarterHourTimePickerProps) {
  const { t } = useTranslation(["leave", "common"]);
  const resolvedPlaceholder = placeholder ?? t("leave:timePicker.selectTime");
  const [open, setOpen] = useState(false);
  const [draftHour, setDraftHour] = useState<number>(9);
  const [draftMinute, setDraftMinute] = useState<number>(0);
  const [draftPeriod, setDraftPeriod] = useState<Period>("AM");

  const validSet = useMemo(() => new Set(validTimes), [validTimes]);

  const amEnabled = useMemo(
    () => validTimes.some((t) => Number(t.slice(0, 2)) < 12),
    [validTimes]
  );
  const pmEnabled = useMemo(
    () => validTimes.some((t) => Number(t.slice(0, 2)) >= 12),
    [validTimes]
  );

  const isHourEnabled = (hour12: number, period: Period) =>
    MINUTES.some((m) => validSet.has(toHHMM(hour12, m, period)));

  const isMinuteEnabled = (minute: number) =>
    validSet.has(toHHMM(draftHour, minute, draftPeriod));

  const draftHHMM = toHHMM(draftHour, draftMinute, draftPeriod);
  const isDraftValid = validSet.has(draftHHMM);
  const draftIsNextDay = !!isNextDayTime?.(draftHHMM);

  const handleOpenChange = (nextOpen: boolean) => {
    if (disabled && nextOpen) return;
    if (nextOpen) {
      const parsed = parseHHMM(value) || parseHHMM(validTimes[0]);
      if (parsed) {
        setDraftHour(parsed.hour12);
        setDraftMinute(parsed.minute);
        setDraftPeriod(parsed.period);
      }
    }
    setOpen(nextOpen);
  };

  const handlePeriodSelect = (nextPeriod: Period) => {
    setDraftPeriod(nextPeriod);
    if (!validSet.has(toHHMM(draftHour, draftMinute, nextPeriod))) {
      // Try keeping hour if any minute is valid; otherwise pick first valid time in that period
      const firstValidMin = MINUTES.find((m) => validSet.has(toHHMM(draftHour, m, nextPeriod)));
      if (firstValidMin !== undefined) {
        setDraftMinute(firstValidMin);
      } else {
        const firstInPeriod = validTimes.find((t) =>
          nextPeriod === "AM" ? Number(t.slice(0, 2)) < 12 : Number(t.slice(0, 2)) >= 12
        );
        const parsed = parseHHMM(firstInPeriod);
        if (parsed) {
          setDraftHour(parsed.hour12);
          setDraftMinute(parsed.minute);
        }
      }
    }
  };

  const handleHourSelect = (nextHour: number) => {
    setDraftHour(nextHour);
    if (!validSet.has(toHHMM(nextHour, draftMinute, draftPeriod))) {
      const firstValidMin = MINUTES.find((m) => validSet.has(toHHMM(nextHour, m, draftPeriod)));
      if (firstValidMin !== undefined) {
        setDraftMinute(firstValidMin);
      }
    }
  };

  const handleConfirm = () => {
    if (!isDraftValid) return;
    onChange(draftHHMM);
    setOpen(false);
  };

  const displayValue = value ? toArabicDigits(formatHHMM12h(value)) : "";
  const valueIsNextDay = !!value && !!isNextDayTime?.(value);

  return (
    <Popover open={open} onOpenChange={handleOpenChange} modal={false}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={`${label} (${t("leave:timePicker.pkt")})${displayValue ? `: ${displayValue}` : ""}`}
          className={cn(
            "flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background transition-colors",
            "focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
            "disabled:cursor-not-allowed disabled:opacity-50",
            hasError && "border-destructive focus:ring-destructive",
            !displayValue && "text-muted-foreground"
          )}
        >
          <span className="truncate flex items-center gap-1.5">
            <span>{displayValue || resolvedPlaceholder}</span>
            {valueIsNextDay && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                {t("leave:timePicker.nextDay")}
              </span>
            )}
          </span>
          <Clock className="h-4 w-4 shrink-0 text-muted-foreground ms-2" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={6}
        className="w-[272px] p-3 space-y-3 z-[60]"
      >
        {/* Header preview */}
        <div className="flex items-center justify-between border-b pb-2">
          <div className="text-xs font-medium text-muted-foreground">{label} ({t("leave:timePicker.pkt")})</div>
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "text-sm font-semibold tabular-nums",
                isDraftValid ? "text-foreground" : "text-destructive"
              )}
            >
              {toArabicDigits(formatHHMM12h(draftHHMM))}
            </span>
            {draftIsNextDay && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                {t("leave:timePicker.nextDay")}
              </span>
            )}
          </div>
        </div>

        {/* AM / PM Toggle */}
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="AM or PM">
          {(["AM", "PM"] as const).map((period) => {
            const enabled = period === "AM" ? amEnabled : pmEnabled;
            const selected = draftPeriod === period;
            return (
              <button
                key={period}
                type="button"
                disabled={!enabled}
                aria-pressed={selected}
                onClick={() => handlePeriodSelect(period)}
                className={cn(
                  "h-8 rounded-md text-xs font-semibold border transition-colors",
                  selected && enabled
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-foreground border-input hover:bg-accent",
                  !enabled && "opacity-35 cursor-not-allowed bg-muted text-muted-foreground hover:bg-muted"
                )}
              >
                {period === "AM" ? t("leave:timePicker.am") : t("leave:timePicker.pm")}
              </button>
            );
          })}
        </div>

        {/* Hour Grid (4 x 3) */}
        <div className="space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground">{t("leave:timePicker.hour")}</span>
          <div className="grid grid-cols-4 gap-1" role="group" aria-label={t("leave:timePicker.hour")}>
            {HOURS_12.map((h) => {
              const enabled = isHourEnabled(h, draftPeriod);
              const selected = draftHour === h;
              return (
                <button
                  key={h}
                  type="button"
                  disabled={!enabled}
                  aria-pressed={selected}
                  aria-label={`${h} ${draftPeriod}`}
                  onClick={() => handleHourSelect(h)}
                  className={cn(
                    "h-8 rounded-md text-xs font-medium tabular-nums border transition-colors",
                    selected && enabled
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-foreground border-input hover:bg-accent",
                    !enabled && "opacity-35 cursor-not-allowed bg-muted text-muted-foreground hover:bg-muted"
                  )}
                >
                  {formatNumber(h)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Minute Buttons (00, 15, 30, 45) */}
        <div className="space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground">{t("leave:timePicker.minute")}</span>
          <div className="grid grid-cols-4 gap-1" role="group" aria-label={t("leave:timePicker.minute")}>
            {MINUTES.map((m) => {
              const enabled = isMinuteEnabled(m);
              const selected = draftMinute === m;
              const labelMin = String(m).padStart(2, "0");
              return (
                <button
                  key={m}
                  type="button"
                  disabled={!enabled}
                  aria-pressed={selected}
                  aria-label={`${labelMin} minutes`}
                  onClick={() => setDraftMinute(m)}
                  className={cn(
                    "h-8 rounded-md text-xs font-medium tabular-nums border transition-colors",
                    selected && enabled
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-foreground border-input hover:bg-accent",
                    !enabled && "opacity-35 cursor-not-allowed bg-muted text-muted-foreground hover:bg-muted"
                  )}
                >
                  :{toArabicDigits(labelMin)}
                </button>
              );
            })}
          </div>
        </div>

        {!isDraftValid && (
          <p className="text-[11px] text-destructive">
            {t("leave:timePicker.unavailable")}
          </p>
        )}

        {/* Cancel / OK Footer */}
        <div className="flex items-center justify-end rtl:justify-start gap-2 pt-2 border-t">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-3 text-xs"
            onClick={() => setOpen(false)}
          >
            {t("common:cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-8 px-3 text-xs"
            disabled={!isDraftValid}
            onClick={handleConfirm}
          >
            {t("leave:timePicker.ok")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
