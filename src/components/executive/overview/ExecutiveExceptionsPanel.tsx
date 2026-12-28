import React from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertCircle, AlertTriangle, ArrowRight, ShieldAlert, CheckCircle2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { NeedsAttentionItem } from "@/hooks/useExecutiveAnalyticsData";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";

interface ExecutiveExceptionsPanelProps {
  items: NeedsAttentionItem[];
}

export function ExecutiveExceptionsPanel({ items }: ExecutiveExceptionsPanelProps) {
  const { t } = useTranslation(["executive", "common"]);
  const navigate = useNavigate();

  const localizeSubtitle = (subtitle: string) => {
    const baselineMatch = subtitle.match(/^Past baseline due date \((.+)\)$/);
    if (baselineMatch) {
      return t("executive:overview.exceptions.pastBaselineSubtitle", {
        date: formatDate(baselineMatch[1]),
      });
    }
    const blockedMatch = subtitle.match(/^Blocked for (\d+) days without resolution$/);
    if (blockedMatch) {
      return t("executive:overview.exceptions.blockedDaysSubtitle", {
        days: formatNumber(Number(blockedMatch[1])),
      });
    }
    return toArabicDigits(subtitle);
  };

  const localizeMetric = (metric: string) => {
    if (metric === "Delayed") {
      return t("executive:overview.exceptions.metricDelayed");
    }
    const staleMatch = metric.match(/^(\d+)d stale$/);
    if (staleMatch) {
      return t("executive:overview.exceptions.metricStaleDays", {
        days: formatNumber(Number(staleMatch[1])),
      });
    }
    return toArabicDigits(metric);
  };

  return (
    <Card className="zr-card p-4 flex flex-col justify-between">
      <div>
        {/* Panel Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#efeeec]">
          <div className="flex items-center gap-2.5">
            <div className="zr-ico-box red">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-[14px] font-semibold text-[#212225] tracking-tight">
                {t("executive:overview.exceptions.title")}
              </h3>
              <p className="text-[11.5px] text-[#74767a]">
                {t("executive:overview.exceptions.subtitle")}
              </p>
            </div>
          </div>

          <span className={`zr-pill ${items.length > 0 ? "orange" : "green"}`}>
            {t("executive:overview.exceptions.flaggedCount", { count: formatNumber(items.length) })}
          </span>
        </div>

        {/* Item List */}
        <div className="mt-1">
          {items.length === 0 ? (
            <div className="py-8 flex flex-col items-center justify-center text-center">
              <CheckCircle2 className="h-8 w-8 text-[#16a34a] mb-2 opacity-90" />
              <p className="text-xs font-semibold text-[#222225]">
                {t("executive:overview.exceptions.allHealthy")}
              </p>
              <p className="text-[11px] text-[#737579] mt-0.5">
                {t("executive:overview.exceptions.allHealthyDesc")}
              </p>
            </div>
          ) : (
            items.map((item) => {
              const isDanger = item.severity === "danger";

              return (
                <div key={item.id} className="zr-list-row">
                  <div className={`zr-ico-box ${isDanger ? "red" : "orange"}`}>
                    {isDanger ? (
                      <AlertCircle className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#222225] truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[#737579] truncate">
                      {localizeSubtitle(item.subtitle)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`zr-pill ${isDanger ? "red" : "amber"}`}>
                      {localizeMetric(item.metric)}
                    </span>

                    {item.linkUrl && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                        onClick={() => navigate(item.linkUrl!)}
                      >
                        <ArrowRight className="h-3.5 w-3.5 rtl-flip" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Footer Quick Links */}
      <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between text-xs">
        <span className="text-[11px] text-muted-foreground">
          {t("executive:overview.exceptions.autoEvaluated", { seconds: formatNumber(60) })}
        </span>
        <Button
          variant="link"
          size="sm"
          className="text-xs font-semibold h-auto p-0 text-primary gap-1"
          onClick={() => navigate("/projects")}
        >
          <span>{t("executive:overview.exceptions.viewAllProjects")}</span>
          <ArrowRight className="h-3 w-3 rtl-flip" />
        </Button>
      </div>
    </Card>
  );
}

