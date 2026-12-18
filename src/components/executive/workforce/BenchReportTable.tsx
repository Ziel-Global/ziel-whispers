import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Briefcase, UserCheck } from "lucide-react";
import { getInitials } from "@/lib/utils";
import { formatHours, formatNumber, formatPercent } from "@/lib/formatters";

interface BenchReportTableProps {
  benchList: {
    id: string;
    name: string;
    department: string;
    avatarUrl?: string | null;
    loggedHours: number;
    netCapacity: number;
    utilizationRate: number;
  }[];
}

export function BenchReportTable({ benchList }: BenchReportTableProps) {
  const { t } = useTranslation(["executive", "common"]);
  const pct30 = formatPercent(30);

  return (
    <Card className="p-4 border border-black/[0.08] dark:border-white/[0.08] rounded-xl bg-card">
      <div className="flex items-center justify-between pb-3 border-b">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-md bg-blue-50 text-blue-600 dark:bg-blue-950/40">
            <Briefcase className="h-4 w-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-foreground">
              {t("executive:workforce.bench.title", { pct: pct30 })}
            </h4>
            <p className="text-[11px] text-muted-foreground">
              {t("executive:workforce.bench.subtitle")}
            </p>
          </div>
        </div>
        <Badge variant="secondary" className="text-[10px]">
          {t("executive:workforce.bench.availableMembers", { count: formatNumber(benchList.length) })}
        </Badge>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-start text-muted-foreground">
              <th className="py-2 font-medium text-start">{t("executive:workforce.bench.colEmployee")}</th>
              <th className="py-2 font-medium text-start">{t("executive:workforce.bench.colDepartment")}</th>
              <th className="py-2 font-medium text-end">{t("executive:workforce.bench.colLoggedHours")}</th>
              <th className="py-2 font-medium text-end">{t("executive:workforce.bench.colCapacity")}</th>
              <th className="py-2 font-medium text-end">{t("executive:workforce.bench.colFreeCapacity")}</th>
              <th className="py-2 font-medium text-end">{t("executive:workforce.bench.colStatus")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.04] dark:divide-white/[0.04]">
            {benchList.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-muted-foreground">
                  <UserCheck className="h-6 w-6 text-emerald-500 mx-auto mb-1 opacity-80" />
                  {t("executive:workforce.bench.empty", { pct: pct30 })}
                </td>
              </tr>
            ) : (
              benchList.map((m) => {
                const freeHours = Math.max(0, m.netCapacity - m.loggedHours);
                const freePercent = m.netCapacity > 0 ? Math.round((freeHours / m.netCapacity) * 100) : 0;

                return (
                  <tr key={m.id} className="hover:bg-black/[0.015] dark:hover:bg-white/[0.015]">
                    <td className="py-2.5 font-semibold text-foreground">
                      <div className="flex items-center gap-2">
                        <Avatar className="h-6 w-6">
                          <AvatarImage src={m.avatarUrl || undefined} />
                          <AvatarFallback className="text-[9px]">{getInitials(m.name)}</AvatarFallback>
                        </Avatar>
                        <span>{m.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 text-muted-foreground">{m.department}</td>
                    <td className="py-2.5 text-end">{formatHours(m.loggedHours, 0)}</td>
                    <td className="py-2.5 text-end">{formatHours(m.netCapacity, 0)}</td>
                    <td className="py-2.5 text-end font-medium text-blue-600">
                      {formatHours(freeHours, 0)} ({formatPercent(freePercent)})
                    </td>
                    <td className="py-2.5 text-end">
                      <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                        {t("executive:workforce.bench.available")}
                      </Badge>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

