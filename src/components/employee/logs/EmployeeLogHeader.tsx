import React from "react";
import { useTranslation } from "react-i18next";
import { List } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface EmployeeLogHeaderProps {
  onOpenHistory: () => void;
}

export function EmployeeLogHeader({ onOpenHistory }: EmployeeLogHeaderProps) {
  const { t } = useTranslation("logs");

  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-[clamp(24px,2.4vw,30px)] font-semibold tracking-[-0.03em] leading-[1.18]">
          {t("submit.title")}
        </h1>
        <p className="text-[13px] text-[#66666d] dark:text-muted-foreground mt-1 leading-[1.5]">
          Add a work entry, then submit it for the selected day.
        </p>
      </div>

      <Button
        type="button"
        variant="outline"
        onClick={onOpenHistory}
        className="h-[38px] rounded-[10px] px-3.5 text-[12.5px] font-medium border-[#ebebeb] dark:border-border bg-white dark:bg-card hover:bg-[#f9f9f8] dark:hover:bg-muted text-[#17171a] dark:text-foreground shrink-0"
      >
        <List className="h-4 w-4 me-2 text-[#66666d]" />
        {t("myLogs.title", { defaultValue: "My Log History" })}
      </Button>
    </div>
  );
}
