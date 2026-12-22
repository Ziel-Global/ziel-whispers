import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Shield, Search, Download, Eye, RotateCw } from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { getAvatarUrl, getInitials } from "@/lib/utils";

interface TenantAuditLogsCardProps {
  tenantId: string;
  tenantName: string;
}

const ACTION_LABELS: Record<string, string> = {
  "session.login": "User Logged In",
  "session.logout": "User Logged Out",
  "tenant.feature_mode_changed": "Feature Mode Changed",
  "tenant.arabic_enabled_changed": "Arabic Language Setting Changed",
  "tenant.french_enabled_changed": "French Language Setting Changed",
  "tenant.status_changed": "Workspace Status Changed",
  "user.created": "User Created",
  "user.updated": "User Updated",
  "user.deactivated": "User Deactivated",
  "user.reactivated": "User Reactivated",
  "user.invited": "User Invited",
  "user.profile_updated": "Profile Updated",
  "user.password_changed": "Password Changed",
  "attendance.clocked_in": "Clocked In",
  "attendance.clocked_out": "Clocked Out",
  "attendance.clock_in": "Clocked In",
  "attendance.clock_out": "Clocked Out",
  "attendance.edited": "Attendance Edited",
  "settings.updated": "Settings Updated",
  "settings.global_shift_updated": "Shift Settings Updated",
  "leave.requested": "Leave Requested",
  "leave.approved": "Leave Approved",
  "leave.rejected": "Leave Rejected",
  "project.created": "Project Created",
  "log.submitted": "Log Submitted",
};

type CategoryKey = "all" | "auth" | "workspace" | "users" | "attendance";

const CATEGORIES: { key: CategoryKey; label: string }[] = [
  { key: "all", label: "All Events" },
  { key: "auth", label: "Auth (Login / Logout)" },
  { key: "workspace", label: "Workspace & Features" },
  { key: "users", label: "Users" },
  { key: "attendance", label: "Attendance" },
];

const PAGE_SIZE = 15;

function matchesCategory(action: string, category: CategoryKey): boolean {
  if (category === "all") return true;
  if (category === "auth") {
    return action.startsWith("session.") || action.includes("password") || action.startsWith("impersonation.");
  }
  if (category === "workspace") {
    return action.startsWith("tenant.") || action.startsWith("settings.");
  }
  if (category === "users") {
    return action.startsWith("user.");
  }
  if (category === "attendance") {
    return action.startsWith("attendance.");
  }
  return true;
}

function summarizeMetadata(metadata: any): string {
  if (!metadata) return "—";
  if (typeof metadata === "string") return metadata;
  if (typeof metadata === "object") {
    if (metadata.previous_mode && metadata.new_mode) {
      const fmt = (m: string) => (m === "attendance_only" ? "Attendance Only" : "All Features");
      return `${fmt(metadata.previous_mode)} → ${fmt(metadata.new_mode)}`;
    }
    if (metadata.previous_status && metadata.new_status) {
      return `${metadata.previous_status} → ${metadata.new_status}`;
    }
    const entries = Object.entries(metadata)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .slice(0, 3)
      .map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
    return entries.length ? entries.join(" • ") : "—";
  }
  return String(metadata);
}

function getActionBadgeClass(action: string): string {
  if (
    action.includes("login") ||
    action.includes("clocked_in") ||
    action.includes("clock_in") ||
    action.includes("reactivated") ||
    action.includes("created")
  ) {
    return "bg-emerald-500/10 text-emerald-700 border-emerald-500/20";
  }
  if (
    action.includes("logout") ||
    action.includes("deactivated") ||
    action.includes("delete") ||
    action.includes("rejected")
  ) {
    return "bg-rose-500/10 text-rose-700 border-rose-500/20";
  }
  if (action.startsWith("tenant.") || action.startsWith("settings.")) {
    return "bg-amber-500/10 text-amber-700 border-amber-500/20";
  }
  return "bg-blue-500/10 text-blue-700 border-blue-500/20";
}

