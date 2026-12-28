import { useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { useComplianceAndClientData } from "@/hooks/useComplianceAndClientData";
import {
  KpiTargetConfig,
  loadKpiTargets,
  resetKpiTargets,
  saveKpiTargets,
} from "@/lib/kpiTargetConfig";

interface ZrExecutiveClientsTabProps {
  data: ReturnType<typeof useComplianceAndClientData>;
}

export function ZrExecutiveClientsTab({ data }: ZrExecutiveClientsTabProps) {
  const { isLoading, clientPortfolio } = data;
  const [config, setConfig] = useState<KpiTargetConfig>(loadKpiTargets);

  if (isLoading) {
    return (
      <div className="zr-grid2">
        <Skeleton className="h-[280px] rounded-xl" />
        <Skeleton className="h-[280px] rounded-xl" />
      </div>
    );
  }

  const handleSave = () => {
    saveKpiTargets(config);
    toast.success("KPI targets saved.");
  };

  const handleReset = () => {
    const defaults = resetKpiTargets();
    setConfig(defaults);
    toast.info("KPI targets reset to defaults.");
  };

  return (
    <div className="zr-grid2">
      {/* Left: Client Hours Concentration */}
      <section className="zr-card">
        <div className="zr-card-head">
          <div>
            <h2>Client hours concentration</h2>
            <p>Share of assigned project hours — not revenue</p>
          </div>
        </div>
        <div className="zr-card-body">
          {clientPortfolio.length > 0 ? (
            <div className="zr-hbars">
              {clientPortfolio.slice(0, 7).map((client) => (
                <div key={client.id} className="zr-hbar-row">
                  <div className="zr-hbar-head">
                    <span>{client.name}</span>
                    <strong>{Math.round(client.concentrationPercent)}%</strong>
                  </div>
                  <div className="zr-hbar-track">
                    <i
                      style={{
                        width: `${Math.min(100, Math.round(client.concentrationPercent))}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#737579] py-8 text-center">
              No client hours recorded in this period.
            </p>
          )}
        </div>
      </section>

      {/* Right: KPI Targets */}
      <section className="zr-card">
        <div className="zr-card-head">
          <div>
            <h2>KPI targets</h2>
            <p>Configure performance thresholds</p>
          </div>
          <button type="button" className="zr-btn sm ghost" onClick={handleReset}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
        <div className="zr-card-body">
          <div className="zr-form-grid">
            <div className="zr-field">
              <label htmlFor="zr-util-target">Utilisation (%)</label>
              <input
                id="zr-util-target"
                type="number"
                className="zr-input w-full"
                value={config.companyUtilizationMin}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    companyUtilizationMin: Number(e.target.value),
                  })
                }
              />
            </div>

            <div className="zr-field">
              <label htmlFor="zr-delivery-target">On-time delivery (%)</label>
              <input
                id="zr-delivery-target"
                type="number"
                className="zr-input w-full"
                value={config.onTimeDeliveryTarget}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    onTimeDeliveryTarget: Number(e.target.value),
                  })
                }
              />
            </div>

            <div className="zr-field">
              <label htmlFor="zr-log-target">Log compliance (%)</label>
              <input
                id="zr-log-target"
                type="number"
                className="zr-input w-full"
                value={config.logComplianceTarget}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    logComplianceTarget: Number(e.target.value),
                  })
                }
              />
            </div>

            <div className="zr-field">
              <label htmlFor="zr-att-target">Attendance (%)</label>
              <input
                id="zr-att-target"
                type="number"
                className="zr-input w-full"
                value={config.attendanceTarget}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    attendanceTarget: Number(e.target.value),
                  })
                }
              />
            </div>
          </div>

          <div className="zr-section-gap">
            <button type="button" className="zr-btn primary" onClick={handleSave}>
              <Check className="h-3.5 w-3.5" />
              Save targets
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
