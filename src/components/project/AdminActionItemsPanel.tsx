import type { ReactNode } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, ChevronDown, ChevronRight, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { translateError } from "@/lib/errorTranslator";
import { formatDate } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LocalizedInput, LocalizedTextarea } from "@/components/ui/localized-field";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { getAvatarUrl, truncateWords } from "@/lib/utils";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  getLocalizedText,
  validateLocalizedField,
  buildTranslationsPayload,
} from "@/lib/localizedContent";
import { createProjectRelatedNotifications } from "@/lib/notification-helpers";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import {
  avatarStyleFor,
  initialsFromName,
} from "@/components/project/AdminWorkFilters";

type Props = {
  id: string;
  actionItems: any[];
  tasks: any[];
  profile: any;
  queryClient: any;
  expandedActionItemId: string | null;
  setExpandedActionItemId: (id: string | null) => void;
  actionItemMessages: any[];
  setAddTaskOpen: (b: boolean) => void;
  setTaskTitle: (s: string) => void;
  completeActionItem: (itemId: string) => Promise<void>;
  sendActionItemMessage: (actionItemId: string) => Promise<void>;
  newActionItemMessage: string;
  setNewActionItemMessage: (s: string) => void;
  newActionItemMessageTranslated?: string;
  setNewActionItemMessageTranslated?: (s: string) => void;
  renderMessageContent: (content: string) => ReactNode;
  isAdmin?: boolean;
};

function statusPill(a: any, t: any) {
  if (a.status === "completed") return { label: t("actionItems.statusConverted"), bg: "#DFF6E4", color: "#1B8A46" };
  if (!a.assigned_to) return { label: t("actionItems.statusUnassigned"), bg: "#FDF3E3", color: "#A9720B" };
  if (a.status === "waived") return { label: t("actionItems.statusWaived"), bg: "#F6F5F3", color: "#8B8B92" };
  return { label: t("actionItems.statusOpen"), bg: "#E6E9FF", color: "#4C57D9" };
}

function sourceLabel(a: any, tasks: any[], t: any, language: string) {
  if (a.blockers?.description) {
    return getLocalizedText(a.blockers.description, (a.blockers as any).translations, "description", language);
  }
  const linked = (tasks || []).find((tk: any) => tk.id === a.blockers?.task_id);
  if (linked?.title) {
    return t("actionItems.sourceTask", {
      title: getLocalizedText(linked.title, (linked as any).translations, "title", language),
    });
  }
  if (a.requested_by_user?.full_name) return t("actionItems.sourceRequest", { name: a.requested_by_user.full_name });
  return t("actionItems.sourceClientRequest");
}

