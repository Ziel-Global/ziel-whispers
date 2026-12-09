import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Building2, ShieldCheck, Palette, Copy, Calendar, Mail, User } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { TenantDetails } from "@/components/platform-admin/InspectTenantModal";

interface TenantIdentityAndBrandingCardProps {
  tenant: TenantDetails;
}

function toSwatchColor(color: string | null): string {
  if (!color) return "#e5e7eb";
  const trimmed = color.trim();
  if (trimmed.startsWith("#") || trimmed.startsWith("hsl") || trimmed.startsWith("rgb")) {
    return trimmed;
  }
  return `hsl(${trimmed})`;
}

export function TenantIdentityAndBrandingCard({
  tenant,
}: TenantIdentityAndBrandingCardProps) {
  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied to clipboard`);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Workspace Identity & Primary Admin */}
      <Card className="border-border/80 shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary" />
            Workspace Identity & Primary Admin
          </CardTitle>
          <CardDescription className="text-xs">
            Core organization identifiers and primary administrator contact.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl bg-muted/40 border p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Tenant UUID</span>
              <button
                type="button"
                onClick={() => handleCopy(tenant.id, "Tenant UUID")}
                className="font-mono text-foreground hover:text-primary flex items-center gap-1.5 transition-colors truncate"
                title="Copy UUID"
              >
                <span className="truncate">{tenant.id}</span>
                <Copy className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Workspace Slug</span>
              <span className="font-mono font-medium text-foreground">/{tenant.slug}</span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Provisioned On</span>
              <span className="font-medium text-foreground flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
                {tenant.created_at ? format(new Date(tenant.created_at), "PPP p") : "—"}
              </span>
            </div>
          </div>

          <div className="rounded-xl border p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <ShieldCheck className="w-3.5 h-3.5 text-primary" />
              Primary Tenant Admin
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-0.5">
                <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <User className="w-3 h-3" /> Full Name
                </span>
                <p className="font-semibold text-foreground">{tenant.admin_name || "Unassigned"}</p>
              </div>
              <div className="space-y-0.5">
                <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Mail className="w-3 h-3" /> Email Address
                </span>
                <p className="font-semibold text-foreground truncate">
                  {tenant.admin_email || "No admin email"}
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* White-Label Branding */}
      <Card className="border-border/80 shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <Palette className="w-4 h-4 text-primary" />
            White-Label Branding
          </CardTitle>
          <CardDescription className="text-xs">
            Organization display name, logo, and theme palette.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border p-3.5 flex items-center gap-3.5 bg-muted/20">
            {tenant.logo_url ? (
              <img
                src={tenant.logo_url}
                alt={tenant.app_name || tenant.name}
                className="w-12 h-12 rounded-xl object-contain border bg-white p-1.5 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center font-bold text-primary text-base shrink-0">
                {(tenant.app_name || tenant.name).slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground">Custom App Title</p>
              <p className="text-sm font-bold text-foreground truncate">
                {tenant.app_name || tenant.name}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {tenant.logo_url ? "Custom logo uploaded" : "Using default monogram"}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl border p-3 flex items-center gap-3">
              <span
                className="w-7 h-7 rounded-lg border shrink-0 shadow-xs"
                style={{ backgroundColor: toSwatchColor(tenant.primary_color) }}
              />
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">Primary Color</p>
                <p className="font-mono text-xs font-medium text-foreground truncate">
                  {tenant.primary_color || "Default"}
                </p>
              </div>
            </div>

            <div className="rounded-xl border p-3 flex items-center gap-3">
              <span
                className="w-7 h-7 rounded-lg border shrink-0 shadow-xs"
                style={{ backgroundColor: toSwatchColor(tenant.secondary_color) }}
              />
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">Secondary Color</p>
                <p className="font-mono text-xs font-medium text-foreground truncate">
                  {tenant.secondary_color || "Default"}
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
