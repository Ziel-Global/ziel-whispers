import React from "react";
import { useTranslation } from "react-i18next";
import { formatHours, formatNumber, formatPercent } from "@/lib/formatters";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell } from "recharts";
import { AnalyticsChartCard } from "@/components/analytics/AnalyticsChartCard";
import { formatDecimal } from "@/lib/utils";

interface CategoryDistributionItem {
  name: string;
  hours: number;
}

interface DepartmentCategoryChartProps {
  data: CategoryDistributionItem[];
  isLoading?: boolean;
}

const CATEGORY_COLORS = [
  "#3b82f6", // Blue
  "#10b981", // Emerald
  "#8b5cf6", // Purple
  "#f59e0b", // Amber
  "#06b6d4", // Cyan
  "#ec4899", // Pink
  "#64748b", // Slate
];

export function DepartmentCategoryChart({ data, isLoading }: DepartmentCategoryChartProps) {
  const { t } = useTranslation("analytics");
  const totalHours = data.reduce((sum, item) => sum + item.hours, 0);

  const tableContent = (
    <div className="w-full overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b text-start text-muted-foreground">
            <th className="py-2 font-medium">{t("department.categoryChart.category")}</th>
            <th className="py-2 text-end font-medium">{t("department.categoryChart.hours")}</th>
            <th className="py-2 text-end font-medium">{t("department.categoryChart.share")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-black/[0.04] dark:divide-white/[0.04]">
          {data.map((item, idx) => (
            <tr key={item.name} className="hover:bg-black/[0.02]">
              <td className="py-2 font-medium text-foreground flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block"
                  style={{ backgroundColor: CATEGORY_COLORS[idx % CATEGORY_COLORS.length] }}
                />
                {item.name}
              </td>
              <td className="py-2 text-end font-mono text-muted-foreground">{formatHours(item.hours, 1)}</td>
              <td className="py-2 text-end font-mono font-medium text-foreground">
                {totalHours > 0 ? formatPercent(Math.round((item.hours / totalHours) * 100)) : formatPercent(0)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <AnalyticsChartCard
      question={t("department.categoryChart.question")}
      title={t("department.categoryChart.title")}
      subtitle={t("department.categoryChart.subtitle", { hours: formatNumber(Number(formatDecimal(totalHours))) })}
      formula={t("department.categoryChart.formula")}
      target={t("department.categoryChart.target")}
      targetMet={true}
      isLoading={isLoading}
      isEmpty={data.length === 0}
      emptyMessage={t("department.categoryChart.empty")}
      tableContent={tableContent}
    >
      <div className="h-[220px] w-full mt-2">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 5, right: 20, left: 20, bottom: 5 }}>
            <XAxis type="number" unit="h" tick={{ fontSize: 11 }} />
            <YAxis
              type="category"
              dataKey="name"
              width={100}
              tick={{ fontSize: 11 }}
              tickLine={false}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0];
                const hrs = p.value as number;
                const pct = totalHours > 0 ? Math.round((hrs / totalHours) * 100) : 0;
                return (
                  <div className="p-2 bg-popover border border-border shadow-md rounded-lg text-xs space-y-1">
                    <p className="font-semibold text-foreground">{p.payload.name}</p>
                    <p className="text-muted-foreground">
                      {t("department.categoryChart.hoursLabel")}{" "}
                      <span className="font-mono font-semibold text-foreground">{formatHours(hrs, 1)}</span> ({formatPercent(pct)})
                    </p>
                  </div>
                );
              }}
            />
            <Bar dataKey="hours" radius={[0, 4, 4, 0]}>
              {data.map((_, idx) => (
                <Cell key={`cell-${idx}`} fill={CATEGORY_COLORS[idx % CATEGORY_COLORS.length]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </AnalyticsChartCard>
  );
}

