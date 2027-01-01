import React from "react";
import { cn } from "@/lib/utils";

export type PortalBadgeTone = "positive" | "pending" | "negative" | "neutral" | "dark";
export type PortalStatusTone = PortalBadgeTone;

export interface PortalStatusBadgeProps {
  tone?: PortalBadgeTone;
  children: React.ReactNode;
  className?: string;
}

const TONE_STYLES: Record<PortalBadgeTone, string> = {
  positive: "bg-[#dff6e4] text-[#236a41] dark:bg-emerald-950/60 dark:text-emerald-300",
  pending: "bg-primary/10 text-primary",
  negative: "bg-[#fcecee] text-[#a32f34] dark:bg-red-950/60 dark:text-red-300",
  neutral: "bg-[#f6f5f3] text-[#66666d] dark:bg-muted dark:text-muted-foreground",
  dark: "bg-[#303033] text-white",
};

const INDICATOR_STYLES: Record<PortalBadgeTone, string> = {
  positive: "w-[5px] h-[5px] rounded-full bg-current",
  pending: "w-[5px] h-[5px] rounded-full border border-current bg-transparent",
  negative: "w-[6px] h-[2px] rounded-[1px] bg-current",
  neutral: "w-[5px] h-[5px] rounded-full bg-current",
  dark: "w-[5px] h-[5px] rounded-full bg-current",
};

export function PortalStatusBadge({
  tone = "neutral",
  children,
  className,
}: PortalStatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[5px] rounded-full px-[9px] py-[4px] text-[11px] font-medium leading-[1.3] whitespace-nowrap",
        TONE_STYLES[tone],
        className
      )}
    >
      <span className={cn("shrink-0", INDICATOR_STYLES[tone])} aria-hidden="true" />
      {children}
    </span>
  );
}
