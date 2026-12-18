import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { healthPill } from "@/lib/adminProjectNav";
import { formatDate, formatHours, formatNumber, formatPercent } from "@/lib/formatters";

type RangeKey = "14d" | "30d" | "90d" | "all";

const RANGE_OPTIONS: { key: RangeKey; labelKey: string; days?: number }[] = [
  { key: "14d", labelKey: "insights.range14d", days: 14 },
  { key: "30d", labelKey: "insights.range30d", days: 30 },
  { key: "90d", labelKey: "insights.range90d", days: 90 },
  { key: "all", labelKey: "insights.rangeAll" },
];

function healthScore(status?: string | null) {
  if (status === "on_track") return 3;
  if (status === "at_risk" || status === "needs_attention") return 2;
  return 1;
}

function statusBarColor(status?: string | null) {
  if (status === "on_track") return "#22A055";
  if (status === "at_risk" || status === "needs_attention") return "#EB5A1E";
  return "#E5484D";
}

type Props = {
  latestHealth: any;
  hoursByMember: { name: string; hours: number }[];
  healthTrend: any[];
  progressPct: number;
};

export function AdminProgressPanel({
  latestHealth,
  hoursByMember,
  healthTrend,
  progressPct,
}: Props) {
  const { t, i18n } = useTranslation(["projectDetail", "common"]);
  const [range, setRange] = useState<RangeKey>("30d");

  const healthLabelFor = (status?: string | null) => {
    const pill = healthPill(status);
    return status ? t(`health.${status}`, pill.label) : t("health.not_assessed");
  };

  const loggedTotal = (hoursByMember || []).reduce((s, m) => s + Number(m.hours || 0), 0);
  const plannedHours = Number(latestHealth?.planned_hours || 0);
  const tasksTotal = Number(latestHealth?.tasks_total || 0);
  const overdue = Number(latestHealth?.tasks_overdue || 0);
  const deliveryPct =
    latestHealth && tasksTotal > 0
      ? Math.max(0, Math.min(100, Math.round(100 - (100 * overdue) / Math.max(tasksTotal, 1))))
      : null;

  const visibleTrend = useMemo(() => {
    if (!healthTrend || healthTrend.length === 0) return [];
    const opt = RANGE_OPTIONS.find((r) => r.key === range);
    if (!opt?.days || healthTrend.length <= opt.days) return healthTrend;
    return healthTrend.slice(-opt.days);
  }, [healthTrend, range]);

  const trendStats = useMemo(() => {
    const total = visibleTrend.length;
    let onTrack = 0;
    let atRisk = 0;
    let critical = 0;
    visibleTrend.forEach((s: any) => {
      const score = healthScore(s.health_status);
      if (score === 3) onTrack += 1;
      else if (score === 2) atRisk += 1;
      else critical += 1;
    });
    return { total, onTrack, atRisk, critical };
  }, [visibleTrend]);

  const chartData = useMemo(
    () =>
      visibleTrend.map((s: any) => {
        const d = new Date(s.snapshot_date + "T00:00:00");
        return {
          date: formatDate(d, "MMM d"),
          fullDate: formatDate(d, "MMM d, yyyy"),
          score: healthScore(s.health_status),
          status: s.health_status,
          tasksComplete: s.tasks_complete,
          tasksTotal: s.tasks_total,
          tasksOverdue: s.tasks_overdue,
          openBlockers: s.open_blockers,
        };
      }),
    [visibleTrend, i18n.language]
  );

  const rangeSubtitle = useMemo(() => {
    if (visibleTrend.length === 0) return "";
    const first = formatDate(new Date(visibleTrend[0].snapshot_date + "T00:00:00"), "MMM d");
    const last = formatDate(
      new Date(visibleTrend[visibleTrend.length - 1].snapshot_date + "T00:00:00"),
      "MMM d, yyyy"
    );
    const dayText = t("common.dayCount", { count: visibleTrend.length }).replace(
      String(visibleTrend.length),
      formatNumber(visibleTrend.length)
    );
    return `${first} – ${last} · ${dayText}`;
  }, [visibleTrend, i18n.language, t]);

  const currentStatusKey =
    latestHealth?.health_status || visibleTrend[visibleTrend.length - 1]?.health_status;
  const currentPill = healthPill(currentStatusKey);

  const tiles = [
    {
      label: t("insights.progress"),
      value: formatPercent(Math.round(progressPct)),
      sub:
        latestHealth != null
          ? t("insights.tasksFraction", {
              complete: formatNumber(latestHealth.tasks_complete ?? 0),
              total: formatNumber(latestHealth.tasks_total ?? 0),
            })
          : t("insights.phaseAverage"),
    },
    {
      label: t("insights.workload"),
      value: formatHours(Math.round(loggedTotal * 10) / 10, (Math.round(loggedTotal * 10) / 10) % 1 === 0 ? 0 : 1),
      sub: t("insights.hoursLogged"),
    },
    {
      label: t("insights.time"),
      value: latestHealth != null ? formatHours(plannedHours, 1) : "—",
      sub: t("insights.plannedHours"),
    },
    {
      label: t("insights.delivery"),
      value: deliveryPct != null ? formatPercent(deliveryPct) : "—",
      sub:
        overdue > 0
          ? t("insights.overdueCount", { count: formatNumber(overdue) })
          : t("common.onSchedule"),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="text-[18px] font-bold text-[#17171A]">{t("insights.progress")}</div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="bg-white border border-black/[0.08] rounded-[14px] p-5 min-w-0"
          >
            <div className="text-xs font-semibold text-[#8B8B92]">{tile.label}</div>
            <div className="text-[26px] font-bold text-[#17171A] mt-2 leading-none">{tile.value}</div>
            <div className="text-[11.5px] text-[#8B8B92] mt-2.5">{tile.sub}</div>
          </div>
        ))}
      </div>

      {healthTrend.length > 1 && (
        <div className="bg-white border border-black/[0.08] rounded-[14px] p-5">
          {/* Header + range switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[15px] font-bold text-[#17171A]">{t("insights.healthTrend")}</span>
                  <span
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                    style={{ background: currentPill.bg, color: currentPill.color }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: currentPill.color }}
                    />
                    {healthLabelFor(currentStatusKey)}
                  </span>
                </div>
                <div className="text-[11.5px] text-[#8B8B92] mt-0.5">{rangeSubtitle}</div>
              </div>
            </div>

            <div className="inline-flex items-center bg-[#F6F5F3] p-0.5 rounded-[9px] border border-black/[0.05]">
              {RANGE_OPTIONS.map((opt) => {
                const active = range === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setRange(opt.key)}
                    className={`px-2.5 py-1 text-[11.5px] font-semibold rounded-[7px] transition-all ${
                      active
                        ? "bg-white text-[#17171A] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                        : "text-[#8B8B92] hover:text-[#4B4B52]"
                    }`}
                  >
                    {t(opt.labelKey)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Breakdown summary */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px] mb-3">
            {[
              { label: t("health.on_track"), count: trendStats.onTrack, color: "#22A055" },
              { label: t("health.at_risk"), count: trendStats.atRisk, color: "#EB5A1E" },
              { label: t("health.critical"), count: trendStats.critical, color: "#E5484D" },
            ].map((item) => {
              const pct =
                trendStats.total > 0 ? Math.round((item.count / trendStats.total) * 100) : 0;
              return (
                <div key={item.label} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: item.color }}
                  />
                  <span className="text-[#6B6B72] font-medium">{item.label}</span>
                  <span className="font-bold text-[#17171A]">{t("common.daysShort", { count: formatNumber(item.count) })}</span>
                  <span className="text-[#9A9AA1] text-[11px]">({formatPercent(pct)})</span>
                </div>
              );
            })}
          </div>

          {/* Compact daily status timeline strip */}
          <div
            className="flex items-center gap-[2px] h-2.5 w-full mb-5 rounded-[4px] overflow-hidden"
            aria-label={t("insights.dailyHealthStrip")}
          >
            {visibleTrend.map((s: any) => {
              const dateLabel = formatDate(new Date(s.snapshot_date + "T00:00:00"), "MMM d, yyyy");
              return (
                <div
                  key={s.snapshot_date}
                  title={`${dateLabel} · ${healthLabelFor(s.health_status)}`}
                  className="flex-1 h-full rounded-[2px] opacity-85 hover:opacity-100 transition-opacity cursor-default"
                  style={{ background: statusBarColor(s.health_status) }}
                />
              );
            })}
          </div>

          {/* Stepped area chart */}
          <div className="h-[190px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="healthTrendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#EB5A1E" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="#EB5A1E" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="rgba(0,0,0,0.06)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: "#8B8B92" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={28}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "#6B6B72" }}
                  domain={[0.5, 3.5]}
                  ticks={[1, 2, 3]}
                  tickFormatter={(v) => (v === 3 ? t("health.on_track") : v === 2 ? t("health.at_risk") : t("health.critical"))}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                />
                <RechartsTooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload;
                    const pill = healthPill(row.status);
                    return (
                      <div className="bg-white border border-black/[0.08] rounded-[10px] px-3 py-2.5 shadow-[0_6px_20px_rgba(0,0,0,0.08)] text-[12px]">
                        <div className="font-bold text-[#17171A] mb-1.5">{row.fullDate}</div>
                        <span
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full"
                          style={{ background: pill.bg, color: pill.color }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ background: pill.color }}
                          />
                          {healthLabelFor(row.status)}
                        </span>
                        {(row.tasksTotal != null || row.tasksOverdue != null) && (
                          <div className="mt-2 pt-1.5 border-t border-black/[0.06] text-[11px] text-[#6B6B72] space-y-0.5">
                            {row.tasksTotal != null && (
                              <div>
                                {t("insights.tooltipTasks")} <span className="font-semibold text-[#17171A]">{formatNumber(row.tasksComplete ?? 0)}/{formatNumber(row.tasksTotal)}</span>
                              </div>
                            )}
                            {row.tasksOverdue != null && (
                              <div>
                                {t("insights.tooltipOverdue")} <span className="font-semibold text-[#17171A]">{formatNumber(row.tasksOverdue)}</span>
                              </div>
                            )}
                            {row.openBlockers != null && row.openBlockers > 0 && (
                              <div>
                                {t("insights.tooltipBlockers")} <span className="font-semibold text-[#E5484D]">{formatNumber(row.openBlockers)}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
                <Area
                  type="stepAfter"
                  dataKey="score"
                  stroke="#EB5A1E"
                  strokeWidth={2}
                  fill="url(#healthTrendFill)"
                  dot={false}
                  activeDot={{ r: 5, fill: "#EB5A1E", stroke: "#FFFFFF", strokeWidth: 2 }}
                  name={t("insights.health")}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
