import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useLogSubmitData } from "@/hooks/useLogSubmitData";
import { stripHtml } from "@/lib/utils";
import {
  buildTranslationsPayload,
  getFieldTranslation,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { LogProgressHeader } from "@/components/log-submit/LogProgressHeader";
import { LogSubmissionFormCard } from "@/components/log-submit/LogSubmissionFormCard";
import { PendingDraftLogsList } from "@/components/log-submit/PendingDraftLogsList";
import { SubmittedDateLogsHistory } from "@/components/log-submit/SubmittedDateLogsHistory";
import { LogSubmitModals } from "@/components/log-submit/LogSubmitModals";
import { EmployeeLogHeader } from "@/components/employee/logs/EmployeeLogHeader";
import { EmployeeLogEntryCard } from "@/components/employee/logs/EmployeeLogEntryCard";
import { EmployeeLogSidebar } from "@/components/employee/logs/EmployeeLogSidebar";
import { EmployeeDraftLogsCard } from "@/components/employee/logs/EmployeeDraftLogsCard";
import { EmployeeSubmittedDateLogsCard } from "@/components/employee/logs/EmployeeSubmittedDateLogsCard";
import { TimerPrefillBanner } from "@/components/task-timer/TimerPrefillBanner";

export default function LogSubmitPage() {
  const { t } = useTranslation("logs");
  const { profile } = useAuth();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const data = useLogSubmitData();
  const isEmployeePortal = profile?.role === "employee";
  const [descTranslated, setDescTranslated] = useState("");

  const handleStartEdit = (log: any) => {
    setDescTranslated(getFieldTranslation(log.translations, "description", language));
    data.startEdit(log);
  };

  const handleCancelEdit = () => {
    setDescTranslated("");
    data.cancelEdit();
  };

  const handleAddLog = async (formData: any) => {
    if (language !== "en") {
      const check = validateLocalizedField(
        stripHtml(formData.description || ""),
        stripHtml(descTranslated || ""),
        language,
        { required: true, minLength: 20 }
      );
      if (!check.valid) {
        toast.error(check.error);
        return;
      }
    }

    const currentEditId = data.editId;
    const existingDraft = currentEditId
      ? data.pendingLogs.find((l: any) => l.id === currentEditId)
      : null;
    const prevDraftIds = new Set(data.pendingLogs.map((l: any) => l.id));

    await data.onAddLog(formData);

    // data.onAddLog resets description to "" on success
    if (data.form.getValues("description") === "") {
      if (language !== "en") {
        const translationsPayload = buildTranslationsPayload(
          existingDraft?.translations,
          language,
          { description: descTranslated }
        );
        if (currentEditId) {
          await supabase
            .from("daily_logs")
            .update({ translations: translationsPayload } as any)
            .eq("id", currentEditId)
            .eq("status", "draft");
        } else if (profile?.id) {
          const { data: latestDrafts } = await supabase
            .from("daily_logs")
            .select("id")
            .eq("user_id", profile.id)
            .eq("status", "draft")
            .order("created_at", { ascending: false })
            .limit(5);
          const newest = (latestDrafts || []).find((d: any) => !prevDraftIds.has(d.id));
          if (newest) {
            await supabase
              .from("daily_logs")
              .update({ translations: translationsPayload } as any)
              .eq("id", newest.id)
              .eq("status", "draft");
          }
        }
        queryClient.invalidateQueries({ queryKey: ["my-draft-logs"] });
      }
      setDescTranslated("");
    }
  };

  if (isEmployeePortal) {
    return (
      <div className="space-y-5">
        <EmployeeLogHeader onOpenHistory={() => data.navigate("/logs/my")} />

        <TimerPrefillBanner session={data.activeTimerSession} />

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.55fr)_minmax(280px,0.75fr)] gap-4 items-start">
          <EmployeeLogEntryCard
            form={data.form}
            projects={data.projects}
            editId={data.editId}
            isLocked={data.isLocked}
            isTimerLocked={data.isTimerLocked}
            isManualEntryBlocked={data.isManualEntryBlocked}
            selectedDateApprovedLeave={data.selectedDateApprovedLeave}
            isOnApprovedLeaveForSelectedDate={data.isOnApprovedLeaveForSelectedDate}
            isApprovedLeaveDate={data.isApprovedLeaveDate}
            isCalendarOpen={data.isCalendarOpen}
            setIsCalendarOpen={data.setIsCalendarOpen}
            overtimeEnabled={data.overtimeEnabled}
            workingDays={data.workingDays}
            effectiveLogEditDays={data.effectiveLogEditDays}
            today={data.today}
            logsTotals={data.logsTotals}
            selectedProjectId={data.selectedProjectId}
            tasksWithRemaining={data.tasksWithRemaining}
            selectedTask={data.selectedTask}
            workflowStatuses={data.workflowStatuses}
            allowedTransitions={data.allowedTransitions}
            declareOutcome={data.declareOutcome}
            setDeclareOutcome={data.setDeclareOutcome}
            selectedOutcomeStatusId={data.selectedOutcomeStatusId}
            setSelectedOutcomeStatusId={data.setSelectedOutcomeStatusId}
            dependencyWarning={data.dependencyWarning}
            descValue={data.descValue}
            selectedDate={data.selectedDate}
            totalHoursForSelectedDate={data.totalHoursForSelectedDate}
            onAddLog={data.onAddLog}
            cancelEdit={data.cancelEdit}
            navigate={data.navigate}
          />

          <EmployeeLogSidebar
            selectedDate={data.selectedDate}
            expectedDailyHours={data.effectiveExpectedDailyHours}
            hourlyLeaveCap={data.selectedDateCap}
            totalHoursForSelectedDate={data.totalHoursForSelectedDate}
            submittedHours={data.submittedHours}
            progressPercentage={data.progressPercentage}
            remainingHoursForTarget={data.remainingHoursForTarget}
            overtimeEnabled={data.overtimeEnabled}
          />
        </div>

        <EmployeeDraftLogsCard
          pendingLogs={data.pendingLogs}
          selectedDraftIds={data.selectedDraftIds}
          setSelectedDraftIds={data.setSelectedDraftIds}
          setBulkDeleteDraftOpen={data.setBulkDeleteDraftOpen}
          setShowSubmitConfirm={data.setShowSubmitConfirm}
          submitting={data.submitting}
          startEdit={data.startEdit}
          setDeleteConfirmId={data.setDeleteConfirmId}
        />

        <EmployeeSubmittedDateLogsCard
          dateLogs={data.dateLogs}
          selectedDate={data.selectedDate}
          resolvedShiftEnd={data.resolvedShiftEnd}
        />

        <LogSubmitModals
          showSubmitConfirm={data.showSubmitConfirm}
          setShowSubmitConfirm={data.setShowSubmitConfirm}
          submitting={data.submitting}
          pendingLogs={data.pendingLogs}
          declaredMoves={data.declaredMoves}
          logsAreAllForToday={data.logsAreAllForToday}
          handleSubmitAll={data.handleSubmitAll}
          deleteConfirmId={data.deleteConfirmId}
          setDeleteConfirmId={data.setDeleteConfirmId}
          removePendingLog={data.removePendingLog}
          bulkDeleteDraftOpen={data.bulkDeleteDraftOpen}
          setBulkDeleteDraftOpen={data.setBulkDeleteDraftOpen}
          selectedDraftIds={data.selectedDraftIds}
          handleBulkDeleteDrafts={data.handleBulkDeleteDrafts}
        />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      {/* Header & Daily Hours Progress */}
      <LogProgressHeader
        selectedDate={data.selectedDate}
        expectedDailyHours={data.effectiveExpectedDailyHours}
        hourlyLeaveCap={data.selectedDateCap}
        totalHoursForSelectedDate={data.totalHoursForSelectedDate}
        submittedHours={data.submittedHours}
        progressPercentage={data.progressPercentage}
        remainingHoursForTarget={data.remainingHoursForTarget}
      />

      {/* Main Form Card */}
      <TimerPrefillBanner session={data.activeTimerSession} />
      <LogSubmissionFormCard
        form={data.form}
        projects={data.projects}
        editId={data.editId}
        isLocked={data.isLocked}
        isTimerLocked={data.isTimerLocked}
        isManualEntryBlocked={data.isManualEntryBlocked}
        selectedDateApprovedLeave={data.selectedDateApprovedLeave}
        isOnApprovedLeaveForSelectedDate={data.isOnApprovedLeaveForSelectedDate}
        isApprovedLeaveDate={data.isApprovedLeaveDate}
        isCalendarOpen={data.isCalendarOpen}
        setIsCalendarOpen={data.setIsCalendarOpen}
        overtimeEnabled={data.overtimeEnabled}
        workingDays={data.workingDays}
        workingDaysOfWeek={data.workingDaysOfWeek}
        isTodayNonWorkingDay={data.isTodayNonWorkingDay}
        isSelectedDateNonWorkingDay={data.isSelectedDateNonWorkingDay}
        effectiveLogEditDays={data.effectiveLogEditDays}
        today={data.today}
        logsTotals={data.logsTotals}
        selectedProjectId={data.selectedProjectId}
        tasksWithRemaining={data.tasksWithRemaining}
        selectedTask={data.selectedTask}
        workflowStatuses={data.workflowStatuses}
        allowedTransitions={data.allowedTransitions}
        declareOutcome={data.declareOutcome}
        setDeclareOutcome={data.setDeclareOutcome}
        selectedOutcomeStatusId={data.selectedOutcomeStatusId}
        setSelectedOutcomeStatusId={data.setSelectedOutcomeStatusId}
        dependencyWarning={data.dependencyWarning}
        descValue={data.descValue}
        descTranslated={descTranslated}
        setDescTranslated={setDescTranslated}
        selectedDate={data.selectedDate}
        totalHoursForSelectedDate={data.totalHoursForSelectedDate}
        onAddLog={handleAddLog}
        cancelEdit={handleCancelEdit}
        navigate={data.navigate}
      />

      {/* Unsubmitted Pending Draft Logs */}
      <PendingDraftLogsList
        pendingLogs={data.pendingLogs}
        selectedDraftIds={data.selectedDraftIds}
        setSelectedDraftIds={data.setSelectedDraftIds}
        setBulkDeleteDraftOpen={data.setBulkDeleteDraftOpen}
        setShowSubmitConfirm={data.setShowSubmitConfirm}
        submitting={data.submitting}
        startEdit={handleStartEdit}
        setDeleteConfirmId={data.setDeleteConfirmId}
      />

      {/* Submitted Logs History for Selected Date */}
      <SubmittedDateLogsHistory
        dateLogs={data.dateLogs}
        selectedDate={data.selectedDate}
        resolvedShiftEnd={data.resolvedShiftEnd}
      />

      {/* Help Info Footer */}
      <div className="flex items-center gap-3 p-4 bg-muted/40 rounded-xl border-black border border-2 border-dashed text-muted-foreground">
        <AlertCircle className="h-5 w-5 shrink-0" />
        <p className="text-xs">
          {data.overtimeEnabled ? t("submit.tipOvertime") : t("submit.tipStandard")}
        </p>
      </div>

      {/* Confirmation & Action Modals */}
      <LogSubmitModals
        showSubmitConfirm={data.showSubmitConfirm}
        setShowSubmitConfirm={data.setShowSubmitConfirm}
        submitting={data.submitting}
        pendingLogs={data.pendingLogs}
        declaredMoves={data.declaredMoves}
        logsAreAllForToday={data.logsAreAllForToday}
        handleSubmitAll={data.handleSubmitAll}
        deleteConfirmId={data.deleteConfirmId}
        setDeleteConfirmId={data.setDeleteConfirmId}
        removePendingLog={data.removePendingLog}
        bulkDeleteDraftOpen={data.bulkDeleteDraftOpen}
        setBulkDeleteDraftOpen={data.setBulkDeleteDraftOpen}
        selectedDraftIds={data.selectedDraftIds}
        handleBulkDeleteDrafts={data.handleBulkDeleteDrafts}
      />
    </div>
  );
}
