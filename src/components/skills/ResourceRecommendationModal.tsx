import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useSkillMetricsData } from "@/hooks/useSkillMetricsData";
import { getAvatarUrl } from "@/lib/utils";
import { Sparkles, CheckCircle2, AlertTriangle, UserPlus, Zap, Star } from "lucide-react";
import { formatNumber, formatPercent } from "@/lib/formatters";

export interface ResourceRecommendationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  projectName: string;
  onAssignCandidate?: (userId: string) => Promise<void>;
}

export function ResourceRecommendationModal({
  open,
  onOpenChange,
  projectId,
  projectName,
  onAssignCandidate,
}: ResourceRecommendationModalProps) {
  const { t } = useTranslation("analytics");
  const { recommendations, loadingRecommendations, projectRequirements } = useSkillMetricsData({ projectId });
  const [assigningId, setAssigningId] = useState<string | null>(null);

  const handleAssign = async (userId: string) => {
    if (!onAssignCandidate) return;
    setAssigningId(userId);
    try {
      await onAssignCandidate(userId);
      onOpenChange(false);
    } finally {
      setAssigningId(null);
    }
  };

  const getScoreColor = (score: number) => {
    if (score >= 80) return "bg-emerald-500 text-white";
    if (score >= 60) return "bg-blue-500 text-white";
    if (score >= 40) return "bg-amber-500 text-white";
    return "bg-gray-400 text-white";
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            <Sparkles className="h-5 w-5 text-amber-500" />
            {t("skills.modal.title")}
          </DialogTitle>
          <DialogDescription>
            {t("skills.modal.descPrefix")} <strong>{projectName}</strong> {t("skills.modal.descSuffix")}
          </DialogDescription>
        </DialogHeader>

        {projectRequirements.length === 0 ? (
          <div className="py-8 text-center text-muted-foreground bg-muted/30 rounded-lg border-2 border-dashed">
            <Zap className="h-8 w-8 mx-auto mb-2 text-amber-500" />
            <p className="font-medium">{t("skills.modal.noReqsTitle")}</p>
            <p className="text-xs mt-1">{t("skills.modal.noReqsDesc")}</p>
          </div>
        ) : loadingRecommendations ? (
          <div className="py-12 text-center text-muted-foreground">{t("skills.modal.evaluating")}</div>
        ) : recommendations.length === 0 ? (
          <div className="py-8 text-center text-muted-foreground">{t("skills.modal.noCandidates")}</div>
        ) : (
          <div className="space-y-4">
            {recommendations.map((cand, idx) => (
              <Card key={cand.userId} className="p-4 transition-all hover:border-primary/50 relative overflow-hidden">
                {idx === 0 && (
                  <div className="absolute top-0 end-0 bg-amber-500 text-white text-[10px] uppercase font-bold px-3 py-1 rounded-es flex items-center gap-1">
                    <Star className="w-3 h-3 fill-current" /> {t("skills.modal.bestMatch")}
                  </div>
                )}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <Avatar className="h-12 w-12 border shrink-0">
                      <AvatarImage src={getAvatarUrl(cand.avatarUrl)} />
                      <AvatarFallback className="bg-muted font-bold text-xs">{cand.fullName.charAt(0)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-base text-foreground">{cand.fullName}</h4>
                        <Badge variant="outline" className="text-xs">
                          {t(`alertsCenter.roles.${cand.role}`, { defaultValue: cand.role })}
                        </Badge>
                        <Badge variant="secondary" className="text-xs">{cand.department}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">{cand.email}</p>

                      {/* Sub scores */}
                      <div className="flex items-center gap-4 text-xs mt-2 text-muted-foreground flex-wrap">
                        <span>
                          {t("skills.modal.skillsLabel")}{" "}
                          <strong className="text-foreground">{formatPercent(cand.skillMatchScore)}</strong>
                        </span>
                        <span>
                          {t("skills.modal.bandwidthLabel")}{" "}
                          <strong className="text-foreground">{formatPercent(cand.bandwidthScore)}</strong>{" "}
                          {t("skills.modal.activeProjects", { count: formatNumber(cand.activeProjectsCount) })}
                        </span>
                        <span>
                          {t("skills.modal.roleAlignLabel")}{" "}
                          <strong className="text-foreground">{formatPercent(cand.roleAlignmentScore)}</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 self-end md:self-center">
                    <div className="text-center">
                      <div className={`text-lg font-extrabold px-3 py-1 rounded-full ${getScoreColor(cand.compositeMatchScore)}`}>
                        {formatPercent(cand.compositeMatchScore)}
                      </div>
                      <span className="text-[10px] text-muted-foreground block mt-0.5">
                        {t("skills.modal.matchScore")}
                      </span>
                    </div>

                    {onAssignCandidate && (
                      <Button
                        size="sm"
                        disabled={assigningId === cand.userId}
                        onClick={() => handleAssign(cand.userId)}
                        className="gap-1 rounded-button"
                      >
                        <UserPlus className="h-4 w-4" />
                        {assigningId === cand.userId ? t("skills.modal.assigning") : t("skills.modal.assign")}
                      </Button>
                    )}
                  </div>
                </div>

                {/* Skill Details Expansion */}
                <div className="mt-3 pt-3 border-t grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-emerald-700 flex items-center gap-1 mb-1">
                      <CheckCircle2 className="h-3.5 w-3.5" />{" "}
                      {t("skills.modal.matchedSkills", { count: formatNumber(cand.matchedSkills.length) })}
                    </span>
                    {cand.matchedSkills.length === 0 ? (
                      <p className="text-muted-foreground text-[11px]">{t("skills.modal.none")}</p>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {cand.matchedSkills.map((m) => (
                          <Badge key={m.skillId} variant="secondary" className="text-[10px] bg-emerald-50 text-emerald-800 border-emerald-200">
                            {m.skillName} (
                            {t("skills.modal.levelShort", {
                              actual: formatNumber(m.actualLevel),
                              required: formatNumber(m.requiredLevel),
                            })}
                            )
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <span className="font-semibold text-amber-700 flex items-center gap-1 mb-1">
                      <AlertTriangle className="h-3.5 w-3.5" />{" "}
                      {t("skills.modal.missingSkills", { count: formatNumber(cand.missingSkills.length) })}
                    </span>
                    {cand.missingSkills.length === 0 ? (
                      <p className="text-emerald-600 text-[11px] font-medium">{t("skills.modal.fullCoverage")}</p>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {cand.missingSkills.map((m) => (
                          <Badge key={m.skillId} variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200">
                            {m.skillName} (
                            {t("skills.modal.levelShort", {
                              actual: formatNumber(m.actualLevel),
                              required: formatNumber(m.requiredLevel),
                            })}
                            )
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
