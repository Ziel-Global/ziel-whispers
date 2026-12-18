import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getAllowedTransitions, getStatusColor, getStatusDisplay } from "@/lib/workflow";
import type { WorkflowStatus, WorkflowTransition } from "@/lib/workflow";

interface StageOutcomeSelectorProps {
  taskId: string;
  currentStatusId: string | null;
  workflowStatuses: WorkflowStatus[];
  transitions: WorkflowTransition[];
  onDeclare: (toStatusId: string) => Promise<void>;
  onTargetChange?: (toStatusId: string | null) => void;
  compact?: boolean;
  /** B2-B: the acting user's project_role_id for role-gated transition filtering */
  userRoleId?: string | null;
  /** B2-B: true when the user is a system admin/manager (bypasses role-gating) */
  isSystemAdmin?: boolean;
}

export function StageOutcomeSelector({
  taskId,
  currentStatusId,
  workflowStatuses,
  transitions,
  onDeclare,
  onTargetChange,
  compact = false,
  userRoleId = null,
  isSystemAdmin = false,
}: StageOutcomeSelectorProps) {
  const { t } = useTranslation(["projects"]);
  const [declaring, setDeclaring] = useState(false);
  const [selectedStatusId, setSelectedStatusId] = useState("");

  // B2-A + B2-B: filter out retired destinations and role-gated transitions
  const allowedTransitions = useMemo(
    () => getAllowedTransitions(workflowStatuses, transitions, currentStatusId, userRoleId, isSystemAdmin),
    [currentStatusId, workflowStatuses, transitions, userRoleId, isSystemAdmin]
  );

  useEffect(() => {
    if (allowedTransitions.length === 1) {
      setSelectedStatusId(allowedTransitions[0].id);
    } else {
      setSelectedStatusId("");
    }
  }, [currentStatusId, taskId]);

  useEffect(() => {
    if (!onTargetChange) return;
    const pendingTarget = selectedStatusId || (allowedTransitions.length === 1 ? allowedTransitions[0].id : "");
    onTargetChange(pendingTarget || null);
  }, [selectedStatusId, allowedTransitions, onTargetChange]);

  if (allowedTransitions.length === 0) {
    const hasAnyTransitions = transitions.length > 0;
    return (
      <div className={compact ? "flex items-center gap-2.5 flex-wrap text-xs text-muted-foreground" : "space-y-2 p-4 border rounded-lg bg-muted/30 text-xs text-muted-foreground"}>
        <Badge className={getStatusColor(workflowStatuses, currentStatusId)}>
          {getStatusDisplay(workflowStatuses, currentStatusId).name}
        </Badge>
        {!hasAnyTransitions ? (
          <span>
            No workflow transitions are configured for this template yet.
            {isSystemAdmin && (
              <>
                {" "}
                <Link to="/workflows" className="font-semibold text-primary underline underline-offset-2">
                  Configure transitions
                </Link>
              </>
            )}
          </span>
        ) : (
          <span>No outgoing transitions available from this stage.</span>
        )}
      </div>
    );
  }

  const handleDeclare = async () => {
    const targetId = selectedStatusId || (allowedTransitions.length === 1 ? allowedTransitions[0].id : "");
    if (!targetId) return;
    setDeclaring(true);
    try {
      await onDeclare(targetId);
    } finally {
      setDeclaring(false);
    }
  };

  if (compact) {
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t("projects:stageOutcome.hint")}</p>
        <div className="flex items-center gap-3 flex-wrap">
          <Badge className={getStatusColor(workflowStatuses, currentStatusId)}>
            {getStatusDisplay(workflowStatuses, currentStatusId).name}
          </Badge>
          <span className="text-muted-foreground rtl:inline-block rtl:rotate-180">→</span>
          {allowedTransitions.length === 1 ? (
            <>
              <Badge className={getStatusColor(workflowStatuses, allowedTransitions[0].id)}>
                {getStatusDisplay(workflowStatuses, allowedTransitions[0].id).name}
              </Badge>
              <Button size="sm" variant="outline" onClick={handleDeclare} disabled={declaring} className="rounded-button text-xs">
                {declaring ? t("projects:stageOutcome.moving") : t("projects:stageOutcome.moveTo", { stage: getStatusDisplay(workflowStatuses, allowedTransitions[0].id).name })}
              </Button>
            </>
          ) : (
            <>
              <Select value={selectedStatusId} onValueChange={setSelectedStatusId}>
                <SelectTrigger className="h-8 w-[160px]">
                  <SelectValue placeholder={t("projects:stageOutcome.whichStage")} />
                </SelectTrigger>
                <SelectContent>
                  {allowedTransitions.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name.replace(/_/g, " ")}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" onClick={handleDeclare} disabled={declaring || !selectedStatusId} className="rounded-button text-xs">
                {declaring ? t("projects:stageOutcome.moving") : t("projects:stageOutcome.move")}
              </Button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 p-4 border rounded-lg bg-muted/30">
      <div>
        <p className="text-sm font-semibold">{t("projects:stageOutcome.title")}</p>
        <p className="text-xs text-muted-foreground">{t("projects:stageOutcome.hint")}</p>
      </div>
      <div className="flex items-center gap-3">
        <Badge className={getStatusColor(workflowStatuses, currentStatusId)}>
          {getStatusDisplay(workflowStatuses, currentStatusId).name}
        </Badge>
        <span className="text-muted-foreground rtl:inline-block rtl:rotate-180">→</span>
        {allowedTransitions.length === 1 ? (
          <Badge className={getStatusColor(workflowStatuses, allowedTransitions[0].id)}>
            {getStatusDisplay(workflowStatuses, allowedTransitions[0].id).name}
          </Badge>
        ) : (
          <Select value={selectedStatusId} onValueChange={setSelectedStatusId}>
            <SelectTrigger className="w-[200px]">
              <SelectValue placeholder={t("projects:stageOutcome.whichStageHappened")} />
            </SelectTrigger>
            <SelectContent>
              {allowedTransitions.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.name.replace(/_/g, " ")}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button size="sm" onClick={handleDeclare} disabled={declaring || (allowedTransitions.length > 1 && !selectedStatusId)} className="rounded-button">
          {declaring ? t("projects:stageOutcome.moving") : t("projects:stageOutcome.move")}
        </Button>
      </div>
    </div>
  );
}
