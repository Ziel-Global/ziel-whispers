import { useState } from "react";
import { ChevronDown, Check } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  WEEKDAYS,
  WORKING_DAY_COUNT_OPTIONS,
  getWeekdayShortName,
} from "@/lib/workingDays";

export interface WorkingDaysSelectorProps {
  workingDaysCount: number;
  selectedDays: number[];
  onCountChange: (count: number) => void;
  onSelectedDaysChange: (days: number[]) => void;
  disabled?: boolean;
  required?: boolean;
  /** Visual style: "default" matches standard forms (EmployeeNew), "profile" matches Admin User Detail Profile tab. */
  variant?: "default" | "profile";
  countError?: string;
  daysError?: string;
  className?: string;
}

const profileTriggerClass =
  "h-10 rounded-[9px] border-black/10 bg-[#FBFBFA] px-[11px] text-[12.5px] font-medium text-[#3F3F45] focus:ring-[3px] focus:ring-[#EB5A1E]/10 data-[placeholder]:text-[#3F3F45]";

export function WorkingDaysSelector({
  workingDaysCount,
  selectedDays,
  onCountChange,
  onSelectedDaysChange,
  disabled = false,
  required = false,
  variant = "default",
  countError,
  daysError,
  className,
}: WorkingDaysSelectorProps) {
  const [open, setOpen] = useState(false);

  const normalizedSelected = Array.from(
    new Set(selectedDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  ).sort((a, b) => a - b);

  const isExactMatch = normalizedSelected.length === workingDaysCount;

  const toggleDay = (dayValue: number) => {
    if (disabled) return;
    if (normalizedSelected.includes(dayValue)) {
      onSelectedDaysChange(normalizedSelected.filter((d) => d !== dayValue));
    } else {
      onSelectedDaysChange([...normalizedSelected, dayValue].sort((a, b) => a - b));
    }
  };

  const summaryText =
    normalizedSelected.length === 0
      ? "Select working days"
      : normalizedSelected.map(getWeekdayShortName).join(", ");

  const isProfile = variant === "profile";
  const labelClass = isProfile
    ? "text-[11.5px] font-bold text-[#39393F] mb-[7px] block"
    : "text-sm font-medium leading-none mb-2 block";

  return (
    <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-4", isProfile && "gap-3.5", className)}>
      {/* Left Control: Number of Working Days (1 to 7) */}
      <div className="min-w-0">
        <label className={labelClass}>
          Number of Working Days {required && <span className="text-destructive">*</span>}
        </label>
        <Select
          value={String(workingDaysCount)}
          onValueChange={(v) => onCountChange(Number(v))}
          disabled={disabled}
        >
          <SelectTrigger className={cn(isProfile && profileTriggerClass)}>
            <SelectValue placeholder="Select days" />
          </SelectTrigger>
          <SelectContent>
            {WORKING_DAY_COUNT_OPTIONS.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n} {n === 1 ? "Day" : "Days"} / week
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {countError && (
          <p className="text-[0.8rem] font-medium text-destructive mt-1.5">{countError}</p>
        )}
      </div>

      {/* Right Control: Specific Working Days (Sunday through Saturday) */}
      <div className="min-w-0">
        <div className={cn("flex items-center justify-between", isProfile ? "mb-[7px]" : "mb-2")}>
          <label className={cn(isProfile ? "text-[11.5px] font-bold text-[#39393F]" : "text-sm font-medium leading-none")}>
            Specific Working Days {required && <span className="text-destructive">*</span>}
          </label>
          <span
            className={cn(
              "text-[11px] font-semibold px-1.5 py-0.5 rounded",
              isExactMatch
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
            )}
          >
            {normalizedSelected.length}/{workingDaysCount}
          </span>
        </div>

        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              className={cn(
                "w-full justify-between font-normal",
                isProfile ? profileTriggerClass : "h-10 px-3 text-sm",
                normalizedSelected.length === 0 && "text-muted-foreground",
                !isExactMatch && !disabled && "border-amber-400"
              )}
            >
              <span className="truncate text-left">{summaryText}</span>
              <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-2" align="start">
            <div className="px-2 py-1.5 text-xs text-muted-foreground border-b mb-1 flex items-center justify-between">
              <span>Pick {workingDaysCount} {workingDaysCount === 1 ? "day" : "days"}</span>
              <span className={cn("font-semibold", isExactMatch ? "text-emerald-600" : "text-amber-600")}>
                {normalizedSelected.length}/{workingDaysCount}
              </span>
            </div>
            <div className="space-y-0.5">
              {WEEKDAYS.map((day) => {
                const checked = normalizedSelected.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleDay(day.value)}
                    className={cn(
                      "w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-sm transition-colors",
                      checked
                        ? "bg-primary/10 text-foreground font-medium"
                        : "hover:bg-muted text-foreground"
                    )}
                  >
                    <span>{day.label}</span>
                    <span
                      className={cn(
                        "h-4 w-4 rounded border flex items-center justify-center transition-colors",
                        checked
                          ? "bg-primary border-primary text-primary-foreground"
                          : "border-muted-foreground/40 bg-background"
                      )}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>

        {daysError ? (
          <p className="text-[0.8rem] font-medium text-destructive mt-1.5">{daysError}</p>
        ) : !isExactMatch ? (
          <p className="text-[11px] text-amber-600 mt-1.5">
            Select exactly {workingDaysCount} {workingDaysCount === 1 ? "day" : "days"} to match the count.
          </p>
        ) : null}
      </div>
    </div>
  );
}