export function TenantAuditLogsCard({ tenantId, tenantName }: TenantAuditLogsCardProps) {
  const [category, setCategory] = useState<CategoryKey>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selectedLog, setSelectedLog] = useState<any | null>(null);

  const {
    data: logs = [],
    isLoading,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: ["tenant-audit-logs", tenantId],
    queryFn: async () => {
      // 1. Fetch only this specific tenant's own admin user IDs (excluding any Platform SSAs)
      const [{ data: tenantAdmins, error: adminsErr }, { data: ssaRows }] = await Promise.all([
        supabase
          .from("users")
          .select("id")
          .eq("tenant_id", tenantId)
          .eq("role", "admin"),
        (supabase as any).from("platform_roles").select("user_id"),
      ]);

      if (adminsErr) throw adminsErr;

      const ssaIds = new Set((ssaRows || []).map((r: any) => r.user_id));
      const tenantAdminIds = (tenantAdmins || [])
        .map((u: any) => u.id)
        .filter((id: string) => !ssaIds.has(id));

      if (tenantAdminIds.length === 0) {
        return [];
      }

      // 2. Fetch audit logs strictly for this tenant AND performed by this tenant's admin(s) only
      const { data, error } = await supabase
        .from("audit_logs")
        .select("*, users:actor_id(full_name, email, avatar_url, role, tenant_id)")
        .eq("tenant_id", tenantId)
        .in("actor_id", tenantAdminIds)
        .order("created_at", { ascending: false })
        .limit(300);

      if (error) throw error;
      return (data || []).filter(
        (row: any) =>
          row.users?.role === "admin" &&
          row.users?.tenant_id === tenantId &&
          !ssaIds.has(row.actor_id)
      );
    },
    enabled: !!tenantId,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l: any) => {
      if (!matchesCategory(l.action || "", category)) return false;
      if (!q) return true;
      const actor = (l.users?.full_name || l.users?.email || "System").toLowerCase();
      const label = (ACTION_LABELS[l.action] || l.action || "").toLowerCase();
      const summary = summarizeMetadata(l.metadata).toLowerCase();
      return actor.includes(q) || label.includes(q) || (l.action || "").toLowerCase().includes(q) || summary.includes(q);
    });
  }, [logs, category, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const exportCSV = () => {
    if (!filtered.length) return;
    const rows = filtered.map((l: any) => ({
      Timestamp: format(new Date(l.created_at), "yyyy-MM-dd hh:mm:ss a"),
      Actor: l.users?.full_name || "System",
      Role: l.users?.role || "system",
      Event: ACTION_LABELS[l.action] || l.action,
      Details: summarizeMetadata(l.metadata),
    }));
    const keys = Object.keys(rows[0]);
    const csv = [
      keys.join(","),
      ...rows.map((r: any) =>
        keys.map((k) => `"${String(r[k] ?? "").replace(/"/g, '""')}"`).join(",")
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${tenantName.toLowerCase().replace(/\s+/g, "-")}-audit-logs.csv`;
    a.click();
  };

  return (
    <Card className="border-border/80 shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Shield className="w-4 h-4 text-primary" />
              Tenant Admin Audit Logs
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Login/logout sessions and administrative actions performed by the tenant admin of {tenantName}.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              disabled={isRefetching}
              className="h-8 text-xs gap-1.5"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isRefetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={exportCSV}
              disabled={!filtered.length}
              className="h-8 text-xs gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </Button>
          </div>
        </div>

        {/* Category Filters & Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {CATEGORIES.map((c) => (
              <Button
                key={c.key}
                type="button"
                size="sm"
                variant={category === c.key ? "default" : "outline"}
                onClick={() => {
                  setCategory(c.key);
                  setPage(0);
                }}
                className="h-7 text-[11px] px-2.5 rounded-lg"
              >
                {c.label}
              </Button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search user, event, or details…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="rounded-xl border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="text-[11px] font-bold uppercase">Actor</TableHead>
                <TableHead className="text-[11px] font-bold uppercase">Event</TableHead>
                <TableHead className="text-[11px] font-bold uppercase">Details</TableHead>
                <TableHead className="text-[11px] font-bold uppercase">Timestamp</TableHead>
                <TableHead className="text-[11px] font-bold uppercase text-right w-16">View</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-xs text-muted-foreground">
                    Loading audit logs…
                  </TableCell>
                </TableRow>
              ) : pageRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-xs text-muted-foreground">
                    No audit events found for this filter.
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((log: any) => {
                  const actorName = log.users?.full_name || "Platform / System";
                  const actorRole = log.users?.role || "system";
                  const actionLabel = ACTION_LABELS[log.action] || log.action;
                  return (
                    <TableRow key={log.id} className="hover:bg-muted/30">
                      <TableCell className="py-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar className="h-7 w-7 border shrink-0">
                            <AvatarImage src={getAvatarUrl(log.users?.avatar_url)} />
                            <AvatarFallback className="text-[10px] font-semibold">
                              {getInitials(actorName)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-foreground truncate">{actorName}</p>
                            <p className="text-[10px] text-muted-foreground capitalize truncate">
                              {actorRole.replace("_", " ")}
                            </p>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="py-2.5">
                        <Badge
                          variant="outline"
                          className={`text-[10.5px] font-semibold whitespace-nowrap ${getActionBadgeClass(
                            log.action || ""
                          )}`}
                        >
                          {actionLabel}
                        </Badge>
                      </TableCell>

                      <TableCell className="py-2.5 max-w-[260px]">
                        <p className="text-xs text-muted-foreground truncate">
                          {summarizeMetadata(log.metadata)}
                        </p>
                      </TableCell>

                      <TableCell className="py-2.5 whitespace-nowrap">
                        <p className="text-xs font-medium text-foreground">
                          {format(new Date(log.created_at), "MMM d, yyyy · h:mm a")}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          {formatDistanceToNow(new Date(log.created_at), { addSuffix: true })}
                        </p>
                      </TableCell>

                      <TableCell className="py-2.5 text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => setSelectedLog(log)}
                          title="Inspect event metadata"
                        >
                          <Eye className="w-3.5 h-3.5 text-muted-foreground" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        {filtered.length > PAGE_SIZE && (
          <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
            <span>
              Showing {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} of{" "}
              {filtered.length} events
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs px-2.5"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs px-2.5"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      {/* Event Metadata Dialog */}
      <Dialog open={!!selectedLog} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              {selectedLog ? ACTION_LABELS[selectedLog.action] || selectedLog.action : "Event Details"}
            </DialogTitle>
          </DialogHeader>
          {selectedLog && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 border p-3">
                <div>
                  <span className="text-muted-foreground block">Actor</span>
                  <span className="font-semibold text-foreground">
                    {selectedLog.users?.full_name || "Platform / System"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Timestamp</span>
                  <span className="font-semibold text-foreground">
                    {format(new Date(selectedLog.created_at), "PPP p")}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Action Key</span>
                  <span className="font-mono text-foreground">{selectedLog.action}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Target Entity</span>
                  <span className="font-mono text-foreground">{selectedLog.target_entity || "—"}</span>
                </div>
              </div>

              <div>
                <span className="text-muted-foreground font-semibold block mb-1">Raw Metadata</span>
                <pre className="p-3 rounded-lg bg-muted/50 border text-[11px] font-mono overflow-x-auto max-h-60">
                  {JSON.stringify(selectedLog.metadata || {}, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
