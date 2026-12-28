import { useId } from "react";

export interface ZrChartSeries {
  name: string;
  data: number[];
  color?: string;
  area?: boolean;
  dashed?: boolean;
}

export interface ZrDonutEntry {
  name: string;
  value: number;
  color: string;
}

export interface ZrHBarEntry {
  name: string;
  value: number;
  tone?: "orange" | "green" | "blue" | "amber" | "red";
}

export function ZrLegend({
  items,
}: {
  items: { name: string; color: string }[];
}) {
  return (
    <div className="zr-legend">
      {items.map((s) => (
        <span key={s.name}>
          <i style={{ background: s.color }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

/**
 * Exact editorial SVG Line / Area chart matching Ziel_One_Admin_Redesign.html `lineChart()`.
 */
export function ZrLineChart({
  series,
  labels,
  width = 620,
  height = 226,
  max,
  min = 0,
  suffix = "",
  title = "Line chart",
}: {
  series: ZrChartSeries[];
  labels: string[];
  width?: number;
  height?: number;
  max?: number;
  min?: number;
  suffix?: string;
  title?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const L = 43;
  const R = 16;
  const T = 14;
  const Bot = 33;

  const allVals = series.flatMap((s) => s.data);
  const rawMax = allVals.length ? Math.max(...allVals) : 10;
  const computedMax = max ?? (Math.ceil(rawMax / 10) * 10 || 10);
  const safeSpan = Math.max(1, computedMax - min);

  const x = (i: number) =>
    L + (i * (width - L - R)) / Math.max(1, labels.length - 1);
  const y = (v: number) =>
    height - Bot - ((v - min) * (height - T - Bot)) / safeSpan;

  const gridLines = Array.from({ length: 5 }, (_, i) => {
    const v = min + (safeSpan * i) / 4;
    const yy = y(v);
    return { v: Math.round(v), yy };
  });

  return (
    <svg
      role="img"
      aria-label={title}
      className="zr-chart"
      viewBox={`0 0 ${width} ${height}`}
    >
      <defs>
        {series.map((s, idx) => (
          <linearGradient
            key={idx}
            id={`zr-line-${uid}-${idx}`}
            x1="0"
            x2="0"
            y1="0"
            y2="1"
          >
            <stop offset="0%" stopColor={s.color || "#ec581f"} stopOpacity="0.13" />
            <stop offset="100%" stopColor={s.color || "#ec581f"} stopOpacity="0.008" />
          </linearGradient>
        ))}
      </defs>

      {gridLines.map((g, i) => (
        <g key={i}>
          <line className="gridline" x1={L} y1={g.yy} x2={width - R} y2={g.yy} />
          <text x={L - 9} y={g.yy + 3} textAnchor="end">
            {`${g.v}${suffix}`}
          </text>
        </g>
      ))}

      {series.map((s, idx) => {
        if (!s.data.length) return null;
        const pts = s.data.map((v, i) => [x(i), y(v)] as [number, number]);
        const d = pts
          .map((pt, i) => `${i === 0 ? "M" : "L"}${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`)
          .join(" ");
        const clr = s.color || "#ec581f";
        const areaPath = `${d} L${pts[pts.length - 1][0].toFixed(1)} ${
          height - Bot
        } L${pts[0][0].toFixed(1)} ${height - Bot} Z`;

        return (
          <g key={s.name}>
            {s.area && <path d={areaPath} fill={`url(#zr-line-${uid}-${idx})`} />}
            <path
              className={`draw ${s.dashed ? "comparison" : ""}`}
              d={d}
              fill="none"
              stroke={clr}
              strokeWidth={s.dashed ? 1.6 : 2.1}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={s.dashed ? "5 4" : undefined}
            />
            {pts.map((pt, i) => (
              <circle
                key={i}
                className="chart-point"
                cx={pt[0]}
                cy={pt[1]}
                r={2.5}
                fill={clr}
              >
                <title>{`${s.name}: ${s.data[i]}${suffix} · ${labels[i] ?? ""}`}</title>
              </circle>
            ))}
          </g>
        );
      })}

      {labels.map((label, i) => (
        <text key={`${label}-${i}`} x={x(i)} y={height - 10} textAnchor="middle">
          {label}
        </text>
      ))}
    </svg>
  );
}

/**
 * Exact editorial SVG Bar chart matching Ziel_One_Admin_Redesign.html `barChart()`.
 */
export function ZrBarChart({
  series,
  labels,
  width = 580,
  height = 220,
  max,
  suffix = "",
  title = "Bar chart",
}: {
  series: ZrChartSeries[];
  labels: string[];
  width?: number;
  height?: number;
  max?: number;
  suffix?: string;
  title?: string;
}) {
  const L = 42;
  const R = 15;
  const T = 12;
  const Bot = 32;

  const allVals = series.flatMap((s) => s.data);
  const rawMax = allVals.length ? Math.max(...allVals) : 10;
  const computedMax = max ?? (Math.ceil(rawMax / 10) * 10 || 10);
  const safeMax = Math.max(1, computedMax);

  const count = Math.max(1, labels.length);
  const slot = (width - L - R) / count;
  const bw = Math.min(40, (slot - 14) / Math.max(1, series.length));
  const y = (v: number) => height - Bot - (v / safeMax) * (height - T - Bot);

  const gridLines = Array.from({ length: 5 }, (_, i) => {
    const v = (safeMax * i) / 4;
    const yy = y(v);
    return { v: Math.round(v), yy };
  });

  return (
    <svg
      role="img"
      aria-label={title}
      className="zr-chart"
      viewBox={`0 0 ${width} ${height}`}
    >
      {gridLines.map((g, i) => (
        <g key={i}>
          <line className="gridline" x1={L} y1={g.yy} x2={width - R} y2={g.yy} />
          <text x={L - 8} y={g.yy + 3} textAnchor="end">
            {`${g.v}${suffix}`}
          </text>
        </g>
      ))}

      {labels.map((label, i) => (
        <g key={`${label}-${i}`}>
          <text x={L + slot * i + slot / 2} y={height - 10} textAnchor="middle">
            {label}
          </text>
          {series.map((s, j) => {
            const v = s.data[i] ?? 0;
            const xx =
              L + slot * i + (slot - bw * series.length) / 2 + bw * j;
            const barH = Math.max(1, height - Bot - y(v));
            return (
              <rect
                key={`${s.name}-${j}`}
                className="rise"
                style={{ animationDelay: `${i * 0.04}s` }}
                x={xx + 2}
                y={y(v)}
                width={Math.max(4, bw - 4)}
                height={barH}
                fill={s.color || "#ec581f"}
                rx={3}
              >
                <title>{`${label} · ${s.name}: ${v}${suffix}`}</title>
              </rect>
            );
          })}
        </g>
      ))}
    </svg>
  );
}

/**
 * Exact SVG Donut chart + side legend matching Ziel_One_Admin_Redesign.html `donut()`.
 */
export function ZrDonutChart({
  entries,
  center,
  sub = "",
  size = 154,
}: {
  entries: ZrDonutEntry[];
  center: string | number;
  sub?: string;
  size?: number;
}) {
  const total = entries.reduce((sum, e) => sum + e.value, 0) || 1;
  const circumference = 2 * Math.PI * 43;
  let offset = 0;

  return (
    <div className="zr-donut-wrap">
      <svg
        role="img"
        aria-label="Breakdown chart"
        width={size}
        height={size}
        viewBox="0 0 120 120"
        style={{ flex: "none", maxWidth: "48%" }}
      >
        <circle
          cx="60"
          cy="60"
          r="43"
          stroke="#eeeef0"
          strokeWidth="13"
          fill="none"
        />
        {entries.map((entry) => {
          const segLen = (entry.value / total) * circumference;
          const dash = Math.max(0, segLen - 2);
          const currentOffset = offset;
          offset += segLen;
          if (entry.value <= 0) return null;
          return (
            <circle
              key={entry.name}
              cx="60"
              cy="60"
              r="43"
              stroke={entry.color}
              strokeWidth="13"
              fill="none"
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-currentOffset}
              transform="rotate(-90 60 60)"
              strokeLinecap="round"
            >
              <title>{`${entry.name}: ${entry.value}`}</title>
            </circle>
          );
        })}
        <text
          x="60"
          y="58"
          textAnchor="middle"
          fontSize="21"
          fontWeight="700"
          fill="#282a30"
        >
          {center}
        </text>
        {sub && (
          <text x="60" y="73" textAnchor="middle" fontSize="9" fill="#888b96">
            {sub}
          </text>
        )}
      </svg>

      <div className="zr-donut-legend">
        {entries.map((entry) => (
          <div key={entry.name} className="zr-donut-legend-row">
            <div className="flex items-center gap-2">
              <i className="zr-legend-dot" style={{ background: entry.color }} />
              <span>{entry.name}</span>
            </div>
            <strong>{entry.value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Exact horizontal progress bar list matching Ziel_One_Admin_Redesign.html `hbars()`.
 */
export function ZrHorizontalBars({
  entries,
  suffix = "%",
  max = 100,
}: {
  entries: ZrHBarEntry[];
  suffix?: string;
  max?: number;
}) {
  return (
    <div className="zr-hbars">
      {entries.map((e) => {
        const pct = Math.min(100, Math.max(0, (e.value / Math.max(1, max)) * 100));
        return (
          <div key={e.name} className="zr-hbar-row">
            <div className="zr-hbar-head">
              <span>{e.name}</span>
              <strong>{`${e.value}${suffix}`}</strong>
            </div>
            <div className={`zr-hbar-track ${e.tone && e.tone !== "orange" ? e.tone : ""}`}>
              <i style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
