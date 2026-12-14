import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DataRow, RowPrimary, RowSecondary, RowDataItem, RowActions, TableHeader } from "@/components/ui/data-row";
import { Table, TableBody, TableCell, TableHead, TableHeader as ShadcnTableHeader, TableRow } from "@/components/ui/table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Plus, Trash2 } from "lucide-react";
import { getAvatarUrl } from "@/lib/utils";
import { formatDate, formatHours, formatNumber } from "@/lib/formatters";

interface ProjectResourcesTabProps {
  id: string;
  type: "resource" | "client";
  members: any[];
  isAdmin: boolean;
  isClient?: boolean;
  profile: any;
  queryClient: any;
  setAddMemberMode: (mode: "resource" | "client") => void;
  setAddMemberOpen: (open: boolean) => void;
  employeeProjects?: Record<string, string[]>;
  projectName?: string;
}

function sortedMembers(members: any[]) {
  return members
    .slice()
    .sort((a: any, b: any) => (a.users?.full_name || "").localeCompare(b.users?.full_name || ""));
}

function activeProjectCount(
  userId: string | undefined,
  employeeProjects: Record<string, string[]> | undefined,
  projectName?: string
) {
  if (!userId || !employeeProjects) return 0;
  const names = employeeProjects[userId] || [];
  // Prefer total active memberships; if map omitted current project, still count it once.
  if (projectName && !names.includes(projectName)) {
    return names.length + 1;
  }
  return names.length;
}

