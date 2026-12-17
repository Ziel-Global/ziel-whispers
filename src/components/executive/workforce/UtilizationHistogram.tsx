import React from "react";
import { useTranslation } from "react-i18next";
import { AnalyticsChartCard } from "@/components/analytics/AnalyticsChartCard";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  Cell,
} from "recharts";
import { formatNumber, formatPercent, isArabicActive, toArabicDigits } from "@/lib/formatters";

interface UtilizationHistogramProps {
  histogram: {
    band: string;
    count: number;
    color: string;
  }[];
}

export function UtilizationHistogram({ histogram }: UtilizationHistogramProps) {
  const { t } = useTranslation(["executive", "common"]);

  const formatBand = (band: string) => {
    const localized = toArabicDigits(band);
    return isArabicActive() ? localized.replace(/%/g, "٪") : localized;
  };

  const localizedHistogram = histogram.map((h) => ({
    ...h,
    band: formatBand(h.band),
  }));

  return (
    <AnalyticsChartCard
      question={t("executive:workforce.histogram.question")}
      title={t("executive:workforce.histogram.title")}
      subtitle={t("executive:workforce.histogram.subtitle", { count: formatNumber(5) })}
      formula={t("executive:workforce.histogram.formula")}
      target={t("executive:workforce.histogram.target", { pct: formatPercent(80) })}
      targetMet={true}
      tableContent={
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-start text-muted-foreground">
              <th className="py-1.5 font-medium text-start">
                {t("executive:workforce.histogram.colBand")}
              </th>
              <th className="py-1.5 font-medium text-end">
                {t("executive:workforce.histogram.colTeamMembers")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.04]">
            {localizedHistogram.map((h, i) => (
              <tr key={i}>
                <td className="py-1.5 font-semibold">{h.band}</td>
                <td className="py-1.5 text-end">
                  {t("executive:workforce.histogram.membersCount", { count: formatNumber(h.count) })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={localizedHistogram} margin={{ top: 10, right: 15, left: -15, bottom: 5 }}>
            <XAxis dataKey="band" tick={{ fontSize: 11 }} />
            <YAxis
              allowDecimals={false}
              tick={{ fontSize: 11 }}
              tickFormatter={(v: number) => formatNumber(v)}
            />
            <RechartsTooltip
              contentStyle={{ fontSize: "11px", padding: "6px 10px", borderRadius: "8px" }}
              labelStyle={{ fontSize: "11px", fontWeight: 600, marginBottom: "2px" }}
              itemStyle={{ fontSize: "11px", padding: 0 }}
              formatter={(val: any) => [
                t("executive:workforce.histogram.staffTooltip", { count: formatNumber(Number(val)) }),
                t("executive:workforce.histogram.headcountLabel"),
              ]}
            />
            <Bar dataKey="count" radius={[4, 4, 0, 0]}>
              {localizedHistogram.map((entry, index) => (
                <Cell key={`cell-hist-${index}`} fill={entry.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </AnalyticsChartCard>
  );
}

