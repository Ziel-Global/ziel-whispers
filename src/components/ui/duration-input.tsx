import React from "react";
import { Input } from "@/components/ui/input";
import {
  decimalHoursToHoursAndMinutes,
  hoursAndMinutesToDecimal,
} from "@/lib/taskTimer";
import { cn } from "@/lib/utils";

export interface DurationInputProps {
  value: number;
  onChange: (decimalHours: number) => void;
  maxHours?: number;
  disabled?: boolean;
  inputClassName?: string;
  className?: string;
}

/**
 * Paired Hours + Minutes duration input that reads and emits
 * exact 4-decimal hours (e.g., 1h 20m <-> 1.3333).
 */
export function DurationInput({
  value,
  onChange,
  maxHours = 24,
  disabled = false,
  inputClassName,
  className,
}: DurationInputProps) {
  const { hours, minutes } = decimalHoursToHoursAndMinutes(Number(value) || 0, maxHours);

  const handleHoursChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value === "" ? 0 : Math.floor(Number(e.target.value));
    const nextH = Number.isNaN(raw) ? 0 : Math.max(0, Math.min(maxHours, raw));
    const nextM = nextH >= maxHours ? 0 : minutes;
    onChange(hoursAndMinutesToDecimal(nextH, nextM, maxHours));
  };

  const handleMinutesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value === "" ? 0 : Math.floor(Number(e.target.value));
    const nextM = Number.isNaN(raw) ? 0 : Math.max(0, Math.min(59, raw));
    onChange(hoursAndMinutesToDecimal(hours, nextM, maxHours));
  };

  return (
    <div className={cn("grid grid-cols-2 gap-2", className)}>
      <div className="relative">
        <Input
          type="number"
          min={0}
          max={maxHours}
          step={1}
          value={hours}
          onChange={handleHoursChange}
          disabled={disabled}
          aria-label="Hours"
          className={cn("pe-9 tabular-nums", inputClassName)}
        />
        <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs font-medium text-muted-foreground">
          h
        </span>
      </div>
      <div className="relative">
        <Input
          type="number"
          min={0}
          max={59}
          step={1}
          value={hours >= maxHours ? 0 : minutes}
          onChange={handleMinutesChange}
          disabled={disabled || hours >= maxHours}
          aria-label="Minutes"
          className={cn("pe-9 tabular-nums", inputClassName)}
        />
        <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs font-medium text-muted-foreground">
          m
        </span>
      </div>
    </div>
  );
}
