import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useLanguage } from "@/contexts/LanguageContext";
import { buildTranslationsPayload, validateLocalizedField } from "@/lib/localizedContent";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLeaveAdminData } from "@/hooks/useLeaveAdminData";
import { LeaveRequestsTab } from "@/components/leave-admin/tabs/LeaveRequestsTab";
import { WFHRequestsTab } from "@/components/leave-admin/tabs/WFHRequestsTab";
import { LeaveCalendarTab } from "@/components/leave-admin/tabs/LeaveCalendarTab";
import { LeaveSettingsTab } from "@/components/leave-admin/tabs/LeaveSettingsTab";
import { LateDeductionsTab } from "@/components/leave-admin/tabs/LateDeductionsTab";
import { LeaveAdminModals } from "@/components/leave-admin/dialogs/LeaveAdminModals";
import { PageHeader } from "@/components/ui/page-header";
import { formatNumber } from "@/lib/formatters";
import { Wallet } from "lucide-react";
import { LeaveView } from "@/components/admin/LeaveViews";
import { useAdminUi } from "@/components/admin/kit";

export default function LeaveAdminPage() {
  const { t } = useTranslation("leave");
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const data = useLeaveAdminData();
  const adminUi = useAdminUi();
  const [adminTab, setAdminTab] = useState("requests");
  const [adminCommentTranslated, setAdminCommentTranslated] = useState("");

  useEffect(() => {
    if (!data.actionModal) {
      setAdminCommentTranslated("");
    }
  }, [data.actionModal]);

  const handleLocalizedAction = async (modal = data.actionModal): Promise<boolean> => {
    if (!modal) return false;
    const { type, request } = modal;
    const check = validateLocalizedField(data.adminComment, adminCommentTranslated, language, {
      required: type === "reject",
    });
    if (!check.valid) {
      toast.error(check.error);
      return false;
    }

    const commentTrans = adminCommentTranslated;
    if (!(await data.handleAction(modal))) return false;

    if (language !== "en" && commentTrans.trim()) {
      const translationsPayload = buildTranslationsPayload(request?.translations, language, {
        admin_comment: commentTrans,
      });
      await supabase
        .from("leave_requests")
        .update({ translations: translationsPayload } as any)
        .eq("id", request.id);
      await queryClient.refetchQueries({ queryKey: ["admin-leave-requests"], type: "all" });
    }
    setAdminCommentTranslated("");
    return true;
  };

  const pendingLeaveCount = data.requests.filter((r: any) => r.status === "pending").length;
  const pendingWfhCount = data.wfhRequests.filter((r: any) => r.status === "pending").length;

  const calendarTab = (
    <LeaveCalendarTab
      requests={data.requests}
      remote={data.wfhRequests}
      calMonth={data.calMonth}
      setCalMonth={data.setCalMonth}
      subMonths={data.subMonths}
      addMonths={data.addMonths}
      calDays={data.calDays}
      getLeavesForDay={data.getLeavesForDay}
      namesModal={data.namesModal}
      setNamesModal={data.setNamesModal}
    />
  );
  const settingsTab = (
    <LeaveSettingsTab
      annualEntitlement={data.annualEntitlement}
      setAnnualEntitlement={data.setAnnualEntitlement}
      savingEntitlement={data.savingEntitlement}
      handleSaveEntitlement={data.handleSaveEntitlement}
      bulkRemoteFrom={data.bulkRemoteFrom}
      setBulkRemoteFrom={data.setBulkRemoteFrom}
      bulkRemoteTo={data.bulkRemoteTo}
      setBulkRemoteTo={data.setBulkRemoteTo}
      bulkRemoteSubmitting={data.bulkRemoteSubmitting}
      setShowBulkEnableConfirm={data.setShowBulkEnableConfirm}
      setShowBulkDisableConfirm={data.setShowBulkDisableConfirm}
    />
  );

  return (
    <div data-fixed-header={adminUi ? undefined : true} className={adminUi ? "flex flex-col font-sans" : "flex flex-col flex-1 h-full min-h-0 gap-4 font-sans overflow-hidden"}>
      {adminUi ? (
        <>
          <LeaveView d={data} tab={adminTab} setTab={setAdminTab} review={{ noteLoc: adminCommentTranslated, setNoteLoc: setAdminCommentTranslated, decide: handleLocalizedAction }} />
          {adminTab === "calendar" && calendarTab}
          {adminTab === "late" && <LateDeductionsTab />}
          {adminTab === "settings" && settingsTab}
        </>
      ) : (<>
      <PageHeader
        title={t("admin.title")}
        actions={
          <button
            type="button"
            onClick={() => {
              // Trigger balance / leave modal
              data.setShowBalanceDialog(true);
            }}
            className="flex items-center gap-2 bg-[#EB5A1E] hover:bg-[#C64715] text-white font-semibold rounded-[10px] px-4 py-2 text-[13px] transition-colors shadow-sm whitespace-nowrap"
          >
            <Wallet className="h-3.5 w-3.5 text-white" />
            {t("admin.leaveBalancesBtn")}
          </button>
        }
      />

      <Tabs defaultValue="requests" className="flex flex-col flex-1 min-h-0 overflow-hidden gap-4">
        <TabsList className="bg-white border border-black/[0.08] rounded-[11px] p-[5px] h-auto flex items-center justify-start gap-1 w-fit max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden shrink-0">
          <TabsTrigger
            value="requests"
            className="rounded-[8px] px-4 py-2 text-[13px] font-semibold text-[#8B8B92] data-[state=active]:bg-[#17171A] data-[state=active]:text-white transition-all shadow-none flex items-center gap-2 shrink-0 whitespace-nowrap"
          >
            {t("admin.tabs.requests")}
            {pendingLeaveCount > 0 && (
              <span className="bg-[#E5484D] text-white text-[10px] font-bold rounded-full h-4.5 min-w-[18px] flex items-center justify-center px-1">
                {formatNumber(pendingLeaveCount)}
              </span>
            )}
          </TabsTrigger>

          <TabsTrigger
            value="wfh"
            className="rounded-[8px] px-4 py-2 text-[13px] font-medium text-[#8B8B92] data-[state=active]:bg-[#17171A] data-[state=active]:text-white transition-all shadow-none flex items-center gap-2 shrink-0 whitespace-nowrap"
          >
            {t("admin.tabs.wfh")}
            {pendingWfhCount > 0 && (
              <span className="bg-[#E5484D] text-white text-[10px] font-bold rounded-full h-4.5 min-w-[18px] flex items-center justify-center px-1">
                {formatNumber(pendingWfhCount)}
              </span>
            )}
          </TabsTrigger>

          <TabsTrigger
            value="calendar"
            className="rounded-[8px] px-4 py-2 text-[13px] font-medium text-[#8B8B92] data-[state=active]:bg-[#17171A] data-[state=active]:text-white transition-all shadow-none shrink-0 whitespace-nowrap"
          >
            {t("admin.tabs.calendar")}
          </TabsTrigger>
          <TabsTrigger
            value="late"
            className="rounded-[8px] px-4 py-2 text-[13px] font-medium text-[#8B8B92] data-[state=active]:bg-[#17171A] data-[state=active]:text-white transition-all shadow-none shrink-0 whitespace-nowrap"
          >
            {t("admin.tabs.late")}
          </TabsTrigger>
          <TabsTrigger
            value="settings"
            className="rounded-[8px] px-4 py-2 text-[13px] font-medium text-[#8B8B92] data-[state=active]:bg-[#17171A] data-[state=active]:text-white transition-all shadow-none shrink-0 whitespace-nowrap"
          >
            {t("admin.tabs.settings")}
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Leave Requests */}
        <TabsContent value="requests" className="mt-0 flex-1 min-h-0 overflow-hidden data-[state=inactive]:hidden">
          <LeaveRequestsTab
            statusFilter={data.statusFilter}
            setStatusFilter={data.setStatusFilter}
            selectedYear={data.selectedYear}
            setSelectedYear={data.setSelectedYear}
            leaveTypeFilter={data.leaveTypeFilter}
            setLeaveTypeFilter={data.setLeaveTypeFilter}
            submittedDate={data.submittedDate}
            setSubmittedDate={data.setSubmittedDate}
            summaryStats={data.summaryStats}
            setShowBalanceDialog={data.setShowBalanceDialog}
            filtered={data.filtered}
            requests={data.requests}
            employeeUsage={data.employeeUsage}
            annualEntitlement={data.annualEntitlement}
            selectedLeaveIds={data.selectedLeaveIds}
            setSelectedLeaveIds={data.setSelectedLeaveIds}
            setBulkDeleteLeaveOpen={data.setBulkDeleteLeaveOpen}
            setActionModal={data.setActionModal}
          />
        </TabsContent>

        {/* Tab 2: WFH / Remote Requests */}
        <TabsContent value="wfh" className="mt-0 flex-1 min-h-0 overflow-hidden data-[state=inactive]:hidden">
          <WFHRequestsTab
            wfhStatusFilter={data.wfhStatusFilter}
            setWfhStatusFilter={data.setWfhStatusFilter}
            wfhFiltered={data.wfhFiltered}
            selectedWfhIds={data.selectedWfhIds}
            setSelectedWfhIds={data.setSelectedWfhIds}
            setBulkDeleteWfhOpen={data.setBulkDeleteWfhOpen}
            expandedId={data.expandedId}
            setExpandedId={data.setExpandedId}
            handleWfhAction={data.handleWfhAction}
            setWfhDeleteId={data.setWfhDeleteId}
          />
        </TabsContent>

        {/* Tab 3: Leave Calendar */}
        <TabsContent value="calendar" className="mt-0 flex-1 min-h-0 overflow-y-auto data-[state=inactive]:hidden">
          {calendarTab}
        </TabsContent>

        {/* Late arrival deductions */}
        <TabsContent value="late" className="mt-0 flex-1 min-h-0 overflow-hidden data-[state=inactive]:hidden">
          <LateDeductionsTab />
        </TabsContent>

        {/* Tab 4: Leave Settings */}
        <TabsContent value="settings" className="mt-0 flex-1 min-h-0 overflow-y-auto data-[state=inactive]:hidden">
          {settingsTab}
        </TabsContent>
      </Tabs>
      </>)}

      {/* Modal Dialogs */}
      <LeaveAdminModals
        showBalanceDialog={data.showBalanceDialog}
        setShowBalanceDialog={data.setShowBalanceDialog}
        employeeBalanceData={data.employeeBalanceData}
        actionModal={data.actionModal}
        setActionModal={data.setActionModal}
        adminComment={data.adminComment}
        setAdminComment={data.setAdminComment}
        adminCommentTranslated={adminCommentTranslated}
        setAdminCommentTranslated={setAdminCommentTranslated}
        handleAction={async () => { await handleLocalizedAction(); }}
        processing={data.processing}
        deleteId={data.deleteId}
        setDeleteId={data.setDeleteId}
        handleDelete={data.handleDelete}
        deleting={data.deleting}
        wfhDeleteId={data.wfhDeleteId}
        setWfhDeleteId={data.setWfhDeleteId}
        handleWfhDelete={data.handleWfhDelete}
        wfhDeleting={data.wfhDeleting}
        bulkDeleteLeaveOpen={data.bulkDeleteLeaveOpen}
        setBulkDeleteLeaveOpen={data.setBulkDeleteLeaveOpen}
        selectedLeaveIds={data.selectedLeaveIds}
        handleBulkDeleteLeave={data.handleBulkDeleteLeave}
        bulkDeleteWfhOpen={data.bulkDeleteWfhOpen}
        setBulkDeleteWfhOpen={data.setBulkDeleteWfhOpen}
        selectedWfhIds={data.selectedWfhIds}
        handleBulkDeleteWfh={data.handleBulkDeleteWfh}
        showBulkEnableConfirm={data.showBulkEnableConfirm}
        setShowBulkEnableConfirm={data.setShowBulkEnableConfirm}
        bulkRemoteFrom={data.bulkRemoteFrom}
        bulkRemoteTo={data.bulkRemoteTo}
        handleBulkEnable={data.handleBulkEnable}
        bulkRemoteSubmitting={data.bulkRemoteSubmitting}
        showBulkDisableConfirm={data.showBulkDisableConfirm}
        setShowBulkDisableConfirm={data.setShowBulkDisableConfirm}
        handleBulkDisable={data.handleBulkDisable}
      />
    </div>
  );
}
