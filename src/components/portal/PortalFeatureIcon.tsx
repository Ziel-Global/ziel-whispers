import React from "react";
import { cn } from "@/lib/utils";

export type PortalIconTone = "neutral" | "brand" | "success" | "dark" | "heroDark" | "warning";

export interface PortalFeatureIconProps {
  tone?: PortalIconTone;
  size?: "sm" | "md";
  children: React.ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<PortalIconTone, string> = {
  neutral: "bg-[#f9f9f8] text-[#66666d] dark:bg-muted dark:text-muted-foreground",
  brand: "bg-primary/10 text-primary",
  success: "bg-[#dff6e4] text-[#236a41] dark:bg-emerald-950/60 dark:text-emerald-300",
  warning: "bg-[#fdf3e3] text-[#a9720b] dark:bg-amber-950/60 dark:text-amber-300",
  dark: "bg-[#17171a] text-white dark:bg-white dark:text-[#17171a]",
  heroDark: "bg-[#30251f] text-[#ffb38f]",
};

const SIZE_CLASSES: Record<"sm" | "md", string> = {
  sm: "w-[29px] h-[29px] rounded-[8px]",
  md: "w-[36px] h-[36px] rounded-[9px]",
};

export function PortalFeatureIcon({
  tone = "neutral",
  size = "md",
  children,
  className,
}: PortalFeatureIconProps) {
  return (
    <span
      className={cn(
        "inline-grid shrink-0 place-items-center",
        SIZE_CLASSES[size],
        TONE_CLASSES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