function MemberRemoveDialog({
  open,
  title,
  description,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation(["projectDetail", "common"]);
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>{t("common:cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {t("resources.remove")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ProjectResourcesTab({
  id,
  type,
  members,
  isAdmin,
  isClient = false,
  profile,
  queryClient,
  setAddMemberMode,
  setAddMemberOpen,
  employeeProjects,
  projectName,
}: ProjectResourcesTabProps) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const [confirmMemberDelId, setConfirmMemberDelId] = useState<string | null>(null);
  const [confirmMemberDelUserId, setConfirmMemberDelUserId] = useState<string | null>(null);

  const removeMember = async (memberId: string, userId: string) => {
    if (!id) return;
    await supabase.from("project_members").update({ removed_at: new Date().toISOString() }).eq("id", memberId);
    await supabase.from("audit_logs").insert({
      actor_id: profile?.id,
      action: "project.member_removed",
      target_entity: "project_members",
      target_id: id,
      metadata: { user_id: userId },
    });
    toast.success(t("resources.removedToast"));
    queryClient.invalidateQueries({ queryKey: ["project-members", id] });
    setConfirmMemberDelId(null);
    setConfirmMemberDelUserId(null);
  };

  const clearConfirm = () => {
    setConfirmMemberDelId(null);
    setConfirmMemberDelUserId(null);
  };

  const confirmRemove = () => {
    if (confirmMemberDelId && confirmMemberDelUserId) {
      removeMember(confirmMemberDelId, confirmMemberDelUserId);
    }
  };

  // ── Client Members (Admin + Employee; admin actions gated) ────────────
  if (type === "client" && !isClient) {
    return (
      <div>
        <div className="flex items-center justify-between mb-[18px] flex-wrap gap-2.5">
          <div className="text-[18px] font-bold text-[#17171A]">{t("resources.clientMembers")}</div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setAddMemberMode("client");
                setAddMemberOpen(true);
              }}
              className="inline-flex items-center gap-[7px] bg-[#EB5A1E] text-white font-semibold text-[13px] px-4 py-[9px] rounded-[10px] hover:bg-[#d64f18] transition-colors"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
              {t("resources.addClientMember")}
            </button>
          )}
        </div>

        <div className="bg-white border border-black/[0.08] rounded-[14px] overflow-hidden">
          {members.length === 0 ? (
            <p className="text-[13px] text-[#8B8B92] py-10 text-center">{t("resources.noClientMembers")}</p>
          ) : (
            sortedMembers(members).map((m) => {
              const user = m.users as any;
              const name = user?.full_name || t("common.unknown");
              const roleOrDesignation = user?.designation || (user?.role ? t(`common:roles.${user.role}`, user.role) : "");
              const email = user?.email || "";
              const subtitle = [roleOrDesignation, email].filter(Boolean).join(" · ") || "—";
              const initial = name.charAt(0).toUpperCase();

              return (
                <div
                  key={m.id}
                  className="flex items-center gap-3.5 px-[18px] py-3.5 border-b border-black/[0.06] last:border-0"
                >
                  <Avatar className="h-9 w-9 shrink-0">
                    <AvatarImage src={getAvatarUrl(user?.avatar_url)} />
                    <AvatarFallback className="text-[13px] font-bold bg-[#E6E9FF] text-[#4C57D9]">
                      {initial}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-bold text-[#17171A] truncate">{name}</div>
                    <div className="text-[12.5px] text-[#8B8B92] truncate mt-0.5">{subtitle}</div>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmMemberDelId(m.id);
                        setConfirmMemberDelUserId(user?.id);
                      }}
                      className="w-[30px] h-[30px] rounded-lg bg-[#FDECEC] flex items-center justify-center shrink-0"
                      title={t("resources.remove")}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[#E5484D]" strokeWidth={2} />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <MemberRemoveDialog
          open={!!confirmMemberDelId}
          title={t("resources.removeClientTitle")}
          description={t("resources.removeClientDesc")}
          onCancel={clearConfirm}
          onConfirm={confirmRemove}
        />
      </div>
    );
  }

  // ── Team (Admin + Employee; admin actions gated) ───────────────────────
  if (type === "resource" && !isClient) {
    const teamCols = isAdmin ? "2fr .8fr 1fr .8fr 1fr .5fr" : "2fr .8fr 1fr 1fr";
    return (
      <div>
        <div className="bg-white border border-black/[0.08] rounded-[14px] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-black/[0.06] flex-wrap gap-2.5">
            <div className="text-[15px] font-bold text-[#17171A]">
              {t("common.teamMemberCount", { count: members.length }).replace(String(members.length), formatNumber(members.length))}
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setAddMemberMode("resource");
                  setAddMemberOpen(true);
                }}
                className="inline-flex items-center gap-[7px] bg-[#EB5A1E] text-white font-semibold text-[13px] px-4 py-[9px] rounded-[10px] hover:bg-[#d64f18] transition-colors"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
                {t("resources.addTeamMember")}
              </button>
            )}
          </div>

          {members.length === 0 ? (
            <p className="text-[13px] text-[#8B8B92] py-10 text-center">{t("resources.noTeamMembers")}</p>
          ) : (
            <>
              <div
                className="grid gap-3 px-5 py-2.5 border-b border-black/[0.06] bg-[#FAFAFB] text-[10px] font-bold uppercase tracking-[0.05em] text-[#B0B0B6]"
                style={{ gridTemplateColumns: teamCols }}
              >
                <span>{t("resources.colTeamMember")}</span>
                <span>{t("resources.colActiveProjects")}</span>
                <span>{t("resources.colHoursSpent")}</span>
                <span>{t("resources.colAssigned")}</span>
                {isAdmin && <span className="text-end">{t("resources.colActions")}</span>}
              </div>
              {sortedMembers(members).map((m) => {
                const user = m.users as any;
                const name = user?.full_name || t("common.unknown");
                const designation = user?.designation || "—";
                const userId = user?.id || m.user_id;
                const activeCount = activeProjectCount(userId, employeeProjects, projectName);
                const hours = m._hoursSpent != null ? Number(m._hoursSpent) : 0;
                const roundedHrs = Math.round(hours * 10) / 10;
                const hoursLabel = formatHours(roundedHrs, roundedHrs % 1 === 0 ? 0 : 1);

                return (
                  <div
                    key={m.id}
                    className="grid gap-3 px-5 py-3.5 border-b border-black/[0.06] last:border-0 items-center"
                    style={{ gridTemplateColumns: teamCols }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar className="h-8 w-8 shrink-0">
                        <AvatarImage src={getAvatarUrl(user?.avatar_url)} />
                        <AvatarFallback className="text-[11px] font-bold bg-[#F1F1F3] text-[#4E4E55]">
                          {name.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-bold text-[#17171A] truncate">{name}</div>
                        <div className="text-[12px] text-[#8B8B92] truncate">{designation}</div>
                      </div>
                    </div>
                    <div>
                      <span className="inline-flex items-center bg-[#FDECE3] text-[#EB5A1E] text-[11px] font-bold px-[9px] py-[3px] rounded-full whitespace-nowrap">
                        {t("common.activeCount", { count: formatNumber(activeCount) })}
                      </span>
                    </div>
                    <div className="text-[13px] font-semibold text-[#4B4B52]">{hoursLabel}</div>
                    <div className="text-[13px] text-[#4B4B52]">
                      {m.assigned_at ? formatDate(new Date(m.assigned_at), "MMM d, yyyy") : "—"}
                    </div>
                    {isAdmin && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmMemberDelId(m.id);
                            setConfirmMemberDelUserId(userId);
                          }}
                          className="w-[30px] h-[30px] rounded-lg bg-[#FDECEC] flex items-center justify-center"
                          title={t("resources.remove")}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#E5484D]" strokeWidth={2} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>

        <MemberRemoveDialog
          open={!!confirmMemberDelId}
          title={t("resources.removeTeamTitle")}
          description={t("resources.removeTeamDesc")}
          onCancel={clearConfirm}
          onConfirm={confirmRemove}
        />
      </div>
    );
  }

  // ── Non-admin client type (fallback) ───────────────────────────────────
  if (type === "client") {
    return (
      <>
        <Card>
          <div className="p-4 flex justify-between items-center border-b">
            <span className="font-medium">
              {t("common.clientMemberCount", { count: members.length }).replace(String(members.length), formatNumber(members.length))}
            </span>
          </div>
          <Table>
            <ShadcnTableHeader>
              <TableRow>
                <TableHead>{t("resources.colName")}</TableHead>
              </TableRow>
            </ShadcnTableHeader>
            <TableBody>
              {sortedMembers(members).map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Avatar className="h-7 w-7">
                        <AvatarImage src={getAvatarUrl((m.users as any)?.avatar_url)} />
                        <AvatarFallback className="text-xs">{((m.users as any)?.full_name || "?")[0]}</AvatarFallback>
                      </Avatar>
                      {(m.users as any)?.full_name}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {members.length === 0 && (
                <TableRow>
                  <TableCell className="text-center text-muted-foreground py-8">
                    {t("resources.noClientMembers")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      </>
    );
  }

  // ── Resource: client view or non-admin employee ────────────────────────
  return (
    <>
      {isClient ? (
        <div>
          <h3 className="client-section-title">{t("resources.resources")}</h3>
          <div className="client-table-card">
            <div className="flex items-center justify-between gap-3 px-3.5 py-[11px] border-b border-[#E9E9EC] bg-[#FCFCFD]">
              <div>
                <div className="text-[10.5px] font-semibold text-[#17171A]">
                  {t("common.projectResourceCount", { count: members.length }).replace(String(members.length), formatNumber(members.length))}
                </div>
                <div className="text-[8.5px] text-[#8F8F96] mt-0.5">
                  {t("resources.clientResourcesSub")}
                </div>
              </div>
              <span className="inline-flex items-center min-h-[22px] px-2 rounded-md text-[8px] font-semibold bg-[#F2F2F4] text-[#5D5D64]">
                {t("resources.clientView")}
              </span>
            </div>
            <div className="overflow-hidden">
              <table className="w-full table-fixed border-collapse">
                <thead>
                  <tr>
                    <th className="text-start text-[#9595A0] text-[9px] font-medium tracking-[0.02em] uppercase px-3.5 py-2.5 border-b border-[#E2E2E5] bg-white w-[50%]">
                      {t("resources.colResource")}
                    </th>
                    <th className="text-start text-[#9595A0] text-[9px] font-medium tracking-[0.02em] uppercase px-3.5 py-2.5 border-b border-[#E2E2E5] bg-white w-[25%]">
                      {t("resources.colHoursSpent")}
                    </th>
                    <th className="text-start text-[#9595A0] text-[9px] font-medium tracking-[0.02em] uppercase px-3.5 py-2.5 border-b border-[#E2E2E5] bg-white w-[25%]">
                      {t("resources.colAssignedSince")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {members.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-5 py-[38px] text-center text-[9.5px] text-[#96969D]">
                        {t("resources.noResources")}
                      </td>
                    </tr>
                  ) : (
                    sortedMembers(members).map((m) => {
                      const name = (m.users as any)?.full_name || t("common.unknown");
                      const role = (m.users as any)?.designation || "—";
                      const hrs = m._hoursSpent != null ? Number(m._hoursSpent) : 0;
                      return (
                        <tr key={m.id} className="border-b border-[#F3F3F5] last:border-0 hover:bg-[#FAFAFB]">
                          <td className="px-3.5 py-3">
                            <div className="flex items-center gap-[7px] min-w-0">
                              <span className="w-6 h-6 rounded-[7px] bg-[#F1F1F3] text-[#4E4E55] text-[7.5px] font-bold flex items-center justify-center shrink-0">
                                {name.charAt(0).toUpperCase()}
                              </span>
                              <div className="min-w-0 overflow-hidden">
                                <div className="text-[10.7px] font-semibold text-[#17171A] leading-[1.45] truncate" title={name}>
                                  {name}
                                </div>
                                <div className="text-[8.4px] text-[#97979E] mt-0.5 truncate" title={role}>
                                  {role}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3.5 py-3 text-[10.5px] text-[#4C4C53]">
                            {formatHours(hrs, hrs % 1 === 0 ? 0 : 1)}
                          </td>
                          <td className="px-3.5 py-3 text-[10.5px] text-[#4C4C53]">
                            {m.assigned_at ? formatDate(new Date(m.assigned_at), "MMM d, yyyy") : "—"}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <Card>
          <div className="p-4 flex justify-between items-center border-b">
            <span className="font-medium">
              {t("common.resourceCount", { count: members.length }).replace(String(members.length), formatNumber(members.length))}
            </span>
          </div>
          {members.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground text-sm">{t("resources.noResources")}</div>
          ) : (
            <div>
              <TableHeader gridCols="1fr 112px 112px">
                <span>{t("resources.colResource")}</span>
                <span>{t("resources.colHoursSpent")}</span>
                <span>{t("resources.colAssigned")}</span>
              </TableHeader>
              {sortedMembers(members).map((m) => {
                const hrs = m._hoursSpent != null ? Number(m._hoursSpent) : 0;
                return (
                  <DataRow key={m.id} gridCols="1fr 112px 112px">
                    <div className="flex items-center gap-2">
                      <Avatar className="h-7 w-7 shrink-0">
                        <AvatarImage src={getAvatarUrl((m.users as any)?.avatar_url)} />
                        <AvatarFallback className="text-xs">{((m.users as any)?.full_name || "?")[0]}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <RowPrimary>{(m.users as any)?.full_name}</RowPrimary>
                        <RowSecondary>{(m.users as any)?.designation}</RowSecondary>
                      </div>
                    </div>
                    <RowDataItem label={t("resources.colHoursSpent")}>
                      {formatHours(hrs, hrs % 1 === 0 ? 0 : 1)}
                    </RowDataItem>
                    <RowDataItem label={t("resources.colAssigned")}>
                      {m.assigned_at ? formatDate(new Date(m.assigned_at), "MMM d, yyyy") : "—"}
                    </RowDataItem>
                  </DataRow>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
