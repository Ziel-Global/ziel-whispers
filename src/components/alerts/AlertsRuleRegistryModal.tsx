import React from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { ALERT_RULES_REGISTRY } from "@/lib/alerts/alertEngine";
import { ShieldCheck, CheckCircle2 } from "lucide-react";
import { formatNumber } from "@/lib/formatters";

interface AlertsRuleRegistryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AlertsRuleRegistryModal({ isOpen, onClose }: AlertsRuleRegistryModalProps) {
  const { t } = useTranslation("analytics");

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="text-start">
              <DialogTitle className="text-lg font-bold">
                {t("alertsCenter.registry.title")}
              </DialogTitle>
              <DialogDescription className="text-xs">
                {t("alertsCenter.registry.subtitle")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto pe-1 space-y-2.5 pt-2">
          {ALERT_RULES_REGISTRY.map((rule, idx) => (
            <div
              key={rule.id}
              className="p-3 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-muted/20 text-xs space-y-1.5 hover:bg-muted/30 transition-colors"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] text-muted-foreground font-semibold">
                    #{formatNumber(idx + 1)} <span dir="ltr">{rule.id}</span>
                  </span>
                  <Badge
                    variant={rule.defaultSeverity === "critical" ? "destructive" : "outline"}
                    className="text-[9px] uppercase px-1.5 py-0 font-bold"
                  >
                    {t(`alertsCenter.severities.${rule.defaultSeverity}`, { defaultValue: rule.defaultSeverity })}
                  </Badge>
                  <Badge variant="secondary" className="text-[9px] uppercase font-semibold">
                    {t(`alertsCenter.categories.${rule.category}`, { defaultValue: rule.category })}
                  </Badge>
                </div>

                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold text-[10px]">
                  <CheckCircle2 className="h-3 w-3" /> {t("alertsCenter.registry.active")}
                </span>
              </div>

              <h4 className="font-bold text-foreground text-xs">
                {t(`alertsCenter.rules.${rule.id}.name`, { defaultValue: rule.name })}
              </h4>
              <p className="text-muted-foreground text-[11px]">
                {t(`alertsCenter.rules.${rule.id}.description`, { defaultValue: rule.description })}
              </p>

              <div className="pt-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground border-t border-black/[0.04] dark:border-white/[0.04]">
                <span>
                  {t("alertsCenter.registry.threshold")}{" "}
                  <strong className="text-foreground">
                    {t(`alertsCenter.rules.${rule.id}.threshold`, { defaultValue: rule.thresholdDescription })}
                  </strong>
                </span>
                <span>
                  {t("alertsCenter.registry.roles")}{" "}
                  <strong className="text-foreground">
                    {rule.targetRoles
                      .map((r) => t(`alertsCenter.roles.${r}`, { defaultValue: r }))
                      .join(", ")}
                  </strong>
                </span>
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

