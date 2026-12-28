import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { translateError } from "@/lib/errorTranslator";
import { formatDate, formatNumber } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  getLocalizedText,
  validateLocalizedField,
  buildTranslationsPayload,
} from "@/lib/localizedContent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DataRow, RowPrimary, RowSecondary, RowDataItem, RowBadgeItem, TableHeader, editButtonClass } from "@/components/ui/data-row";
import { ChevronDown, ChevronRight, CheckCircle2, Send, AlertTriangle, Link2 } from "lucide-react";
import { getAvatarUrl, truncateWords, hasRichContent, stripHtml } from "@/lib/utils";
import { PRIORITY_PILL_CLASS } from "@/lib/clientTaskBuckets";
import { AdminActionItemsPanel } from "@/components/project/AdminActionItemsPanel";
import { createProjectRelatedNotifications } from "@/lib/notification-helpers";
import { TruncatedTitle } from "@/components/ui/truncated-title";

interface ProjectActionItemsTabProps {
  id: string;
  actionItems: any[];
  tasks: any[];
  profile: any;
  isAdmin: boolean;
  isClient: boolean;
  queryClient: any;
  expandedActionItemId: string | null;
  setExpandedActionItemId: (id: string | null) => void;
  actionItemMessages: any[];
  PRIORITY_COLORS: Record<string, string>;
  project?: any;
  setAddTaskOpen?: (b: boolean) => void;
  setTaskTitle?: (s: string) => void;
}

