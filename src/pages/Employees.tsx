// Active Users (Employees Page) Component - Fully audited & verified JSX structure
import { useState, useEffect, useMemo } from "react"
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { PageHeader } from "@/components/ui/page-header";
import { SearchInput } from "@/components/ui/search-input";
import { EmptyState } from "@/components/ui/empty-state";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataRow, RowPrimary, RowSecondary, RowDataGrid, RowDataItem, RowBadgeItem, RowActions, TableHeader } from "@/components/ui/data-row";
import { Plus, Search, Upload, Eye, Save, Clock, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { CSVImportDialog } from "@/components/employee/CSVImportDialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { formatTime12h } from "@/hooks/useWorkSettings";
import { toast } from "sonner";

import { EMP_TYPES } from "@/lib/constants";
import { useDepartments, mergeDepartmentOptions } from "@/hooks/useDepartments";
const STATUSES = ["active", "inactive"];

import { getAvatarUrl } from "@/lib/utils";

export default function EmployeesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const features = useTenantFeatures();
  const { language } = useLanguage();
  const { t } = useTranslation(["employees", "common"]);
  const initialTab = features.clients && searchParams.get("tab") === "client-members" ? "client-members" : "list";
  const localizeRole = (r?: string | null) =>
    t(`employees:list.roles.${r || "employee"}` as any, { defaultValue: r || "Employee" });
  const localizeEmpType = (type?: string | null) =>
    t(`employees:list.empTypes.${type || ""}` as any, { defaultValue: type || "" });
  const localizeStatus = (s?: string | null) =>
    t(`employees:list.statuses.${s || ""}` as any, { defaultValue: s || "" });
  const { profile, isSSA } = useAuth();
  const isAdmin = profile?.role === "admin";
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [csvOpen, setCsvOpen] = useState(false);
  const queryClient = useQueryClient();
  const [deletingUser, setDeletingUser] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<Set<string>>(new Set());
  const [bulkDeleteEmployeeOpen, setBulkDeleteEmployeeOpen] = useState(false);

  // Client Members tab state
  const [clientSearch, setClientSearch] = useState("");
  const [clientStatusFilter, setClientStatusFilter] = useState("all");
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

  const { departmentNames } = useDepartments();
  const filterDepartments = useMemo(
    () => mergeDepartmentOptions(departmentNames, staffUsers.map((e) => e.department)),
    [departmentNames, staffUsers]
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

  const filtered = useMemo(() => {
    return staffUsers.filter((e) => {
      const q = search.toLowerCase();
      const locName = getLocalizedText(e.full_name, (e as any).translations, "full_name", language);
      const locDesig = getLocalizedText(e.designation, (e as any).translations, "designation", language);
      const matchSearch =
        !q ||
        e.full_name.toLowerCase().includes(q) ||
        locName.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q) ||
        locDesig.toLowerCase().includes(q);
      const matchDept = deptFilter === "all" || e.department === deptFilter;
      const matchStatus = statusFilter === "all" || e.status === statusFilter;
      const matchType = typeFilter === "all" || e.employment_type === typeFilter;
      const matchRole = roleFilter === "all" || e.role === roleFilter;
      return matchSearch && matchDept && matchStatus && matchType && matchRole;
    });
  }, [staffUsers, search, deptFilter, statusFilter, typeFilter, roleFilter]);

  const filteredClientMembers = useMemo(() => {
    return clientMembers.filter((cm) => {
      const q = clientSearch.toLowerCase();
      const locName = getLocalizedText(cm.full_name, (cm as any).translations, "full_name", language);
      const matchSearch =
        !q ||
        cm.full_name?.toLowerCase().includes(q) ||
        locName.toLowerCase().includes(q) ||
        cm.email?.toLowerCase().includes(q) ||
        (clientProjectsMap[cm.id] || []).some((pName) => pName.toLowerCase().includes(q));
      const matchStatus = clientStatusFilter === "all" || cm.status === clientStatusFilter;
      return matchSearch && matchStatus;
    });
  }, [clientMembers, clientSearch, clientStatusFilter, clientProjectsMap]);

  const getAvatarColors = (nameOrId: string) => {
    const palette = [
      { bg: "#DFF6E4", color: "#1B8A46" }, // Soft Mint / Emerald
      { bg: "#E6E9FF", color: "#4C57D9" }, // Soft Indigo / Royal Blue
      { bg: "#FDECE3", color: "#EB5A1E" }, // Soft Peach / Brand Orange
      { bg: "#FDF3E3", color: "#A9720B" }, // Soft Amber / Gold
      { bg: "#F6E6FF", color: "#9333EA" }, // Soft Violet
      { bg: "#EAF3FF", color: "#1C6FC9" }, // Soft Sky Blue
    ];
    let hash = 0;
    const str = nameOrId || "";
    for (let i = 0; i < str.length; i++) {
      hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % palette.length;
    return palette[index];
  };


  return (
    <div data-fixed-header className="flex flex-col flex-1 h-full min-h-0 gap-4 font-sans overflow-hidden">
      <PageHeader
        title={t("employees:list.title")}
        subtitle={t("employees:list.subtitle", {
          users: formatNumber(staffUsers.length),
          clients: formatNumber(clientMembers.length),
        })}
        actions={
          isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setCsvOpen(true)}
                className="flex items-center gap-2 bg-white border border-black/[0.08] rounded-[10px] px-4 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] transition-colors"
              >
                <Upload className="h-3.5 w-3.5 text-[#4B4B52]" />
                {t("employees:list.importCsv")}
              </button>
              <button
                type="button"
                onClick={() => navigate("/employees/new")}
                className="flex items-center gap-2 bg-[#EB5A1E] hover:bg-[#C64715] text-white rounded-[10px] px-4 py-2 text-[13px] font-semibold transition-colors shadow-sm"
              >
                <Plus className="h-3.5 w-3.5 text-white" />
                {t("employees:list.addNewUser")}
              </button>
            </>
          )
        }
      />

      <Tabs defaultValue={initialTab} className="flex flex-col flex-1 min-h-0 overflow-hidden">
        <TabsList className="bg-white border border-black/[0.08] rounded-[11px] p-[5px] h-auto flex items-center justify-start gap-1 w-fit max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden shrink-0">
          <TabsTrigger
            value="list"
            className="rounded-[8px] px-4 py-2 text-[13px] font-semibold text-[#8B8B92] data-[state=active]:bg-[#17171A] data-[state=active]:text-white transition-all shadow-none shrink-0 whitespace-nowrap"
          >
            {t("employees:list.tabs.allUsers")}
          </TabsTrigger>
          {features.clients && (
            <TabsTrigger
              value="client-members"
              className="rounded-[8px] px-4 py-2 text-[13px] font-semibold text-[#8B8B92] data-[state=active]:bg-[#17171A] data-[state=active]:text-white transition-all shadow-none shrink-0 whitespace-nowrap"
            >
              {t("employees:list.tabs.clientMembers")}
            </TabsTrigger>
          )}
          {isAdmin && (
            <TabsTrigger
              value="shift"
              className="rounded-[8px] px-4 py-2 text-[13px] font-medium text-[#8B8B92] data-[state=active]:bg-[#17171A] data-[state=active]:text-white transition-all shadow-none shrink-0 whitespace-nowrap"
            >
              {t("employees:list.tabs.globalShift")}
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="list" className="mt-4 flex-1 min-h-0 flex flex-col gap-4 overflow-hidden data-[state=inactive]:hidden">
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2.5 sm:items-center shrink-0">
            <SearchInput
              placeholder={t("employees:list.filters.searchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px]"
            />

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5 w-full sm:w-auto">
              <Select value={deptFilter} onValueChange={setDeptFilter}>
                <SelectTrigger className="w-full sm:w-[160px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
                  <SelectValue placeholder={t("employees:list.filters.department")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("employees:list.filters.allDepartments")}</SelectItem>
                  {filterDepartments.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full sm:w-[140px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
                  <SelectValue placeholder={t("employees:list.filters.status")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("employees:list.filters.allStatus")}</SelectItem>
                  {STATUSES.map((s) => <SelectItem key={s} value={s}>{localizeStatus(s)}</SelectItem>)}
                </SelectContent>
              </Select>

              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="w-full sm:w-[140px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
                  <SelectValue placeholder={t("employees:list.filters.type")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("employees:list.filters.allTypes")}</SelectItem>
                  {EMP_TYPES.map((type) => <SelectItem key={type} value={type}>{localizeEmpType(type)}</SelectItem>)}
                </SelectContent>
              </Select>

              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="w-full sm:w-[140px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
                  <SelectValue placeholder={t("employees:list.filters.role")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("employees:list.filters.allRoles")}</SelectItem>
                  <SelectItem value="hr_manager">{localizeRole("hr_manager")}</SelectItem>
                  <SelectItem value="project_manager">{localizeRole("project_manager")}</SelectItem>
                  <SelectItem value="employee">{localizeRole("employee")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex-1 min-h-0 bg-white border border-black/[0.08] rounded-[14px] overflow-hidden shadow-sm flex flex-col">
            {isLoading ? (
              <EmptyState variant="inline" isLoading message={t("common:loading")} />
            ) : filtered.length === 0 ? (
              <EmptyState variant="inline" message={t("employees:list.emptyEmployees")} />
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto">
                <TableHeader gridCols="40px 1.8fr 1.3fr 1.5fr 1fr 0.8fr 1fr 0.7fr" className="sticky top-0 z-10 bg-white px-5 py-3 border-b border-black/[0.06] text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em]">
                  <div className="flex items-center justify-center">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-gray-300 accent-[#EB5A1E]"
                      checked={selectedEmployeeIds.size === filtered.length && filtered.length > 0}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedEmployeeIds(new Set(filtered.map((emp) => emp.id)));
                        else setSelectedEmployeeIds(new Set());
                      }}
                    />
                  </div>
                  <span>{t("employees:list.columns.employee")}</span>
                  <span>{t("employees:list.columns.designation")}</span>
                  <span>{t("employees:list.columns.email")}</span>
                  <span>{t("employees:list.columns.phone")}</span>
                  <span>{t("employees:list.columns.status")}</span>
                  <span>{t("employees:list.columns.joinDate")}</span>
                  <span className="text-end">{t("employees:list.columns.actions")}</span>
                </TableHeader>
                {selectedEmployeeIds.size > 0 && (
                  <div className="sticky top-[45px] z-10 flex items-center justify-between px-5 py-2.5 bg-[#17171A] text-white">
                    <span className="text-xs font-semibold">
                      {t(selectedEmployeeIds.size > 1 ? "employees:list.selectedUsersPlural" : "employees:list.selectedUsers", {
                        count: formatNumber(selectedEmployeeIds.size) as any,
                      })}
                    </span>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setSelectedEmployeeIds(new Set())} className="px-3 py-1 text-xs font-medium text-white/80 hover:text-white border border-white/20 rounded-md bg-transparent">{t("employees:list.clearSelection")}</button>
                      <button onClick={() => setBulkDeleteEmployeeOpen(true)} className="px-3 py-1 text-xs bg-[#E5484D] text-white rounded-md hover:bg-red-700 flex items-center gap-1 font-semibold">
                        <Trash2 className="h-3.5 w-3.5" />
                        {t("employees:list.deleteSelected")}
                      </button>
                    </div>
                  </div>
                )}
                {filtered.map((emp) => {
                const initials = emp.full_name.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2);
                const isOversight = emp.is_oversight;
                const avatarStyle = getAvatarColors(emp.full_name || emp.id);
                return (
                  <DataRow
                    key={emp.id}
                    onClick={() => navigate(`/employees/${emp.id}`)}
                    className={`p-4 md:px-5 md:py-3 border-b border-black/[0.05] transition-colors ${isOversight ? "bg-[#fef3c7] hover:bg-[#fef3c7]" : "hover:bg-[#F6F5F3]/50"}`}
                    gridCols="40px 1.8fr 1.3fr 1.5fr 1fr 0.8fr 1fr 0.7fr"
                  >
                    <div className="flex items-center justify-between gap-2.5 md:contents">
                      <div className="flex items-center gap-2.5 min-w-0 md:contents">
                        <div className="flex items-center justify-center shrink-0">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-gray-300 accent-[#EB5A1E]"
                            checked={selectedEmployeeIds.has(emp.id)}
                            onChange={(e) => {
                              const next = new Set(selectedEmployeeIds);
                              if (e.target.checked) next.add(emp.id);
                              else next.delete(emp.id);
                              setSelectedEmployeeIds(next);
                            }}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar className="h-8 w-8 shrink-0 font-bold text-[11.5px]" style={{ backgroundColor: avatarStyle.bg, color: avatarStyle.color }}>
                            <AvatarImage src={getAvatarUrl(emp.avatar_url)} />
                            <AvatarFallback className="font-bold text-[11.5px] border-0" style={{ backgroundColor: avatarStyle.bg, color: avatarStyle.color }}>{initials}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <RowPrimary className="font-bold text-[13.5px] text-[#17171A] truncate">{getLocalizedText(emp.full_name, (emp as any).translations, "full_name", language)}</RowPrimary>
                            <RowSecondary className="text-[12px] text-[#8B8B92] truncate">{localizeRole(emp.role)}{emp.department ? ` · ${emp.department}` : ""}</RowSecondary>
                          </div>
                        </div>
                      </div>
                      <div className="md:hidden shrink-0">
                        <StatusBadge status={emp.status} />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 mt-3 pt-2.5 border-t border-black/[0.05] md:contents">
                      <RowDataItem label={t("employees:list.columns.designation")} className="text-[13px] font-medium text-[#17171A] truncate">{emp.designation || "—"}</RowDataItem>
                      <RowDataItem label={t("employees:list.columns.email")} className="col-span-2 md:col-span-1 text-[13px] text-[#4B4B52] truncate">{emp.email}</RowDataItem>
                      <RowDataItem label={t("employees:list.columns.phone")} className="text-[13px] text-[#4B4B52]">{emp.phone ? toArabicDigits(emp.phone) : "—"}</RowDataItem>
                      <RowBadgeItem label={t("employees:list.columns.status")} className="hidden md:block"><StatusBadge status={emp.status} /></RowBadgeItem>
                      <RowDataItem label={t("employees:list.columns.joinDate")} className="text-[13px] text-[#4B4B52]">{emp.join_date ? formatDate(new Date(emp.join_date), "MMM d, yyyy") : "—"}</RowDataItem>
                    </div>

                    <RowActions className="mt-3 pt-2.5 border-t border-black/[0.05] justify-end md:mt-0 md:pt-0 md:border-0 md:justify-self-end flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); navigate(`/employees/${emp.id}`); }}
                        className="w-7 h-7 rounded-[8px] bg-[#F6F5F3] hover:bg-[#EBEBEB] text-[#4B4B52] flex items-center justify-center transition-colors"
                        title={t("employees:list.viewProfile")}
                      >
                        <Eye className="h-3.5 w-3.5 text-[#4B4B52]" />
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setDeletingUser(emp); }}
                          className="w-7 h-7 rounded-[8px] bg-[#FDECEC] hover:bg-[#FCD8D8] text-[#E5484D] flex items-center justify-center transition-colors"
                          title={t("employees:list.deleteUser")}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#E5484D]" />
                        </button>
                      )}
                    </RowActions>
                  </DataRow>
                );
              })}
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="client-members" className="mt-4 flex-1 min-h-0 flex flex-col gap-4 overflow-hidden data-[state=inactive]:hidden">
          <div className="flex flex-wrap gap-2.5 items-center shrink-0">
            <SearchInput
              placeholder={t("employees:list.filters.clientSearchPlaceholder")}
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
            />

            <Select value={clientStatusFilter} onValueChange={setClientStatusFilter}>
              <SelectTrigger className="w-[140px] bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] hover:bg-[#F6F5F3] h-[38px] shadow-sm">
                <SelectValue placeholder={t("employees:list.filters.status")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("employees:list.filters.allStatus")}</SelectItem>
                {STATUSES.map((s) => <SelectItem key={s} value={s}>{localizeStatus(s)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="flex-1 min-h-0 bg-white border border-black/[0.08] rounded-[14px] overflow-hidden shadow-sm flex flex-col">
            {isLoading ? (
              <EmptyState variant="inline" isLoading message={t("common:loading")} />
            ) : filteredClientMembers.length === 0 ? (
              <EmptyState variant="inline" message={t("employees:list.emptyClientMembers")} />
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto">
                <TableHeader gridCols="40px 1.8fr 1.6fr 1.6fr 0.8fr 1fr 0.7fr" className="sticky top-0 z-10 bg-white px-5 py-3 border-b border-black/[0.06] text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em]">
                  <div className="flex items-center justify-center">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-gray-300 accent-[#EB5A1E]"
                      checked={selectedClientMemberIds.size === filteredClientMembers.length && filteredClientMembers.length > 0}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedClientMemberIds(new Set(filteredClientMembers.map((cm) => cm.id)));
                        else setSelectedClientMemberIds(new Set());
                      }}
                    />
                  </div>
                  <span>{t("employees:list.columns.clientMember")}</span>
                  <span>{t("employees:list.columns.email")}</span>
                  <span>{t("employees:list.columns.assignedProjects")}</span>
                  <span>{t("employees:list.columns.status")}</span>
                  <span>{t("employees:list.columns.joinDate")}</span>
                  <span className="text-end">{t("employees:list.columns.actions")}</span>
                </TableHeader>
                {selectedClientMemberIds.size > 0 && (
                  <div className="sticky top-[45px] z-10 flex items-center justify-between px-5 py-2.5 bg-[#17171A] text-white">
                    <span className="text-xs font-semibold">
                      {t(selectedClientMemberIds.size > 1 ? "employees:list.selectedClientsPlural" : "employees:list.selectedClients", {
                        count: formatNumber(selectedClientMemberIds.size) as any,
                      })}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setSelectedClientMemberIds(new Set())}
                        className="px-3 py-1 text-xs font-medium text-white/80 hover:text-white border border-white/20 rounded-md bg-transparent"
                      >
                        {t("employees:list.clearSelection")}
                      </button>
                      <button
                        onClick={() => setBulkDeleteClientMemberOpen(true)}
                        className="px-3 py-1 text-xs bg-[#E5484D] text-white rounded-md hover:bg-red-700 flex items-center gap-1 font-semibold"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t("employees:list.deleteSelected")}
                      </button>
                    </div>
                  </div>
                )}
                {filteredClientMembers.map((cm) => {
                  const initials = (cm.full_name || "")
                    .split(" ")
                    .map((n: string) => n[0])
                    .join("")
                    .toUpperCase()
                    .slice(0, 2);
                  const avatarStyle = getAvatarColors(cm.full_name || cm.id);
                  const assignedProjects = clientProjectsMap[cm.id] || [];
                  return (
                    <DataRow
                      key={cm.id}
                      onClick={() => navigate(`/employees/${cm.id}`)}
                      className="p-4 md:px-5 md:py-3 border-b border-black/[0.05] transition-colors hover:bg-[#F6F5F3]/50"
                      gridCols="40px 1.8fr 1.6fr 1.6fr 0.8fr 1fr 0.7fr"
                    >
                      <div className="flex items-center justify-between gap-2.5 md:contents">
                        <div className="flex items-center gap-2.5 min-w-0 md:contents">
                          <div className="flex items-center justify-center shrink-0">
                            <input
                              type="checkbox"
                              className="h-4 w-4 rounded border-gray-300 accent-[#EB5A1E]"
                              checked={selectedClientMemberIds.has(cm.id)}
                              onChange={(e) => {
                                const next = new Set(selectedClientMemberIds);
                                if (e.target.checked) next.add(cm.id);
                                else next.delete(cm.id);
                                setSelectedClientMemberIds(next);
                              }}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </div>
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar className="h-8 w-8 shrink-0 font-bold text-[11.5px]" style={{ backgroundColor: avatarStyle.bg, color: avatarStyle.color }}>
                              <AvatarImage src={getAvatarUrl(cm.avatar_url)} />
                              <AvatarFallback className="font-bold text-[11.5px] border-0" style={{ backgroundColor: avatarStyle.bg, color: avatarStyle.color }}>
                                {initials}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <RowPrimary className="font-bold text-[13.5px] text-[#17171A] truncate">{getLocalizedText(cm.full_name, (cm as any).translations, "full_name", language)}</RowPrimary>
                              <RowSecondary className="text-[12px] text-[#8B8B92] truncate">
                                {localizeRole(cm.role || "client member")}
                              </RowSecondary>
                            </div>
                          </div>
                        </div>
                        <div className="md:hidden shrink-0">
                          <StatusBadge status={cm.status} />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 mt-3 pt-2.5 border-t border-black/[0.05] md:contents">
                        <RowDataItem label={t("employees:list.columns.email")} className="col-span-2 md:col-span-1 text-[13px] text-[#4B4B52] truncate">
                          {cm.email}
                        </RowDataItem>
                        <RowDataItem
                          label={t("employees:list.columns.assignedProjects")}
                          className="text-[13px] text-[#4B4B52] truncate"
                        >
                          {assignedProjects.length === 0 ? (
                            <span className="text-[#8B8B92]">{t("employees:list.noProjects")}</span>
                          ) : (
                            <span title={assignedProjects.join(", ")} className="font-medium text-[#17171A]">
                              {assignedProjects.slice(0, 2).join(", ")}
                              {assignedProjects.length > 2 ? ` +${formatNumber(assignedProjects.length - 2)}` : ""}
                            </span>
                          )}
                        </RowDataItem>
                        <RowBadgeItem label={t("employees:list.columns.status")} className="hidden md:block">
                          <StatusBadge status={cm.status} />
                        </RowBadgeItem>
                        <RowDataItem label={t("employees:list.columns.joinDate")} className="text-[13px] text-[#4B4B52]">
                          {cm.join_date ? formatDate(new Date(cm.join_date), "MMM d, yyyy") : "—"}
                        </RowDataItem>
                      </div>

                      <RowActions className="mt-3 pt-2.5 border-t border-black/[0.05] justify-end md:mt-0 md:pt-0 md:border-0 md:justify-self-end flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); navigate(`/employees/${cm.id}`); }}
                          className="w-7 h-7 rounded-[8px] bg-[#F6F5F3] hover:bg-[#EBEBEB] text-[#4B4B52] flex items-center justify-center transition-colors"
                          title={t("employees:list.viewProfile")}
                        >
                          <Eye className="h-3.5 w-3.5 text-[#4B4B52]" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setDeletingUser(cm); }}
                            className="w-7 h-7 rounded-[8px] bg-[#FDECEC] hover:bg-[#FCD8D8] text-[#E5484D] flex items-center justify-center transition-colors"
                            title={t("employees:list.deleteClientMember")}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[#E5484D]" />
                          </button>
                        )}
                      </RowActions>
                    </DataRow>
                  );
                })}
              </div>
            )}
          </div>
        </TabsContent>

        {isAdmin && (
          <TabsContent value="shift" className="mt-6">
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
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={!!deletingUser} onOpenChange={(open) => { if (!open) setDeletingUser(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("employees:list.deleteDialog.title", { name: deletingUser?.full_name || "" })}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-destructive font-medium">{t("employees:list.deleteDialog.warning")}</p>
            <p className="text-sm">{t("employees:list.deleteDialog.confirmText", { name: deletingUser?.full_name || "", email: deletingUser?.email || "" })}</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingUser(null)}>{t("employees:list.deleteDialog.cancel")}</Button>
            <Button className="bg-destructive text-destructive-foreground" onClick={async () => {
              if (!deletingUser) return;
              if (deletingUser.id === profile?.id) { toast.error(t("employees:list.deleteDialog.cannotDeleteSelf")); return; }
              setDeleting(true);
                try {
                  const ok = await deleteUserRecord(deletingUser.id);
                  if (ok) {
                    toast.success(t("employees:list.deleteDialog.deletedToast"));
                    queryClient.invalidateQueries({ queryKey: ["employees"] });
                    queryClient.invalidateQueries({ queryKey: ["client-members-project-map"] });
                    setDeletingUser(null);
                  } else {
                    toast.error(t("employees:list.deleteDialog.failedToast"));
                  }
                } catch (err: any) {
                toast.error(translateError(err));
              } finally { setDeleting(false); }
            }} disabled={deleting}>{deleting ? t("employees:list.deleteDialog.deleting") : t("employees:list.deleteDialog.delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
