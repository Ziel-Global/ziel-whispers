import React from "react";
import { useTranslation } from "react-i18next";

type RequestTab = "leave" | "wfh" | "corrections";

export interface EmployeeRequestsHeaderProps {
  activeTab: RequestTab;
  onTabChange: (tab: RequestTab) => void;
  showCorrections?: boolean;
}

export function EmployeeRequestsHeader({
  activeTab,
  onTabChange,
  showCorrections,
}: EmployeeRequestsHeaderProps) {
  const { t } = useTranslation("leave");

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[clamp(24px,2.4vw,30px)] font-semibold tracking-[-0.03em] leading-[1.18]">
          {t("my.title")}
        </h1>
        <p className="text-[13px] text-[#66666d] dark:text-muted-foreground mt-1 leading-[1.5]">
          Apply for leave, request remote work and check the outcome.
        </p>
      </div>

      {/* Minimalist Segmented Switcher */}
      <div
        role="tablist"
        aria-label="Request types"
        className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[#f6f5f3] dark:bg-muted/70 border border-[#ebebeb] dark:border-border"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "leave"}
          onClick={() => onTabChange("leave")}
          className={`px-3.5 py-1.5 rounded-[7px] text-[12.5px] font-medium transition-all ${
            activeTab === "leave"
              ? "bg-white dark:bg-card text-[#17171a] dark:text-foreground shadow-xs font-semibold"
              : "text-[#66666d] hover:text-[#17171a] dark:text-muted-foreground dark:hover:text-foreground"
          }`}
        >
          {t("my.tabs.leave")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "wfh"}
          onClick={() => onTabChange("wfh")}
          className={`px-3.5 py-1.5 rounded-[7px] text-[12.5px] font-medium transition-all ${
            activeTab === "wfh"
              ? "bg-white dark:bg-card text-[#17171a] dark:text-foreground shadow-xs font-semibold"
              : "text-[#66666d] hover:text-[#17171a] dark:text-muted-foreground dark:hover:text-foreground"
          }`}
        >
          {t("my.tabs.wfh")}
        </button>
        {showCorrections && (
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "corrections"}
          onClick={() => onTabChange("corrections")}
          className={`px-3.5 py-1.5 rounded-[7px] text-[12.5px] font-medium transition-all ${
            activeTab === "corrections"
              ? "bg-white dark:bg-card text-[#17171a] dark:text-foreground shadow-xs font-semibold"
              : "text-[#66666d] hover:text-[#17171a] dark:text-muted-foreground dark:hover:text-foreground"
          }`}
        >
          {t("my.tabs.corrections", { defaultValue: "Missed logs & corrections" })}
        </button>
        )}
      </div>
    </div>
  );
}
