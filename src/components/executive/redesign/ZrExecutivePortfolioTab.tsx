import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, DollarSign, Info } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ZrDataTable,
  type ZrDataTableColumn,
  type ZrDataTableFilter,
} from "@/components/shared/ZrDataTable";
import { useProjectAndDeliveryData } from "@/hooks/useProjectAndDeliveryData";
import { DEFAULT_BILL_RATE } from "@/lib/financialEngine";
import { formatNumber } from "@/lib/formatters";
import { getInitials, toSlug } from "@/lib/utils";

function formatUsd(amount: number): string {
  return `$${formatNumber(Math.round(amount))}`;
}

interface PortfolioRow {
  id: string;
  name: string;
  slug: string;
  clientName: string;
  health: "On track" | "At risk" | "Not assessed" | "Completed";
  budgetHours: number;
  budgetUsd: number;
  spentUsd: number;
  consumedPct: number | null;
  progressPct: number;
}

interface ZrExecutivePortfolioTabProps {
  data: ReturnType<typeof useProjectAndDeliveryData>;
}

export function ZrExecutivePortfolioTab({ data }: ZrExecutivePortfolioTabProps) {
  const navigate = useNavigate();
  const { isLoading, portfolioItems } = data;

  const rows = useMemo<PortfolioRow[]>(() => {
    return (portfolioItems || []).map((p: any) => {
      const budgetHours = Number(p.budgetHours || p.budget_hours || 0);
      const loggedHours = Number(p.loggedHours || p.totalHoursLogged || 0);
      const budgetUsd = budgetHours > 0 ? budgetHours * DEFAULT_BILL_RATE : 0;
      const spentUsd = loggedHours > 0 ? loggedHours * DEFAULT_BILL_RATE : 0;
      const progressPct = Math.round(Number(p.completionRate ?? p.progress ?? 0));
      const health: PortfolioRow["health"] =
        p.status === "completed"
          ? "Completed"
          : p.isDelayed || p.healthStatus === "at_risk" || (p.openBlockersCount ?? 0) > 0
          ? "At risk"
          : budgetHours > 0 || p.baselineEndDate
          ? "On track"
          : "Not assessed";

      return {
        id: p.id,
        name: p.name,
        slug: p.slug || toSlug(p.name),
        clientName: p.clientName || "Internal",
        health,
        budgetHours,
        budgetUsd,
        spentUsd,
        consumedPct: budgetUsd > 0 ? Math.round((spentUsd / budgetUsd) * 100) : null,
        progressPct,
      };
    });
  }, [portfolioItems]);

  const columns = useMemo<ZrDataTableColumn<PortfolioRow>[]>(
    () => [
      {
        key: "name",
        label: "Project",
        sortable: true,
        sortValue: (r) => r.name,
        exportValue: (r) => r.name,
        render: (p) => (
          <div className="flex items-center gap-2.5">
            <span className="zr-project-icon">{getInitials(p.name).slice(0, 2)}</span>
            <div>
              <div className="font-medium text-[#222225] leading-tight">{p.name}</div>
              <div className="text-[10.8px] text-[#737579]">{p.clientName}</div>
            </div>
          </div>
        ),
      },
      {
        key: "health",
        label: "Health",
        sortable: true,
        sortValue: (r) => r.health,
        exportValue: (r) => r.health,
        render: (p) => (
          <span
            className={`zr-pill ${
              p.health === "On track" || p.health === "Completed"
                ? "green"
                : p.health === "At risk"
                ? "red"
                : ""
            }`}
          >
            {p.health}
          </span>
        ),
      },
      {
        key: "budgetUsd",
        label: "Budget",
        sortable: true,
        sortValue: (r) => r.budgetUsd,
        exportValue: (r) => (r.budgetUsd > 0 ? formatUsd(r.budgetUsd) : "Not configured"),
        render: (p) => (
          <span className="tabular-nums">
            {p.budgetUsd > 0 ? (
              formatUsd(p.budgetUsd)
            ) : (
              <span className="zr-pill">Not configured</span>
            )}
          </span>
        ),
      },
      {
        key: "spentUsd",
        label: "Spent",
        sortable: true,
        sortValue: (r) => r.spentUsd,
        exportValue: (r) => (r.budgetUsd > 0 ? formatUsd(r.spentUsd) : "—"),
        render: (p) => (
          <span className="tabular-nums">
            {p.budgetUsd > 0 ? formatUsd(p.spentUsd) : "—"}
          </span>
        ),
      },
      {
        key: "consumedPct",
        label: "Budget consumed",
        sortable: false,
        exportValue: (r) => (r.consumedPct !== null ? `${r.consumedPct}%` : "—"),
        render: (p) =>
          p.consumedPct !== null ? (
            <div style={{ minWidth: 96 }}>
              <span className="text-[11.5px] font-medium tabular-nums">
                {p.consumedPct}%
              </span>
              <div
                className={`zr-progress mt-1 ${
                  p.consumedPct > 100
                    ? "red"
                    : p.consumedPct >= 85
                    ? "amber"
                    : ""
                }`}
              >
                <span style={{ width: `${Math.min(100, p.consumedPct)}%` }} />
              </div>
            </div>
          ) : (
            "—"
          ),
      },
      {
        key: "progressPct",
        label: "Progress",
        sortable: true,
        sortValue: (r) => r.progressPct,
        exportValue: (r) => `${r.progressPct}%`,
        render: (p) => <span className="tabular-nums font-medium">{p.progressPct}%</span>,
      },
    ],
    []
  );

  const tableFilters = useMemo<ZrDataTableFilter<PortfolioRow>[]>(
    () => [
      {
        key: "health",
        label: "Health",
        allLabel: "All health",
        options: ["On track", "At risk", "Not assessed", "Completed"],
        getValue: (r) => r.health,
      },
    ],
    []
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="zr-grid3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-[108px] rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-[320px] rounded-xl" />
      </div>
    );
  }

  const totalBudgetUsd = rows.reduce((sum, p) => sum + p.budgetUsd, 0);
  const atRiskCount = rows.filter((p) => p.health === "At risk").length;
  const noBudgetCount = rows.filter((p) => p.budgetUsd <= 0).length;

  return (
    <div>
      {/* 3-Column KPI Grid */}
      <div className="zr-grid3">
        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Portfolio budget</span>
            <span className="zr-stat-icon blue">
              <DollarSign className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">
            {totalBudgetUsd > 0 ? formatUsd(totalBudgetUsd) : "—"}
          </div>
          <div className="zr-stat-bottom">
            <span>Configured budgets only</span>
          </div>
        </div>

        <div className="zr-stat">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Projects at risk</span>
            <span className="zr-stat-icon red">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{atRiskCount}</div>
          <div className="zr-stat-bottom">
            <span>Active delivery risks</span>
          </div>
        </div>

        <div className="zr-stat orange">
          <div className="zr-stat-top">
            <span className="zr-stat-label">Budget not set</span>
            <span className="zr-stat-icon orange">
              <Info className="h-4 w-4" />
            </span>
          </div>
          <div className="zr-stat-value">{noBudgetCount}</div>
          <div className="zr-stat-bottom">
            <span>Excluded from budget metrics</span>
          </div>
        </div>
      </div>

      {/* Financials / Portfolio Table */}
      <div className="zr-section-gap">
        <ZrDataTable
          rows={rows}
          columns={columns}
          filters={tableFilters}
          searchPlaceholder="Search records..."
          searchPredicate={(r, q) =>
            r.name.toLowerCase().includes(q) || r.clientName.toLowerCase().includes(q)
          }
          exportFilename="Ziel_One_Financials.csv"
          onRowClick={(p) => navigate(`/projects/${p.slug}`)}
        />
      </div>
    </div>
  );
}
