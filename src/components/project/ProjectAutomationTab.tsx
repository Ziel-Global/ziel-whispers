import React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { formatNumber } from "@/lib/formatters";

export interface ProjectAutomationTabProps {
  automationRules: any[];
  openAddRule: () => void;
  openEditRule: (rule: any) => void;
  toggleRuleStatus: (id: string, checked: boolean) => void;
  setDeleteRuleConfirmId: (id: string | null) => void;
}

export function ProjectAutomationTab({
  automationRules,
  openAddRule,
  openEditRule,
  toggleRuleStatus,
  setDeleteRuleConfirmId,
}: ProjectAutomationTabProps) {
  const { t } = useTranslation(["projectDetail", "common"]);
  return (
    <>
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">{t("automation.automationRules")}</h3>
        <Button onClick={openAddRule}>
          <Plus className="h-4 w-4" /> {t("automation.addRule")}
        </Button>
      </div>
      {automationRules.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("automation.noRulesShort")}</p>
      ) : (
        <div className="space-y-3">
          {automationRules.map((rule: any) => (
            <Card key={rule.id} className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-semibold">{rule.name}</h4>
                    <Badge variant="outline">
                      {t(`automation.triggers.${rule.trigger_type}`, { defaultValue: String(rule.trigger_type).replace(/_/g, " ") })}
                    </Badge>
                    <Badge variant={rule.status === "enabled" ? "default" : "secondary"}>
                      {t(`automation.${rule.status}`, { defaultValue: String(rule.status) })}
                    </Badge>
                  </div>
                  {rule.description && (
                    <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{rule.description}</p>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("automation.priorityValue", { priority: formatNumber(rule.priority ?? 0) })} &middot;{" "}
                    {rule.allow_triggering_other_rules ? t("automation.chainable") : t("automation.noChaining")}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Switch checked={rule.status === "enabled"} onCheckedChange={(c) => toggleRuleStatus(rule.id, c)} />
                  <Button variant="ghost" size="icon" onClick={() => openEditRule(rule)} title={t("common:edit")}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => setDeleteRuleConfirmId(rule.id)} title={t("common:delete")}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
