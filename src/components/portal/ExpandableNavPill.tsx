import React from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

export interface ExpandableNavPillProps {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
}

export function ExpandableNavPill({
  to,
  label,
  icon: Icon,
  active,
}: ExpandableNavPillProps) {
  return (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      aria-label={label}
      title={active ? undefined : label}
      className={cn(
        "group relative inline-flex items-center justify-center min-h-[38px] rounded-[8px] border border-transparent text-[13px] whitespace-nowrap select-none transition-all duration-200 ease-out focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2",
        active
          ? "bg-[#17171a] text-white font-semibold px-3.5 gap-[7px] dark:bg-white dark:text-[#17171a]"
          : "bg-transparent text-[#66666d] hover:bg-white hover:text-[#17171a] focus-visible:bg-white focus-visible:text-[#17171a] px-2.5 hover:px-3.5 focus-visible:px-3.5 dark:text-muted-foreground dark:hover:bg-card dark:hover:text-foreground"
      )}
    >
      <Icon
        className={cn(
          "h-4 w-4 shrink-0 transition-colors",
          active
            ? "text-current"
            : "text-[#66666d] group-hover:text-[#17171a] group-focus-visible:text-[#17171a] dark:text-muted-foreground dark:group-hover:text-foreground"
        )}
      />
      <span
        className={cn(
          "overflow-hidden transition-all duration-200 ease-out",
          active
            ? "max-w-[180px] opacity-100"
            : "max-w-0 opacity-0 group-hover:max-w-[180px] group-hover:opacity-100 group-hover:ms-[7px] group-focus-visible:max-w-[180px] group-focus-visible:opacity-100 group-focus-visible:ms-[7px]"
        )}
      >
        {label}
      </span>
    </Link>
  );
}
