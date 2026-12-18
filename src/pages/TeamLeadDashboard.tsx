import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AnalyticsBreadcrumbs, BreadcrumbSegment } from "@/components/analytics/AnalyticsBreadcrumbs";
import { YesterdayLoggingStrip } from "@/components/team-lead/YesterdayLoggingStrip";
import { TodayTeamBoard } from "@/components/team-lead/TodayTeamBoard";
import { BlockedAndReviewQueue } from "@/components/team-lead/BlockedAndReviewQueue";
import { OneOnOnePrepModal } from "@/components/team-lead/OneOnOnePrepModal";
import { useTeamLeadData, MemberPerformancePack } from "@/hooks/useTeamLeadData";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Users2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { formatDate } from "@/lib/formatters";

export default function TeamLeadDashboardPage() {
  const { t } = useTranslation("analytics");
  const navigate = useNavigate();
  const {
    todayStr,
    yesterdayStr,
    selectedDepartment,
    setSelectedDepartment,
    availableDepartments,
    liveTeamStatuses,
    yesterdayTotalCount,
    yesterdaySubmittedCount,
    yesterdayMissingCount,
    blockedAndReviewQueue,
    shiftHours,
    isNudgingAll,
    getMemberPerformancePack,
    nudgeMember,
    nudgeAllMissing,
  } = useTeamLeadData();

  // 1:1 Prep Modal State
  const [selectedMemberPack, setSelectedMemberPack] = useState<MemberPerformancePack | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  // Nudge Confirmation State (TOD-003)
  const [nudgeConfirm, setNudgeConfirm] = useState<
    | { mode: "one"; userId: string; name: string }
    | { mode: "all"; count: number }
    | null
  >(null);
  const [isSendingNudge, setIsSendingNudge] = useState(false);

  const handleConfirmNudge = async () => {
    if (!nudgeConfirm) return;
    setIsSendingNudge(true);
    try {
      if (nudgeConfirm.mode === "one") {
        await nudgeMember(nudgeConfirm.userId, nudgeConfirm.name);
      } else {
        await nudgeAllMissing();
      }
      setNudgeConfirm(null);
    } finally {
      setIsSendingNudge(false);
    }
  };

  const handleOpenOneOnOne = (memberId: string) => {
    const pack = getMemberPerformancePack(memberId);
    if (pack) {
      setSelectedMemberPack(pack);
      setIsModalOpen(true);
    }
  };

  const copyShareableUrl = async () => {
    const url = window.location.href;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = url;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      toast.success(t("teamLead.shareCopied"));
    } catch {
      toast.error("Unable to copy link automatically. Please copy the URL from your browser address bar.");
    }
  };

  const breadcrumbs: BreadcrumbSegment[] = [
    { label: t("executive.title"), href: "/analytics" },
    { label: t("teamLead.departmentBreadcrumb"), href: "/analytics/department" },
    { label: t("teamLead.deckBreadcrumb", { dept: selectedDepartment }), level: "team" },
  ];

  return (
    <div className="flex flex-col gap-5 max-w-7xl mx-auto w-full pb-16">
      {/* 1. Header Toolbar & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="space-y-1">
          <AnalyticsBreadcrumbs segments={breadcrumbs} />
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {t("teamLead.title")}
            </h1>
            {/* Squad / Department Selector */}
            <div className="w-[180px]">
              <Select value={selectedDepartment} onValueChange={setSelectedDepartment}>
                <SelectTrigger className="h-8 text-xs font-semibold bg-background">
                  <div className="flex items-center gap-1.5 truncate">
                    <Users2 className="h-3.5 w-3.5 text-primary shrink-0" />
                    <SelectValue placeholder={t("teamLead.selectSquad")} />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  {availableDepartments.map((dept) => (
                    <SelectItem key={dept} value={dept} className="text-xs">
                      {dept}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("teamLead.subtitle")}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={copyShareableUrl}
            className="text-xs h-8 gap-1.5"
          >
            <Share2 className="h-3.5 w-3.5" />
            {t("teamLead.shareView")}
          </Button>
        </div>
      </div>

      {/* 2. Yesterday's Logging Compliance Strip */}
      <YesterdayLoggingStrip
        yesterdayStr={yesterdayStr}
        totalCount={yesterdayTotalCount}
        submittedCount={yesterdaySubmittedCount}
        missingCount={yesterdayMissingCount}
        members={liveTeamStatuses}
        isNudging={isNudgingAll || isSendingNudge}
        onNudgeAll={() => setNudgeConfirm({ mode: "all", count: yesterdayMissingCount })}
        onNudgeOne={(userId, name) => setNudgeConfirm({ mode: "one", userId, name })}
      />

      {/* 3. Today's Live Team Board */}
      <TodayTeamBoard
        members={liveTeamStatuses}
        shiftHours={shiftHours}
        isNudging={isNudgingAll || isSendingNudge}
        onOpenOneOnOne={handleOpenOneOnOne}
        onNudge={(userId, name) => setNudgeConfirm({ mode: "one", userId, name })}
      />

      {/* 4. Action Queue: Blockers & Code Reviews */}
      <BlockedAndReviewQueue
        tasks={blockedAndReviewQueue}
        onTaskClick={(taskId) => {
          const match = blockedAndReviewQueue.find((item) => item.id === taskId);
          if (match) navigate(`/projects/${match.projectSlug || match.projectId}`);
        }}
      />

      {/* 5. 1:1 Performance Dossier Modal */}
      <OneOnOnePrepModal
        pack={selectedMemberPack}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />

      {/* 6. Nudge Reminder Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(nudgeConfirm)}
        onOpenChange={(open) => {
          if (!open && !isSendingNudge) setNudgeConfirm(null);
        }}
        variant="default"
        loading={isSendingNudge}
        title={
          nudgeConfirm?.mode === "all"
            ? `Send log reminder to ${nudgeConfirm.count} team member${nudgeConfirm.count === 1 ? "" : "s"}?`
            : `Send log reminder to ${nudgeConfirm?.name ?? "team member"}?`
        }
        description={
          nudgeConfirm?.mode === "all"
            ? `This will send an in-app notification reminding all ${nudgeConfirm.count} missing squad member${nudgeConfirm.count === 1 ? "" : "s"} to submit their daily log for ${formatDate(yesterdayStr)}.`
            : `This will send an in-app notification reminding ${nudgeConfirm?.name ?? "this member"} to submit their daily log for ${formatDate(yesterdayStr)}.`
        }
        confirmLabel="Send Reminder"
        onConfirm={handleConfirmNudge}
      />
    </div>
  );
}

