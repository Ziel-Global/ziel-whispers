import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Building2, ArrowLeft, Sliders, Shield } from "lucide-react";
import { toast } from "sonner";
import { TenantDetails } from "@/components/platform-admin/InspectTenantModal";
import { TenantFeatureMode } from "@/lib/tenantTheme";
import { TenantDetailHeader } from "@/components/platform-admin/tenant-detail/TenantDetailHeader";
import { TenantOverviewCards } from "@/components/platform-admin/tenant-detail/TenantOverviewCards";
import { TenantIdentityAndBrandingCard } from "@/components/platform-admin/tenant-detail/TenantIdentityAndBrandingCard";
import { TenantFeatureTogglesCard } from "@/components/platform-admin/tenant-detail/TenantFeatureTogglesCard";
import { TenantAuditLogsCard } from "@/components/platform-admin/tenant-detail/TenantAuditLogsCard";

export default function TenantDetailPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();
  const { isSSA } = useAuth();
  const queryClient = useQueryClient();

  const {
    data: tenants = [],
    isLoading,
    isRefetching,
    refetch,
  } = useQuery<TenantDetails[]>({
    queryKey: ["tenants-overview"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_tenants_overview");
      if (error) throw error;
      return data || [];
    },
    enabled: isSSA,
  });

  const tenant = tenants.find((t) => t.id === tenantId) || null;

  const statusMutation = useMutation({
    mutationFn: async (newStatus: "active" | "suspended") => {
      if (!tenantId) throw new Error("Missing tenant ID");
      const { error } = await (supabase as any).rpc("set_tenant_status", {
        p_tenant_id: tenantId,
        p_status: newStatus,
      });
      if (error) throw error;
    },
    onSuccess: (_, newStatus) => {
      toast.success(`Workspace status updated to "${newStatus}"`);
      queryClient.invalidateQueries({ queryKey: ["tenants-overview"] });
      queryClient.invalidateQueries({ queryKey: ["tenant-audit-logs", tenantId] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to update workspace status");
    },
  });

  const featureModeMutation = useMutation({
    mutationFn: async (newMode: TenantFeatureMode) => {
      if (!tenantId) throw new Error("Missing tenant ID");
      const { error } = await (supabase as any).rpc("set_tenant_feature_mode", {
        p_tenant_id: tenantId,
        p_feature_mode: newMode,
      });
      if (error) throw error;
    },
    onSuccess: (_, newMode) => {
      toast.success(
        newMode === "attendance_only"
          ? "Switched workspace to Attendance Only mode"
          : "Switched workspace to All Features mode"
      );
      queryClient.invalidateQueries({ queryKey: ["tenants-overview"] });
      queryClient.invalidateQueries({ queryKey: ["tenant-audit-logs", tenantId] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to update tenant feature mode");
    },
  });

  const arabicMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      if (!tenantId) throw new Error("Missing tenant ID");
      const { error } = await (supabase as any).rpc("set_tenant_arabic_enabled", {
        p_tenant_id: tenantId,
        p_enabled: enabled,
      });
      if (error) throw error;
    },
    onSuccess: (_, enabled) => {
      toast.success(
        enabled
          ? "Arabic language (RTL) enabled for this workspace"
          : "Arabic language (RTL) disabled for this workspace"
      );
      queryClient.invalidateQueries({ queryKey: ["tenants-overview"] });
      queryClient.invalidateQueries({ queryKey: ["tenant-audit-logs", tenantId] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to update Arabic language setting");
    },
  });

  const frenchMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      if (!tenantId) throw new Error("Missing tenant ID");
      const { error } = await (supabase as any).rpc("set_tenant_french_enabled", {
        p_tenant_id: tenantId,
        p_enabled: enabled,
      });
      if (error) throw error;
    },
    onSuccess: (_, enabled) => {
      toast.success(
        enabled
          ? "French language enabled for this workspace"
          : "French language disabled for this workspace"
      );
      queryClient.invalidateQueries({ queryKey: ["tenants-overview"] });
      queryClient.invalidateQueries({ queryKey: ["tenant-audit-logs", tenantId] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to update French language setting");
    },
  });

  if (isLoading) {
    return (
      <div className="p-8 max-w-7xl mx-auto text-center text-sm text-muted-foreground">
        Loading workspace details…
      </div>
    );
  }

  if (!tenant) {
    return (
      <div className="p-8 max-w-2xl mx-auto">
        <Card className="p-10 text-center space-y-3">
          <Building2 className="w-10 h-10 mx-auto text-muted-foreground/40" />
          <h2 className="text-lg font-bold text-foreground">Workspace not found</h2>
          <p className="text-xs text-muted-foreground">
            The requested tenant workspace does not exist or could not be loaded.
          </p>
          <Button variant="outline" size="sm" onClick={() => navigate("/super-admin/tenants")} className="gap-1.5">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Tenants
          </Button>
        </Card>
      </div>
    );
  }

  const currentFeatureMode: TenantFeatureMode =
    tenant.feature_mode === "attendance_only" ? "attendance_only" : "all";

  return (
    <div className="flex flex-col flex-1 w-full max-w-7xl mx-auto p-4 md:p-6 gap-5">
      <TenantDetailHeader
        tenant={tenant}
        isUpdatingStatus={statusMutation.isPending}
        isRefetching={isRefetching}
        onRefresh={() => {
          refetch();
          queryClient.invalidateQueries({ queryKey: ["tenant-audit-logs", tenant.id] });
        }}
        onToggleStatus={() =>
          statusMutation.mutate(tenant.status === "suspended" ? "active" : "suspended")
        }
      />

      <TenantOverviewCards tenant={tenant} />

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList className="bg-muted/60 border p-1 h-auto rounded-xl">
          <TabsTrigger value="overview" className="text-xs font-semibold gap-1.5 px-3.5 py-2 rounded-lg">
            <Sliders className="w-3.5 h-3.5" />
            Overview &amp; Features
          </TabsTrigger>
          <TabsTrigger value="audit" className="text-xs font-semibold gap-1.5 px-3.5 py-2 rounded-lg">
            <Shield className="w-3.5 h-3.5" />
            Audit Logs
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4 mt-0">
          <TenantFeatureTogglesCard
            featureMode={currentFeatureMode}
            isSaving={featureModeMutation.isPending}
            onChangeMode={(mode) => featureModeMutation.mutate(mode)}
            arabicEnabled={Boolean(tenant.arabic_enabled)}
            isSavingArabic={arabicMutation.isPending}
            onToggleArabic={(enabled) => arabicMutation.mutate(enabled)}
            frenchEnabled={Boolean(tenant.french_enabled)}
            isSavingFrench={frenchMutation.isPending}
            onToggleFrench={(enabled) => frenchMutation.mutate(enabled)}
          />
          <TenantIdentityAndBrandingCard tenant={tenant} />
        </TabsContent>

        <TabsContent value="audit" className="mt-0">
          <TenantAuditLogsCard tenantId={tenant.id} tenantName={tenant.name} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
