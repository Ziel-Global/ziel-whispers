import { useState } from "react";
import { useTranslation } from "react-i18next";
import { format, parseISO } from "date-fns";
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
  /** Extra dates to grey out: non-working days, dates at capacity. */
  isDateDisabled?: (dateStr: string) => boolean;
  className?: string;
}

/** Same Popover + Calendar pattern as the log date picker, used by leave/remote forms. */
export function LeaveDatePicker({ id, value, onChange, min, isDateDisabled, className }: LeaveDatePickerProps) {
  const { t } = useTranslation(["leave"]);
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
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
          defaultMonth={value ? parseISO(value) : min ? parseISO(min) : undefined}
          onSelect={(date) => {
            if (!date) return;
            onChange(format(date, "yyyy-MM-dd"));
            setOpen(false);
          }}
          disabled={(date) => {
            const ds = format(date, "yyyy-MM-dd");
            return (!!min && ds < min) || !!isDateDisabled?.(ds);
          }}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}
