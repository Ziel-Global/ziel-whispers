import React from "react";
import { cn } from "@/lib/utils";

export interface PortalSectionCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  headerClassName?: string;
}

export function PortalSectionCard({
  title,
  subtitle,
  badge,
  action,
  children,
  className,
  headerClassName,
}: PortalSectionCardProps) {
  return (
    <section
      className={cn(
        "rounded-[14px] border border-[#ebebeb] dark:border-border bg-card p-5 min-w-0",
        className
      )}
    >
      {(title || subtitle || action || badge) && (
        <header
          className={cn(
            "flex flex-wrap items-center justify-between gap-x-3.5 gap-y-2 mb-3.5",
            headerClassName
          )}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {title && (
                <h2 className="text-[16px] font-semibold tracking-[-0.016em] leading-[1.3]">
                  {title}
                </h2>
              )}
              {badge}
            </div>
            {subtitle && (
              <p className="mt-0.5 text-[12px] text-[#66666d] dark:text-muted-foreground leading-[1.42]">
                {subtitle}
              </p>
            )}
          </div>
          {action && <div className="shrink-0 ms-auto">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
