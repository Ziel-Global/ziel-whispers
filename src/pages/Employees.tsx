// Active Users (Employees Page) Component - Fully audited & verified JSX structure
import { useState, useEffect, useMemo } from "react"
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Search, Save, Clock } from "lucide-react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { CSVImportDialog } from "@/components/employee/CSVImportDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { formatTime12h } from "@/hooks/useWorkSettings";
import { toast } from "sonner";


import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { UsersView } from "@/components/admin/PeopleViews";
import { tx } from "@/components/admin/kit";

export default function EmployeesPage() {
  const [searchParams] = useSearchParams();
  const features = useTenantFeatures();
  const { t } = useTranslation(["employees", "common"]);
  const initialTab = features.clients && searchParams.get("tab") === "client-members" ? "client-members" : "list";
  const [tab, setTab] = useState(initialTab);
  const { profile, isSSA } = useAuth();
  const [csvOpen, setCsvOpen] = useState(false);
  const queryClient = useQueryClient();
  const [statusUser, setStatusUser] = useState<any | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<Set<string>>(new Set());
  const [bulkDeleteEmployeeOpen, setBulkDeleteEmployeeOpen] = useState(false);

  // Client Members tab state
  const [selectedClientMemberIds, setSelectedClientMemberIds] = useState<Set<string>>(new Set());
  const [bulkDeleteClientMemberOpen, setBulkDeleteClientMemberOpen] = useState(false);

  // Shift Settings State
  const [shiftStart, setShiftStart] = useState("");
  const [shiftEnd, setShiftEnd] = useState("");
  const [gracePeriod, setGracePeriod] = useState("");
  const [reminderOffset, setReminderOffset] = useState("");
  const [leaveEntitlement, setLeaveEntitlement] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);

  const { data: settings } = useQuery({
    queryKey: ["system-settings"],
    queryFn: async () => {
      const { data } = await supabase.from("system_settings").select("key, value");
      const map: Record<string, string> = {};
      (data || []).forEach((s) => { map[s.key] = s.value; });
      return map;
    },
  });

  useEffect(() => {
    if (settings) {
      setShiftStart(settings["default_shift_start"] ?? "");
      setShiftEnd(settings["default_shift_end"] ?? "");
      setGracePeriod(settings["late_grace_minutes"] ?? "15");
      setReminderOffset(settings["reminder_offset_minutes"] ?? "30");
      setLeaveEntitlement(settings["annual_leave_entitlement"] ?? "12");
    }
  }, [settings]);

  const handleSaveGlobalSettings = async () => {
    setSavingSettings(true);
    try {
      const entries = [
        { key: "default_shift_start", value: shiftStart },
        { key: "default_shift_end", value: shiftEnd },
        { key: "late_grace_minutes", value: gracePeriod },
        { key: "reminder_offset_minutes", value: reminderOffset },
        { key: "annual_leave_entitlement", value: leaveEntitlement },
      ];
      const tenantId = profile?.tenant_id || "00000000-0000-0000-0000-000000000001";
      for (const entry of entries) {
        await supabase.from("system_settings").upsert(
          { ...entry, tenant_id: tenantId, updated_by: profile?.id },
          { onConflict: "tenant_id,key" }
        );
      }
      await supabase.from("audit_logs").insert({
        actor_id: profile?.id,
        action: "settings.global_shift_updated",
        target_entity: "system_settings",
      });
      queryClient.invalidateQueries({ queryKey: ["system-settings"] });
      queryClient.invalidateQueries({ queryKey: ["system-settings-global"] });
      toast.success(t("employees:list.shift.savedToast"));
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setSavingSettings(false); }
  };

  const turnOff = ["active", "pending"].includes(statusUser?.status);
  const updateStatus = async () => {
    setSavingStatus(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const { data, error } = await supabase.functions.invoke("manage-user", {
        body: { action: turnOff ? "deactivate" : "reactivate", user_id: statusUser.id },
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || "Failed to update the user status");
      toast.success(tx("User status updated"));
      setStatusUser(null);
      for (const key of [["employees"], ["employee", statusUser.id], ["admin-people"]]) queryClient.invalidateQueries({ queryKey: key });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setSavingStatus(false); }
  };

  const deleteUserRecord = async (userId: string): Promise<boolean> => {
    // 1. Try fast PostgreSQL RPC execution (executes in ~50ms)
    const { error: rpcErr } = await supabase.rpc("delete_user_complete" as any, { target_user_id: userId });
    if (!rpcErr) return true;

    // 2. Fallback to Edge Function invocation
    const { data: { session } } = await supabase.auth.getSession();
    const res = await supabase.functions.invoke("manage-user", {
      body: { action: "delete", user_id: userId },
      headers: { Authorization: `Bearer ${session?.access_token}` },
    }) as any;
    return !!res?.data?.ok;
  };

  const handleBulkDeleteEmployees = async () => {
    const ids = Array.from(selectedEmployeeIds);
    if (!ids.length) return;
    setDeleting(true);
    try {
      let deleted = 0;
      for (const id of ids) {
        if (id === profile?.id) continue;
        const ok = await deleteUserRecord(id);
        if (ok) deleted++;
      }
      if (deleted > 0) toast.success(t("employees:list.bulkDelete.deletedUsersToast", { count: formatNumber(deleted) as any }));
      setSelectedEmployeeIds(new Set());
      setBulkDeleteEmployeeOpen(false);
      queryClient.invalidateQueries({ queryKey: ["employees"] });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setDeleting(false); }
  };

  const handleBulkDeleteClientMembers = async () => {
    const ids = Array.from(selectedClientMemberIds);
    if (!ids.length) return;
    setDeleting(true);
    try {
      let deleted = 0;
      for (const id of ids) {
        if (id === profile?.id) continue;
        const ok = await deleteUserRecord(id);
        if (ok) deleted++;
      }
      if (deleted > 0) toast.success(t("employees:list.bulkDelete.deletedClientsToast", { count: formatNumber(deleted) as any }));
      setSelectedClientMemberIds(new Set());
      setBulkDeleteClientMemberOpen(false);
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["client-members-project-map"] });
    } catch (err: any) { toast.error(translateError(err)); }
    finally { setDeleting(false); }
  };

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("*")
        .order("full_name", { ascending: true });
      if (error) throw error;
      return data;
    },
  });

  const { data: platformAdminIds = new Set<string>() } = useQuery({
    queryKey: ["platform-admin-user-ids"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("platform_roles")
        .select("user_id");
      if (error || !data) return new Set<string>();
      return new Set<string>(data.map((r: { user_id: string }) => r.user_id));
    },
    enabled: isSSA,
  });

  const isPlatformUserDesignation = (des?: string | null) => {
    if (!des) return false;
    const lower = des.toLowerCase();
    return (
      lower.includes("ssa") ||
      lower.includes("platform master") ||
      lower.includes("platform admin") ||
      lower.includes("super admin")
    );
  };

  const isExcludedAdminOrPlatformUser = (e: any) => {
    const role = (e.role || "").toLowerCase().trim();
    if (
      role === "admin" ||
      role === "platform_admin" ||
      role === "super_admin" ||
      role === "master_ssa" ||
      role === "provisioning_ssa" ||
      role === "support_ssa"
    ) {
      return true;
    }
    if (platformAdminIds.has(e.id)) return true;
    if (isPlatformUserDesignation(e.designation)) return true;
    return false;
  };

  const staffUsers = useMemo(
    () =>
      employees.filter(
        (e) =>
          e.role !== "client member" &&
          e.role !== "client" &&
          !isExcludedAdminOrPlatformUser(e)
      ),
    [employees, platformAdminIds]
  );

  const clientMembers = useMemo(
    () =>
      employees.filter(
        (e) =>
          (e.role === "client member" || e.role === "client") &&
          !isExcludedAdminOrPlatformUser(e)
      ),
    [employees, platformAdminIds]
  );

  const { data: clientProjectsMap = {} } = useQuery({
    queryKey: ["client-members-project-map"],
    queryFn: async () => {
      const { data } = await supabase
        .from("project_members")
        .select("user_id, projects(id, name)")
        .is("removed_at", null);
      const map: Record<string, string[]> = {};
      (data || []).forEach((row: any) => {
        const pName = row.projects?.name;
        if (row.user_id && pName) {
          if (!map[row.user_id]) map[row.user_id] = [];
          map[row.user_id].push(pName);
        }
      });
      return map;
    },
  });


  return (
    <div className="flex flex-col font-sans">
      <UsersView
        staff={staffUsers}
        clients={clientMembers}
        loading={isLoading}
        tab={tab}
        setTab={setTab}
        onImport={() => setCsvOpen(true)}
        onStatus={setStatusUser}
        me={profile?.id}
        sel={{ ids: selectedEmployeeIds, set: setSelectedEmployeeIds, del: () => setBulkDeleteEmployeeOpen(true) }}
        csel={{ ids: selectedClientMemberIds, set: setSelectedClientMemberIds, del: () => setBulkDeleteClientMemberOpen(true) }}
        clientProjects={clientProjectsMap}
      />

      {tab === "shift" && (
        <div className="bg-white border border-black/[0.08] rounded-[14px] p-[22px] space-y-6 shadow-sm font-sans">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="font-bold text-[16px] text-[#17171A]">{t("employees:list.shift.title")}</h3>
              <p className="text-[13px] text-[#8B8B92] mt-0.5">{t("employees:list.shift.subtitle")}</p>
            </div>
            <button
              type="button"
              onClick={handleSaveGlobalSettings}
              disabled={savingSettings}
              className="flex items-center gap-2 bg-[#EB5A1E] hover:bg-[#C64715] text-white font-semibold rounded-[10px] px-4 py-2 text-[13px] transition-colors shadow-sm disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5 text-white" />
              {savingSettings ? t("employees:list.shift.saving") : t("employees:list.shift.saveSettings")}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-black font-medium border-b pb-2">
                <Clock className="h-4 w-4" />
                <h4>{t("employees:list.shift.shiftTimes")}</h4>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>{t("employees:list.shift.defaultShiftStart")}</Label>
                  <Input type="time" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} />
                  <p className="text-[11px] text-muted-foreground">{t("employees:list.shift.currently", { time: toArabicDigits(formatTime12h(shiftStart)) })}</p>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("employees:list.shift.defaultShiftEnd")}</Label>
                  <Input type="time" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} />
                  <p className="text-[11px] text-muted-foreground">{t("employees:list.shift.currently", { time: toArabicDigits(formatTime12h(shiftEnd)) })}</p>
                </div>

              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-2 text-black font-medium border-b pb-2">
                <Save className="h-4 w-4" />
                <h4>{t("employees:list.shift.policyThresholds")}</h4>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>{t("employees:list.shift.lateGracePeriod")}</Label>
                  <Input type="number" value={gracePeriod} onChange={(e) => setGracePeriod(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("employees:list.shift.defaultReminder")}</Label>
                  <Input type="number" value={reminderOffset} onChange={(e) => setReminderOffset(e.target.value)} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!statusUser}
        onOpenChange={(open) => { if (!open) setStatusUser(null); }}
        variant={turnOff ? "destructive" : "default"}
        title={tx(turnOff ? "Deactivate user?" : "Activate user?")}
        description={turnOff ? t("employees:detail.deactivateDesc") : tx("They will be able to sign in again.")}
        confirmLabel={tx("Update status")}
        loading={savingStatus}
        onConfirm={updateStatus}
      />

      <Dialog open={bulkDeleteEmployeeOpen} onOpenChange={setBulkDeleteEmployeeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t(selectedEmployeeIds.size > 1 ? "employees:list.bulkDelete.usersTitlePlural" : "employees:list.bulkDelete.usersTitle", {
                count: formatNumber(selectedEmployeeIds.size) as any,
              })}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-destructive font-medium">{t("employees:list.bulkDelete.usersWarning")}</p>
            <p className="text-sm">
              {t(selectedEmployeeIds.size > 1 ? "employees:list.bulkDelete.usersConfirmPlural" : "employees:list.bulkDelete.usersConfirm", {
                count: formatNumber(selectedEmployeeIds.size) as any,
              })}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkDeleteEmployeeOpen(false)}>{t("employees:list.deleteDialog.cancel")}</Button>
            <Button className="bg-destructive text-destructive-foreground" onClick={handleBulkDeleteEmployees} disabled={deleting}>{deleting ? t("employees:list.deleteDialog.deleting") : t("employees:list.bulkDelete.deleteAll")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkDeleteClientMemberOpen} onOpenChange={setBulkDeleteClientMemberOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t(selectedClientMemberIds.size > 1 ? "employees:list.bulkDelete.clientsTitlePlural" : "employees:list.bulkDelete.clientsTitle", {
                count: formatNumber(selectedClientMemberIds.size) as any,
              })}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-destructive font-medium">{t("employees:list.bulkDelete.clientsWarning")}</p>
            <p className="text-sm">
              {t(selectedClientMemberIds.size > 1 ? "employees:list.bulkDelete.clientsConfirmPlural" : "employees:list.bulkDelete.clientsConfirm", {
                count: formatNumber(selectedClientMemberIds.size) as any,
              })}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkDeleteClientMemberOpen(false)}>{t("employees:list.deleteDialog.cancel")}</Button>
            <Button className="bg-destructive text-destructive-foreground" onClick={handleBulkDeleteClientMembers} disabled={deleting}>{deleting ? t("employees:list.deleteDialog.deleting") : t("employees:list.bulkDelete.deleteAll")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CSVImportDialog open={csvOpen} onOpenChange={setCsvOpen} />
    </div>
  );
}
