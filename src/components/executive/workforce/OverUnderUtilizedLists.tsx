import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Flame, Clock } from "lucide-react";
import { getInitials } from "@/lib/utils";
import { formatHours, formatNumber, formatPercent } from "@/lib/formatters";

interface OverUnderListsProps {
  overUtilized: {
    id: string;
    name: string;
    department: string;
    avatarUrl?: string | null;
    loggedHours: number;
    netCapacity: number;
    utilizationRate: number;
  }[];
  underUtilized: {
    id: string;
    name: string;
    department: string;
    avatarUrl?: string | null;
    loggedHours: number;
    netCapacity: number;
    utilizationRate: number;
  }[];
}

export function OverUnderUtilizedLists({ overUtilized, underUtilized }: OverUnderListsProps) {
  const { t } = useTranslation(["executive", "common"]);
  const pct85 = formatPercent(85);
  const pct70 = formatPercent(70);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* Over-Utilized List (Burnout Alert) */}
      <Card className="p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-card">
        <div className="flex items-center justify-between pb-3 border-b">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-md bg-rose-50 text-rose-600 dark:bg-rose-950/40">
              <Flame className="h-4 w-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-foreground">
                {t("executive:workforce.overUnder.overTitle", { pct: pct85 })}
              </h4>
              <p className="text-[11px] text-muted-foreground">
                {t("executive:workforce.overUnder.overSubtitle")}
              </p>
            </div>
          </div>
          <Badge variant="outline" className="text-rose-600 border-rose-200 text-[10px]">
            {t("executive:workforce.overUnder.staffCount", { count: formatNumber(overUtilized.length) })}
          </Badge>
        </div>

        <div className="divide-y divide-black/[0.04] dark:divide-white/[0.04] mt-1 max-h-64 overflow-y-auto">
          {overUtilized.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              {t("executive:workforce.overUnder.overEmpty", { pct: pct85 })}
            </div>
          ) : (
            overUtilized.map((u) => (
              <div key={u.id} className="py-2 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Avatar className="h-6 w-6">
                    <AvatarImage src={u.avatarUrl || undefined} />
                    <AvatarFallback className="text-[9px]">{getInitials(u.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">{u.name}</p>
                    <p className="text-[10px] text-muted-foreground truncate">{u.department}</p>
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <span className="font-bold text-rose-600">{formatPercent(u.utilizationRate)}</span>
                  <span className="text-[10px] text-muted-foreground block">
                    {formatHours(u.loggedHours, 0)} / {formatHours(u.netCapacity, 0)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Under-Utilized List (Bench Capacity) */}
      <Card className="p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-card">
        <div className="flex items-center justify-between pb-3 border-b">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-md bg-amber-50 text-amber-600 dark:bg-amber-950/40">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-foreground">
                {t("executive:workforce.overUnder.underTitle", { pct: pct70 })}
              </h4>
              <p className="text-[11px] text-muted-foreground">
                {t("executive:workforce.overUnder.underSubtitle")}
              </p>
            </div>
          </div>
          <Badge variant="outline" className="text-amber-600 border-amber-200 text-[10px]">
            {t("executive:workforce.overUnder.staffCount", { count: formatNumber(underUtilized.length) })}
          </Badge>
        </div>

        <div className="divide-y divide-black/[0.04] dark:divide-white/[0.04] mt-1 max-h-64 overflow-y-auto">
          {underUtilized.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              {t("executive:workforce.overUnder.underEmpty", { pct: pct70 })}
            </div>
          ) : (
            underUtilized.map((u) => (
              <div key={u.id} className="py-2 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Avatar className="h-6 w-6">
                    <AvatarImage src={u.avatarUrl || undefined} />
                    <AvatarFallback className="text-[9px]">{getInitials(u.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">{u.name}</p>
                    <p className="text-[10px] text-muted-foreground truncate">{u.department}</p>
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <span className="font-bold text-amber-600">{formatPercent(u.utilizationRate)}</span>
                  <span className="text-[10px] text-muted-foreground block">
                    {formatHours(u.loggedHours, 0)} / {formatHours(u.netCapacity, 0)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}

