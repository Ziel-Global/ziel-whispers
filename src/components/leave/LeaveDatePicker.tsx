import { useState } from "react";
import { useTranslation } from "react-i18next";
import { endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { Calendar as CalendarIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/formatters";

interface LeaveDatePickerProps {
  id?: string;
  value: string; // yyyy-MM-dd or ""
  onChange: (value: string) => void;
  /** Earliest selectable date (yyyy-MM-dd). */
  min?: string;
  /** Extra dates to grey out, e.g. non-working days. */
  isDateDisabled?: (dateStr: string) => boolean;
  /** Dates at the daily limit (yyyy-MM-dd): blocked and shown in red with `fullDateLabel` as the reason. */
  fullDates?: string[];
  fullDateLabel?: string;
  className?: string;
}

const toKey = (date: Date) => format(date, "yyyy-MM-dd");

// The button is disabled, so pointer events are turned back on to show the tooltip and cursor.
const FULL_DATE_CLASS =
  "!bg-destructive/10 !text-destructive/80 hover:!bg-destructive/10 hover:!text-destructive/80 !opacity-100 !pointer-events-auto cursor-not-allowed line-through decoration-destructive/60";

/** Same Popover + Calendar pattern as the log date picker, used by leave/remote forms. */
export function LeaveDatePicker({
  id,
  value,
  onChange,
  min,
  isDateDisabled,
  fullDates = [],
  fullDateLabel,
  className,
}: LeaveDatePickerProps) {
  const { t } = useTranslation(["leave"]);
  const [open, setOpen] = useState(false);
  const initialMonth = value ? parseISO(value) : min ? parseISO(min) : new Date();
  const [visibleMonth, setVisibleMonth] = useState(initialMonth);

  const isFull = (ds: string) => (!min || ds >= min) && fullDates.includes(ds);
  // The grid also shows a few days of the neighbouring months, so check everything on screen
  const gridStart = toKey(startOfWeek(startOfMonth(visibleMonth)));
  const gridEnd = toKey(endOfWeek(endOfMonth(visibleMonth)));
  const showFullNote = !!fullDateLabel && fullDates.some((d) => isFull(d) && d >= gridStart && d <= gridEnd);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setVisibleMonth(initialMonth);
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          className={cn("w-full ps-3 text-start font-normal bg-background", !value && "text-muted-foreground", className)}
        >
          {value ? formatDate(parseISO(value), "d MMM yyyy") : <span>{t("leave:capacity.pickDate")}</span>}
          <CalendarIcon className="ms-auto h-4 w-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={value ? parseISO(value) : undefined}
          month={visibleMonth}
          onMonthChange={setVisibleMonth}
          onSelect={(date) => {
            if (!date) return;
            onChange(toKey(date));
            setOpen(false);
          }}
          disabled={(date) => {
            const ds = toKey(date);
            return (!!min && ds < min) || isFull(ds) || !!isDateDisabled?.(ds);
          }}
          modifiers={{ full: (date) => isFull(toKey(date)) }}
          modifiersClassNames={{ full: FULL_DATE_CLASS }}
          formatters={{
            formatDay: (date) =>
              isFull(toKey(date)) ? (
                <span title={fullDateLabel} className="flex h-full w-full items-center justify-center">
                  {date.getDate()}
                </span>
              ) : (
                date.getDate()
              ),
          }}
          initialFocus
        />
        {showFullNote && (
          <div className="flex max-w-[276px] items-center gap-2 border-t px-3 py-2 text-[11px] text-muted-foreground">
            <span className="h-2 w-2 shrink-0 rounded-full bg-destructive/70" />
            {fullDateLabel}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