export function AdminActionItemsPanel({
  id,
  actionItems,
  tasks,
  profile,
  queryClient,
  expandedActionItemId,
  setExpandedActionItemId,
  actionItemMessages,
  setAddTaskOpen,
  setTaskTitle,
  completeActionItem,
  sendActionItemMessage,
  newActionItemMessage,
  setNewActionItemMessage,
  newActionItemMessageTranslated = "",
  setNewActionItemMessageTranslated,
  renderMessageContent,
  isAdmin = true,
}: Props) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const { language } = useLanguage();
  const [showCreate, setShowCreate] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createTitleTranslated, setCreateTitleTranslated] = useState("");
  const [creating, setCreating] = useState(false);

  const items = actionItems || [];

  const createItem = async () => {
    if (!profile || !id) return;
    const validation = validateLocalizedField(createTitle, createTitleTranslated, language, { required: true });
    if (!validation.valid) {
      toast.error(validation.error);
      return;
    }
    const itemTitle = createTitle.trim();
    const translations = buildTranslationsPayload(null, language, { title: createTitleTranslated });
    setCreating(true);
    const { error } = await supabase.from("client_action_items").insert({
      project_id: id,
      title: itemTitle,
      translations,
      status: "pending",
      priority: "medium",
      requested_by: profile.id,
      visible_to_client: true,
    } as any);
    setCreating(false);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    toast.success(t("actionItems.createdToast"));
    setCreateTitle("");
    setCreateTitleTranslated("");
    setShowCreate(false);
    queryClient.invalidateQueries({ queryKey: ["project-action-items", id] });

    await createProjectRelatedNotifications({
      createdByUserId: profile.id,
      projectId: id,
      type: "action_item_created",
      title: "Action Item Created",
      message: `${profile.full_name || "A user"} created action item "${itemTitle}"`,
      recipientUserIds: [],
    });
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <div className="text-[18px] font-bold text-[#17171A]">{t("actionItems.title")}</div>
          <div className="text-[12.5px] text-[#8B8B92] mt-[3px]">
            {t("actionItems.subtitle")}
          </div>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-[7px] bg-[#EB5A1E] text-white font-semibold text-[13px] px-4 py-[9px] rounded-[10px] hover:bg-[#d64f18] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
            {t("actionItems.addActionItem")}
          </button>
        )}
      </div>

      {isAdmin && showCreate && (
        <div className="bg-white border border-black/[0.08] rounded-[14px] p-4 mb-4 flex gap-2 items-end flex-wrap">
          <div className="flex-1 min-w-[200px]">
            <LocalizedInput
              value={createTitle}
              onChange={setCreateTitle}
              translatedValue={createTitleTranslated}
              onTranslatedChange={setCreateTitleTranslated}
              placeholder={t("actionItems.titlePlaceholder")}
              className="rounded-[10px] border-black/10"
              inline
            />
          </div>
          <Button
            onClick={createItem}
            disabled={
              !createTitle.trim() ||
              (language !== "en" && !createTitleTranslated.trim()) ||
              creating
            }
            className="bg-[#EB5A1E] hover:bg-[#d64f18] text-white rounded-[10px]"
          >
            {t("common:save")}
          </Button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center bg-white border border-black/[0.08] rounded-[14px]">
          <CheckCircle2 className="h-10 w-10 text-[#D0D0D4] mb-2" />
          <p className="text-[13px] text-[#8B8B92]">{t("actionItems.empty")}</p>
        </div>
      ) : (
        <div className="bg-white border border-black/[0.08] rounded-[14px] overflow-hidden">
          <div
            className="grid gap-3 px-[22px] py-[13px] text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em] border-b border-black/[0.06]"
            style={{ gridTemplateColumns: "2fr .8fr .8fr 1.2fr .9fr .9fr" }}
          >
            <div>{t("actionItems.colDescription")}</div>
            <div>{t("actionItems.colOwner")}</div>
            <div>{t("actionItems.colDueDate")}</div>
            <div>{t("actionItems.colSource")}</div>
            <div>{t("actionItems.colStatus")}</div>
            <div className="text-end">{t("actionItems.colAction")}</div>
          </div>
          {items.map((a: any) => {
            const isExpanded = expandedActionItemId === a.id;
            const owner = a.assigned_to_user?.full_name as string | undefined;
            const av = owner ? avatarStyleFor(owner) : null;
            const st = statusPill(a, t);
            const source = sourceLabel(a, tasks, t, language);
            const linkedTask = (tasks || []).find((tk: any) => tk.id === a.blockers?.task_id);
            const due = a.due_date || linkedTask?.due_date;
            const localizedTitle = getLocalizedText(a.title, (a as any).translations, "title", language);
            const localizedDesc = a.description
              ? getLocalizedText(a.description, (a as any).translations, "description", language)
              : "";

            return (
              <div key={a.id}>
                <div
                  className="grid gap-3 items-center px-[22px] py-3.5 border-b border-black/[0.05]"
                  style={{ gridTemplateColumns: "2fr .8fr .8fr 1.2fr .9fr .9fr" }}
                >
                  <button
                    type="button"
                    className="text-start min-w-0 flex items-center gap-2"
                    onClick={() => setExpandedActionItemId(isExpanded ? null : a.id)}
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4 text-[#8B8B92] shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#8B8B92] shrink-0 rtl-flip" />
                    )}
                    <div className="min-w-0">
                      <TruncatedTitle
                        as="div"
                        text={localizedTitle}
                        className="text-[13.5px] font-semibold text-[#17171A] truncate"
                      />
                      {localizedDesc && (
                        <div className="text-[12px] text-[#8B8B92] truncate">
                          {truncateWords(localizedDesc, 8)}
                        </div>
                      )}
                    </div>
                  </button>
                  <div className="flex items-center gap-2 min-w-0">
                    {owner && av ? (
                      <div
                        className="w-6 h-6 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0"
                        style={{ background: av.bg, color: av.color }}
                        title={owner}
                      >
                        {initialsFromName(owner)}
                      </div>
                    ) : (
                      <span className="text-[#B0B0B6] text-[12.5px]">—</span>
                    )}
                  </div>
                  <div className="text-[13px] text-[#4B4B52]">
                    {due ? formatDate(new Date(due + "T00:00:00"), "MMM d") : "—"}
                  </div>
                  <div className="text-[12.5px] text-[#8B8B92] truncate" title={source}>
                    {source}
                  </div>
                  <div>
                    <span
                      className="inline-block text-[11px] font-bold px-[9px] py-[3px] rounded-full"
                      style={{ background: st.bg, color: st.color }}
                    >
                      {st.label}
                    </span>
                  </div>
                  <div className="flex justify-end items-center gap-2">
                    {a.status === "pending" && (
                      <button
                        type="button"
                        onClick={() => completeActionItem(a.id)}
                        className="text-[12px] font-semibold text-[#1B8A46] whitespace-nowrap"
                        title={t("actionItems.markComplete")}
                      >
                        {t("actionItems.resolve")}
                      </button>
                    )}
                    {isAdmin && a.status !== "completed" && (
                      <button
                        type="button"
                        onClick={() => {
                          setTaskTitle(a.title || "");
                          setAddTaskOpen(true);
                        }}
                        className="text-xs font-bold text-[#EB5A1E] whitespace-nowrap"
                      >
                        {t("actionItems.convertToTask")}
                      </button>
                    )}
                  </div>
                </div>
                {isExpanded && (
                  <div className="bg-[#F9F9F8] border-b border-black/[0.05] px-[22px] py-4 space-y-3 ms-0">
                    {localizedDesc && (
                      <RichTextDisplay content={localizedDesc} className="text-sm text-[#4B4B52]" />
                    )}
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {actionItemMessages.length === 0 ? (
                        <p className="text-xs text-[#8B8B92]">{t("actionItems.noMessages")}</p>
                      ) : (
                        actionItemMessages.map((m: any) => (
                          <div
                            key={m.id}
                            className="flex gap-2 bg-white rounded-[10px] p-2.5 border border-black/[0.06]"
                          >
                            <Avatar className="h-6 w-6 shrink-0 mt-0.5">
                              <AvatarImage src={getAvatarUrl(m.sender?.full_name)} />
                              <AvatarFallback className="text-[10px]">
                                {m.sender?.full_name?.charAt(0) || "?"}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold">
                                  {m.sender?.full_name || t("common.unknown")}
                                </span>
                                <Badge className="text-[9px] bg-blue-100 text-blue-800">
                                  {m.sender?.role ? t(`common:roles.${m.sender.role}`, m.sender.role) : t("common.member")}
                                </Badge>
                                <span className="text-[10px] text-[#8B8B92]">
                                  {formatDate(new Date(m.created_at), "MMM d, h:mm a")}
                                </span>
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
                          onTranslatedChange={setNewActionItemMessageTranslated ?? (() => {})}
                          placeholder={t("actionItems.replyPlaceholder")}
                          rows={2}
                        />
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            className="bg-[#EB5A1E] hover:bg-[#d64f18] text-white rounded-[10px] shrink-0"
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
  );
}