function initials(name: string) {
  return (
    (name || "")
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

export function ProjectActionItemsTab({
  id,
  actionItems,
  tasks,
  profile,
  isAdmin,
  isClient,
  queryClient,
  expandedActionItemId,
  setExpandedActionItemId,
  actionItemMessages,
  PRIORITY_COLORS,
  setAddTaskOpen,
  setTaskTitle,
}: ProjectActionItemsTabProps) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const [actionItemSubTab, setActionItemSubTab] = useState<"all" | "blockers" | "dependencies">("all");
  const [newActionItemMessage, setNewActionItemMessage] = useState("");
  const [newActionItemMessageTranslated, setNewActionItemMessageTranslated] = useState("");

  const renderMessageContent = (content: string) => {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const parts = content.split(urlRegex);
    return parts.map((part, i) =>
      urlRegex.test(part) ? (
        <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline hover:text-blue-800 break-all">
          {part}
        </a>
      ) : (
        <span key={i}>{part}</span>
      )
    );
  };

  const sendActionItemMessage = async (actionItemId: string) => {
    if (!profile) return;
    const validation = validateLocalizedField(newActionItemMessage, newActionItemMessageTranslated, language, {
      required: true,
    });
    if (!validation.valid) {
      toast.error(validation.error);
      return;
    }
    const translations = buildTranslationsPayload(null, language, {
      content: newActionItemMessageTranslated,
    });
    const { error } = await supabase.from("client_action_item_messages").insert({
      action_item_id: actionItemId,
      sender_id: profile.id,
      content: newActionItemMessage.trim(),
      translations,
    } as any);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    setNewActionItemMessage("");
    setNewActionItemMessageTranslated("");
    queryClient.invalidateQueries({ queryKey: ["action-item-messages", actionItemId] });
  };

  const completeActionItem = async (itemId: string) => {
    if (!id || !profile) return;

    const { data: completedItem } = await supabase
      .from("client_action_items")
      .select("title, translations, blocker_id, requested_by, assigned_to")
      .eq("id", itemId)
      .single();

    const { error } = await supabase
      .from("client_action_items")
      .update({ status: "completed", completed_at: new Date().toISOString(), resolved_by: profile.id })
      .eq("id", itemId)
      .eq("project_id", id);

    if (error) {
      toast.error(translateError(error));
      return;
    }
    toast.success(t("actionItems.completedToast"));

    if (completedItem?.blocker_id) {
      const { data: blockerRow } = await supabase
        .from("task_blockers")
        .select("id, description, translations, raised_by, task_id")
        .eq("id", completedItem.blocker_id)
        .maybeSingle();

      const { error: rpcErr } = await supabase.rpc("resolve_blocker_cascade", {
        p_blocker_id: completedItem.blocker_id,
        p_resolved_by: profile.id,
      });

      if (rpcErr) {
        await supabase
          .from("task_blockers")
          .update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: profile.id })
          .eq("id", completedItem.blocker_id);
      }

      const linkedTask = (tasks || []).find((t: any) => t.id === blockerRow?.task_id);
      await createProjectRelatedNotifications({
        createdByUserId: profile.id,
        projectId: id,
        type: "blocker_resolved",
        title: "Blocker Resolved",
        message: `${profile.full_name || "A user"} resolved blocker "${stripHtml(blockerRow?.description) || completedItem.title}"${linkedTask?.title ? ` on task "${linkedTask.title}"` : ""}`,
        recipientUserIds: [
          blockerRow?.raised_by,
          linkedTask?.assigned_to,
          completedItem?.assigned_to,
          completedItem?.requested_by,
        ],
      });
    } else {
      await createProjectRelatedNotifications({
        createdByUserId: profile.id,
        projectId: id,
        type: "action_item_completed",
        title: "Action Item Completed",
        message: `${profile.full_name || "A user"} completed action item "${completedItem?.title || "Action Item"}"`,
        recipientUserIds: [completedItem?.assigned_to, completedItem?.requested_by],
      });
    }

    queryClient.invalidateQueries({ queryKey: ["project-action-items", id] });
    queryClient.invalidateQueries({ queryKey: ["project-blockers-all", id] });
    queryClient.invalidateQueries({ queryKey: ["client-sidebar-nav-counts", id] });
    queryClient.invalidateQueries({ queryKey: ["project-tasks", id] });
  };

  // Filter items according to role and subtab
  const relevantItems = actionItems.filter((a: any) => {
    if (isClient) {
      return a.visible_to_client !== false;
    }
    if (!isAdmin) {
      return a.assigned_to === profile?.id || a.requested_by === profile?.id;
    }
    return true;
  });

  const blockerItems = relevantItems.filter((a: any) => !!a.blocker_id);
  const dependencyItems = relevantItems.filter((a: any) => !a.blocker_id);

  const activeTabItems =
    actionItemSubTab === "blockers" ? blockerItems : actionItemSubTab === "dependencies" ? dependencyItems : relevantItems;

  const clientTabs = [
    { key: "blockers" as const, label: t("actionItems.tabBlockers"), count: blockerItems.length },
    { key: "dependencies" as const, label: t("actionItems.tabDependencies"), count: dependencyItems.length },
    { key: "all" as const, label: t("actionItems.tabAll"), count: relevantItems.length },
  ];
  const activeClientTabLabel = clientTabs.find((tab) => tab.key === actionItemSubTab)?.label || t("actionItems.tabAll");

  const emptyCopy =
    actionItemSubTab === "blockers"
      ? t("actionItems.emptyBlockersClient")
      : actionItemSubTab === "dependencies"
        ? t("actionItems.emptyDepsClient")
        : t("actionItems.empty");

  if (!isClient) {
    return (
      <AdminActionItemsPanel
        id={id}
        actionItems={relevantItems}
        tasks={tasks}
        profile={profile}
        queryClient={queryClient}
        expandedActionItemId={expandedActionItemId}
        setExpandedActionItemId={setExpandedActionItemId}
        actionItemMessages={actionItemMessages}
        setAddTaskOpen={setAddTaskOpen ?? (() => { })}
        setTaskTitle={setTaskTitle ?? (() => { })}
        completeActionItem={completeActionItem}
        sendActionItemMessage={sendActionItemMessage}
        newActionItemMessage={newActionItemMessage}
        setNewActionItemMessage={setNewActionItemMessage}
        newActionItemMessageTranslated={newActionItemMessageTranslated}
        setNewActionItemMessageTranslated={setNewActionItemMessageTranslated}
        renderMessageContent={renderMessageContent}
        isAdmin={isAdmin}
      />
    );
  }

  if (isClient) {
    return (
      <div>
        <h3 className="client-section-title">{t("actionItems.title")}</h3>

        <div className="flex items-center gap-[18px] border-b border-[#E5E5E8] mb-[18px]">
          {clientTabs.map((tab) => {
            const active = actionItemSubTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActionItemSubTab(tab.key)}
                className={
                  active
                    ? "h-[35px] border-none bg-[#253246] text-white font-semibold text-[9.5px] rounded-[7px] px-2.5 mb-[5px] inline-flex items-center gap-[7px] cursor-pointer"
                    : "h-[35px] border-none bg-transparent text-[#5A5A60] text-[9.5px] p-0 inline-flex items-center gap-[7px] cursor-pointer"
                }
              >
                {tab.label}
                <span
                  className={
                    active
                      ? "min-w-[22px] h-[18px] px-1.5 rounded-full bg-[#3B495F] text-white text-[8px] font-semibold inline-flex items-center justify-center"
                      : "min-w-[22px] h-[18px] px-1.5 rounded-full bg-[#EEF0F4] text-[#626874] text-[8px] font-semibold inline-flex items-center justify-center"
                  }
                >
                  {formatNumber(tab.count)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="client-table-card">
          <div className="flex items-center justify-between gap-3 px-3.5 py-[11px] border-b border-[#E9E9EC] bg-[#FCFCFD]">
            <div>
              <div className="text-[10.5px] font-semibold text-[#17171A]">{activeClientTabLabel}</div>
              <div className="text-[8.5px] text-[#8F8F96] mt-0.5">{t("actionItems.clientTableSub")}</div>
            </div>
          </div>

          <div className="overflow-hidden">
            <table className="w-full table-fixed border-collapse">
              <thead>
                <tr>
                  {(
                    [
                      { label: t("actionItems.colActionItem"), w: "w-[22%]" },
                      { label: t("actionItems.colPriority"), w: "w-[9%]" },
                      { label: t("actionItems.colStatus"), w: "w-[9%]" },
                      { label: t("actionItems.colDue"), w: "w-[9%]" },
                      { label: t("actionItems.colRequestedBy"), w: "w-[11%]" },
                      { label: t("actionItems.colVisibility"), w: "w-[8%]" },
                      { label: t("actionItems.colBlocker"), w: "w-[8%]" },
                      { label: t("actionItems.colRelatedTask"), w: "w-[13%]" },
                      { label: t("actionItems.colAssignedTo"), w: "w-[11%]" },
                    ] as const
                  ).map((h) => (
                    <th
                      key={h.label}
                      className={`text-start text-[#9595A0] text-[9px] font-medium tracking-[0.02em] uppercase px-2.5 py-2.5 border-b border-[#E2E2E5] bg-white ${h.w}`}
                    >
                      {h.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeTabItems.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-5 py-[38px] text-center text-[9.5px] text-[#96969D]">
                      {emptyCopy}
                    </td>
                  </tr>
                ) : (
                  activeTabItems.map((a: any) => {
                    const isExpanded = expandedActionItemId === a.id;
                    const linkedTask = (tasks || []).find((tk: any) => tk.id === a.blockers?.task_id);
                    const due = a.due_date || linkedTask?.due_date;
                    const assignedName = a.assigned_to_user?.full_name;
                    const statusTone =
                      a.status === "completed"
                        ? "bg-[#E5F7EA] text-[#188344]"
                        : a.status === "waived"
                          ? "bg-[#F2F2F4] text-[#5D5D64]"
                          : "bg-[#FFF4D8] text-[#8F6811]";
                    const blockerTone =
                      !a.blockers
                        ? null
                        : a.blockers.status === "resolved"
                          ? "bg-[#E5F7EA] text-[#188344]"
                          : "bg-[#FFF4D8] text-[#8F6811]";

                    return (
                      <React.Fragment key={a.id}>
                        <tr
                          className="border-b border-[#F3F3F5] last:border-0 hover:bg-[#FAFAFB] cursor-pointer"
                          onClick={() => setExpandedActionItemId(isExpanded ? null : a.id)}
                        >
                          <td className="px-2.5 py-3 align-top">
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="text-[10px] text-[#8B8B92] mt-0.5 shrink-0 w-3">
                                {isExpanded ? "▾" : "▸"}
                              </span>
                              <div className="min-w-0 overflow-hidden">
                                <TruncatedTitle
                                  as="div"
                                  text={getLocalizedText(a.title, (a as any).translations, "title", language)}
                                  className="text-[10.5px] font-semibold text-[#202024] leading-[1.45] truncate"
                                />
                                <div className="text-[8.3px] text-[#96969D] mt-0.5 truncate">{t("actionItems.clientActionItem")}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-2.5 py-3 align-middle">
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[8px] font-semibold capitalize max-w-full truncate ${PRIORITY_PILL_CLASS[a.priority] || "bg-[#F0F0F2] text-[#55555B]"
                                }`}
                            >
                              {t(`common:priorities.${a.priority || "medium"}`, a.priority || "medium")}
                            </span>
                          </td>
                          <td className="px-2.5 py-3 align-middle">
                            <span
                              className={`inline-flex items-center min-h-[22px] px-1.5 rounded-md text-[8px] font-semibold capitalize max-w-full truncate ${statusTone}`}
                            >
                              {t(`common:statuses.${a.status || "pending"}`, a.status || "pending")}
                            </span>
                          </td>
                          <td className="px-2.5 py-3 align-middle text-[9px] text-[#4C4C53] truncate">
                            {due ? (
                              formatDate(new Date(due + "T00:00:00"), "MMM d, yyyy")
                            ) : (
                              <span className="text-[#A0A0A6]">{t("actionItems.noDate")}</span>
                            )}
                          </td>
                          <td className="px-2.5 py-3 align-middle text-[9px] text-[#4C4C53] truncate" title={a.requested_by_user?.full_name || ""}>
                            {a.requested_by_user?.full_name || "—"}
                          </td>
                          <td className="px-2.5 py-3 align-middle">
                            {a.visible_to_client !== false ? (
                              <span className="inline-flex items-center min-h-[22px] px-1.5 rounded-md text-[8px] font-semibold bg-[#EAF1FF] text-[#3B68B5]">
                                {t("actionItems.clientBadge")}
                              </span>
                            ) : (
                              <span className="text-[9px] text-[#A0A0A6]">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-3 align-middle">
                            {a.blockers && blockerTone ? (
                              <span
                                className={`inline-flex items-center min-h-[22px] px-1.5 rounded-md text-[8px] font-semibold ${blockerTone}`}
                              >
                                {a.blockers.status === "resolved" ? t("actionItems.blockerResolved") : t("actionItems.blockerActive")}
                              </span>
                            ) : (
                              <span className="text-[9px] text-[#A0A0A6]">—</span>
                            )}
                          </td>
                          <td
                            className="px-2.5 py-3 align-middle text-[9px] text-[#4C4C53] truncate"
                            title={linkedTask ? getLocalizedText(linkedTask.title, (linkedTask as any).translations, "title", language) : ""}
                          >
                            {linkedTask ? getLocalizedText(linkedTask.title, (linkedTask as any).translations, "title", language) : "—"}
                          </td>
                          <td className="px-2.5 py-3 align-middle">
                            {assignedName ? (
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="w-5 h-5 rounded-full bg-[#EEF1F5] text-[#5E6470] text-[7px] font-bold flex items-center justify-center flex-none">
                                  {initials(assignedName)}
                                </span>
                                <span className="text-[9px] text-[#4C4C53] truncate" title={assignedName}>
                                  {assignedName}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[9px] text-[#A0A0A6]">—</span>
                            )}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr>
                            <td colSpan={9} className="px-3.5 py-4 bg-[#FAFAFB]">
                              {a.description ? (
                                <RichTextDisplay
                                  content={getLocalizedText(a.description, (a as any).translations, "description", language)}
                                  className="text-[11px] text-[#5D5D64] mb-2"
                                />
                              ) : (
                                <p className="text-[9.5px] text-[#96969D]">{t("actionItems.noDetails")}</p>
                              )}
                              {a.status === "completed" && a.resolver && (
                                <div className="bg-[#E8F7EC] border border-[#CDEBD7] rounded-[9px] px-3 py-2 text-[11px] text-[#1A8B49]">
                                  {a.completed_at
                                    ? t("actionItems.resolvedByOn", {
                                      name: a.resolver.full_name,
                                      date: formatDate(new Date(a.completed_at), "MMM d, yyyy"),
                                    })
                                    : t("actionItems.resolvedBy", { name: a.resolver.full_name })}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">{t("actionItems.title")}</h3>
      </div>

      {relevantItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <CheckCircle2 className="h-12 w-12 text-muted-foreground/40 mb-3" />
          <p className="text-sm text-muted-foreground">{t("actionItems.empty")}</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap border-b border-gray-200 pb-2">
            {(
              [
                { key: "blockers" as const, label: t("actionItems.tabBlockers"), count: blockerItems.length },
                { key: "dependencies" as const, label: t("actionItems.tabDependencies"), count: dependencyItems.length },
                { key: "all" as const, label: t("actionItems.tabAll"), count: relevantItems.length },
              ] as const
            ).map((tab) => {
              const active = actionItemSubTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActionItemSubTab(tab.key)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all flex items-center gap-2 ${active
                    ? tab.key === "blockers"
                      ? "bg-rose-50 text-rose-700 border border-rose-200 shadow-sm"
                      : tab.key === "dependencies"
                        ? "bg-blue-50 text-blue-700 border border-blue-200 shadow-sm"
                        : "bg-gray-800 text-white shadow-sm"
                    : "text-gray-600 hover:bg-gray-100"
                    }`}
                >
                  {tab.key === "blockers" && <AlertTriangle className="w-3.5 h-3.5 inline me-1 text-rose-500" />}
                  {tab.key === "dependencies" && <Link2 className="w-3.5 h-3.5 inline me-1 text-blue-500" />}
                  {tab.label}
                  <Badge
                    className={
                      active
                        ? tab.key === "blockers"
                          ? "bg-rose-600 text-white hover:bg-rose-600"
                          : tab.key === "dependencies"
                            ? "bg-blue-600 text-white hover:bg-blue-600"
                            : "bg-gray-700 text-white hover:bg-gray-700"
                        : "bg-gray-200 text-gray-700"
                    }
                  >
                    {formatNumber(tab.count)}
                  </Badge>
                </button>
              );
            })}
          </div>

          {activeTabItems.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              {actionItemSubTab === "blockers"
                ? t("actionItems.emptyBlockers")
                : actionItemSubTab === "dependencies"
                  ? t("actionItems.emptyDeps")
                  : t("actionItems.empty")}
            </p>
          ) : (
            <div>
              <TableHeader gridCols="1fr 80px 100px 96px 96px 80px 80px 80px 100px 80px">
                <span>{t("actionItems.colTitle")}</span>
                <span>{t("actionItems.colPriority")}</span>
                <span>{t("actionItems.colStatus")}</span>
                <span>{t("actionItems.colDueDate")}</span>
                <span>{t("actionItems.colRequested")}</span>
                <span>{t("actionItems.colVisible")}</span>
                <span>{t("actionItems.colBlocker")}</span>
                <span>{t("actionItems.colRelatedTask")}</span>
                <span>{t("actionItems.colAssigned")}</span>
                <span className="text-end">{t("actionItems.colActions")}</span>
              </TableHeader>
              {activeTabItems.map((a: any) => {
                const isExpanded = expandedActionItemId === a.id;
                const linkedTask = (tasks || []).find((tk: any) => tk.id === a.blockers?.task_id);
                const due = a.due_date || linkedTask?.due_date;
                return (
                  <div key={a.id}>
                    <DataRow gridCols="1fr 80px 100px 96px 96px 80px 80px 80px 100px 80px">
                      <div className="flex items-center gap-2 cursor-pointer" onClick={() => setExpandedActionItemId(isExpanded ? null : a.id)}>
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 rtl-flip" />
                        )}
                        <div>
                          <RowPrimary>{getLocalizedText(a.title, (a as any).translations, "title", language)}</RowPrimary>
                          {a.description && (
                            <RowSecondary>
                              {truncateWords(getLocalizedText(a.description, (a as any).translations, "description", language), 6)}
                            </RowSecondary>
                          )}
                        </div>
                      </div>
                      <RowBadgeItem label={t("actionItems.colPriority")}>
                        <Badge className={PRIORITY_COLORS[a.priority] || "bg-gray-100 text-gray-800"}>
                          {t(`common:priorities.${a.priority || "medium"}`, a.priority || "medium")}
                        </Badge>
                      </RowBadgeItem>
                      <RowBadgeItem label={t("actionItems.colStatus")}>
                        <Badge
                          className={
                            a.status === "completed"
                              ? "bg-green-100 text-green-800"
                              : a.status === "waived"
                                ? "bg-gray-100 text-gray-800"
                                : "bg-yellow-100 text-yellow-800"
                          }
                        >
                          {t(`common:statuses.${a.status}`, a.status)}
                        </Badge>
                      </RowBadgeItem>
                      <RowDataItem label={t("actionItems.colDueDate")}>{due ? formatDate(new Date(due + "T00:00:00"), "MMM d, yyyy") : "—"}</RowDataItem>
                      <RowDataItem label={t("actionItems.colRequested")}>{a.requested_by_user?.full_name || "—"}</RowDataItem>
                      <RowBadgeItem label={t("actionItems.colVisible")}>
                        {a.visible_to_client ? <Badge className="bg-blue-100 text-blue-800">{t("actionItems.clientBadge")}</Badge> : <span className="text-muted-foreground">—</span>}
                      </RowBadgeItem>
                      <RowBadgeItem label={t("actionItems.colBlocker")}>
                        {a.blockers ? (
                          <Badge className={a.blockers.status === "resolved" ? "bg-green-100 text-green-800" : "bg-orange-100 text-orange-800"}>
                            {a.blockers.status === "resolved" ? t("actionItems.blockerResolved") : t("actionItems.blockerActive")}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </RowBadgeItem>
                      <RowDataItem label={t("actionItems.colRelatedTask")}>
                        {linkedTask ? getLocalizedText(linkedTask.title, (linkedTask as any).translations, "title", language) : "—"}
                      </RowDataItem>
                      <RowDataItem label={t("actionItems.colAssigned")}>{a.assigned_to_user?.full_name || "—"}</RowDataItem>
                      <div style={{ justifySelf: "end" }} className="flex items-center gap-1">
                        {a.status === "pending" && (
                          <button onClick={() => completeActionItem(a.id)} className={editButtonClass} title={t("actionItems.markResolved")}>
                            <CheckCircle2 className="h-4 w-4 text-green-600" />
                          </button>
                        )}
                      </div>
                    </DataRow>
                    {isExpanded && (
                      <div className="bg-[#f9fafb] border-t border-[#e5e7eb] px-4 py-4 space-y-4 ms-6">
                        {a.description && (
                          <RichTextDisplay
                            content={getLocalizedText(a.description, (a as any).translations, "description", language)}
                            className="text-sm text-muted-foreground"
                          />
                        )}
                        <div className="flex flex-wrap gap-3 text-sm">
                          {due && (
                            <span className="text-muted-foreground">
                              {t("actionItems.dueLabel")}{" "}
                              <span className="text-foreground font-medium">{formatDate(new Date(due + "T00:00:00"), "MMM d, yyyy")}</span>
                            </span>
                          )}
                          {a.completed_at && (
                            <span className="text-muted-foreground">
                              {t("actionItems.completedLabel")}{" "}
                              <span className="text-foreground font-medium">{formatDate(new Date(a.completed_at), "MMM d, yyyy, h:mm a")}</span>
                            </span>
                          )}
                        </div>
                        {a.status === "completed" && a.resolver && (
                          <div className="bg-green-50 border border-green-200 rounded-md px-3 py-2 text-sm text-green-800">
                            {t("actionItems.resolvedByOn", {
                              name: a.resolver.full_name,
                              date: a.completed_at ? formatDate(new Date(a.completed_at), "MMM d, yyyy, h:mm a") : "—",
                            })}
                          </div>
                        )}
                        <div className="space-y-2 max-h-64 overflow-y-auto">
                          {actionItemMessages.length === 0 ? (
                            <p className="text-xs text-muted-foreground">{t("actionItems.noMessages")}</p>
                          ) : (
                            actionItemMessages.map((m: any) => (
                              <div key={m.id} className="flex gap-2 bg-white rounded-md p-2.5 border border-[#e5e7eb]">
                                <Avatar className="h-6 w-6 shrink-0 mt-0.5">
                                  <AvatarImage src={getAvatarUrl(m.sender?.full_name)} />
                                  <AvatarFallback className="text-[10px]">{m.sender?.full_name?.charAt(0) || "?"}</AvatarFallback>
                                </Avatar>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-semibold">{m.sender?.full_name || t("common.unknown")}</span>
                                    <Badge className="text-[9px] bg-blue-100 text-blue-800">
                                      {m.sender?.role ? t(`common:roles.${m.sender.role}`, m.sender.role) : t("common.member")}
                                    </Badge>
                                    <span className="text-[10px] text-muted-foreground">{formatDate(new Date(m.created_at), "MMM d, h:mm a")}</span>
                                  </div>
                                  <RichTextDisplay
                                    content={getLocalizedText(m.content, (m as any).translations, "content", language)}
                                    className="text-sm mt-0.5"
                                  />
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                        {a.status === "pending" && (
                          <div className="space-y-2">
                            <LocalizedTextarea
                              value={newActionItemMessage}
                              onChange={setNewActionItemMessage}
                              translatedValue={newActionItemMessageTranslated}
                              onTranslatedChange={setNewActionItemMessageTranslated}
                              placeholder={t("actionItems.replyPlaceholder")}
                              rows={2}
                            />
                            <div className="flex justify-end">
                              <Button
                                size="sm"
                                className="rounded-button shrink-0"
                                disabled={
                                  !newActionItemMessage.trim() ||
                                  (language !== "en" && !newActionItemMessageTranslated.trim())
                                }
                                onClick={() => sendActionItemMessage(a.id)}
                              >
                                <Send className="h-4 w-4 me-1.5" /> {t("actionItems.sendReply")}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
