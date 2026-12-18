import React from "react";
import { useTranslation } from "react-i18next";
import { formatDecimal } from "@/lib/utils";
import { formatHours, formatPercent, toArabicDigits } from "@/lib/formatters";
import { PortalSectionCard } from "@/components/portal/PortalSectionCard";
import { RecentWorkLogsChart } from "./RecentWorkLogsChart";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
} from "recharts";

export interface PersonalTimeBreakdownWidgetProps {
  hoursByProject: { project: string; hours: number }[];
  hoursByCategory: { category: string; hours: number }[];
  recentDailyHours?: { date: string; hours: number }[];
  shiftHours?: number;
}

const COLORS = [
  "#17171A",
  "hsl(var(--primary))",
  "#3B82F6",
  "#236A41",
  "#8B5CF6",
  "#F59E0B",
  "#EC4899",
  "#64748B",
];

export function PersonalTimeBreakdownWidget({
  hoursByProject,
  hoursByCategory,
  recentDailyHours = [],
  shiftHours = 8,
}: PersonalTimeBreakdownWidgetProps) {
  const { t } = useTranslation("dashboard");
  const totalProjectHours = hoursByProject.reduce((s, p) => s + p.hours, 0);
  const totalCategoryHours = hoursByCategory.reduce((s, c) => s + c.hours, 0);

  return (
    <div className="space-y-4">
      {/* Row 1: Recent 7-Workday Logs Chart + Time by Project Donut */}
      <div
        className={`grid grid-cols-1 ${
          recentDailyHours.length > 0 ? "lg:grid-cols-2" : "lg:grid-cols-1"
        } gap-4 items-stretch`}
      >
        {recentDailyHours.length > 0 && (
          <RecentWorkLogsChart recentDailyHours={recentDailyHours} shiftHours={shiftHours} />
        )}

        {/* Time by Project Donut (Existing chart preserved & restyled) */}
        <PortalSectionCard
          title={t("employee.timeBreakdown.timeByProject")}
          subtitle={t("employee.timeBreakdown.totalHours", {
            hours: formatHours(totalProjectHours, 1),
          })}
          className="flex flex-col justify-between"
        >
          {hoursByProject.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-[12px] text-[#66666d] rounded-[12px] border border-dashed border-[#d9d9dd]">
              {t("employee.timeBreakdown.noProjectHours")}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-4 my-1">
              <div className="w-44 h-44 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={hoursByProject}
                      dataKey="hours"
                      nameKey="project"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={3}
                    >
                      {hoursByProject.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: any) => [
                        `${toArabicDigits(formatDecimal(Number(value)))} ${t(
                          "employee.timeBreakdown.hoursLabel"
                        )}`,
                        t("employee.timeBreakdown.effort"),
                      ]}
                      contentStyle={{
                        backgroundColor: "rgba(23, 23, 26, 0.95)",
                        borderRadius: "8px",
                        color: "#fff",
                        fontSize: "12px",
                        border: "none",
                      }}
                      itemStyle={{ color: "#fff" }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="flex-1 space-y-1.5 w-full overflow-y-auto max-h-48 pe-2">
                {hoursByProject.map((item, idx) => {
                  const pct =
                    totalProjectHours > 0
                      ? Math.round((item.hours / totalProjectHours) * 100)
                      : 0;
                  return (
                    <div
                      key={item.project}
                      className="flex items-center justify-between text-[12px] py-1 border-b border-[#ebebeb] dark:border-border last:border-b-0"
                    >
                      <div className="flex items-center gap-2 truncate pe-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                        />
                        <span className="truncate text-[#17171a] dark:text-foreground font-medium">
                          {item.project}
                        </span>
                      </div>
                      <span className="text-[#66666d] shrink-0 font-medium tabular-nums">
                        {formatHours(item.hours, 1)} ({formatPercent(pct)})
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </PortalSectionCard>
      </div>

      {/* Row 2: Work Mix by Category Bar Chart (Existing chart preserved & restyled) */}
      <PortalSectionCard
        title={t("employee.timeBreakdown.workMixByCategory")}
        subtitle={t("employee.timeBreakdown.totalHours", {
          hours: formatHours(totalCategoryHours, 1),
        })}
      >
        {hoursByCategory.length === 0 ? (
          <div className="h-44 flex items-center justify-center text-[12px] text-[#66666d] rounded-[12px] border border-dashed border-[#d9d9dd]">
            {t("employee.timeBreakdown.noCategoryHours")}
          </div>
        ) : (
          <div className="h-56 w-full pt-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={hoursByCategory}
                layout="vertical"
                margin={{ top: 5, right: 30, left: 40, bottom: 5 }}
              >
                <XAxis type="number" hide />
                <YAxis
                  dataKey="category"
                  type="category"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: "#66666d" }}
                  width={100}
                />
                <Tooltip
                  formatter={(value: any) => [
                    `${toArabicDigits(formatDecimal(Number(value)))} ${t(
                      "employee.timeBreakdown.hoursLabel"
                    )}`,
                    t("employee.timeBreakdown.hours"),
                  ]}
                  contentStyle={{
                    backgroundColor: "rgba(23, 23, 26, 0.95)",
                    borderRadius: "8px",
                    color: "#fff",
                    fontSize: "12px",
                    border: "none",
                  }}
                />
                <Bar dataKey="hours" fill="hsl(var(--primary))" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </PortalSectionCard>
    </div>
  );
}
