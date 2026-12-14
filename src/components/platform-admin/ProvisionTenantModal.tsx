import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { toast } from "sonner";
import { Loader2, Sparkles, Building2, User, Key, Palette, Check } from "lucide-react";
import { hexToHsl } from "@/lib/tenantTheme";

interface ProvisionTenantModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

const COLOR_PRESETS = [
  { name: "Ziel Orange", primary: "17 84% 52%", secondary: "40 8% 96%", hex: "#EB5A1E" },
  { name: "Ocean Blue", primary: "217 91% 60%", secondary: "214 32% 96%", hex: "#2563EB" },
  { name: "Emerald Green", primary: "160 84% 39%", secondary: "140 20% 96%", hex: "#059669" },
  { name: "Royal Purple", primary: "262 83% 58%", secondary: "260 20% 96%", hex: "#7C3AED" },
  { name: "Crimson Rose", primary: "346 84% 61%", secondary: "340 20% 96%", hex: "#E11D48" },
  { name: "Dark Slate", primary: "222 47% 20%", secondary: "210 20% 96%", hex: "#1E293B" },
];

const DEFAULT_PRESET = COLOR_PRESETS[0];
const HEX_COLOR_REGEX = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;

function normalizeHex(raw: string): string | null {
  const trimmed = raw.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  if (!HEX_COLOR_REGEX.test(withHash)) return null;
  const digits = withHash.slice(1);
  const full =
    digits.length === 3
      ? digits
          .split("")
          .map((c) => c + c)
          .join("")
      : digits;
  return `#${full.toUpperCase()}`;
}

function deriveSecondaryHsl(primaryHsl: string): string {
  const hue = primaryHsl.split(" ")[0];
  return hue && !Number.isNaN(Number(hue)) ? `${hue} 20% 96%` : DEFAULT_PRESET.secondary;
}

function getContrastTextColor(hex: string): string {
  const normalized = normalizeHex(hex);
  if (!normalized) return "#FFFFFF";
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#17171A" : "#FFFFFF";
}

export function ProvisionTenantModal({
  open,
  onOpenChange,
  onSuccess,
}: ProvisionTenantModalProps) {
  const [tenantName, setTenantName] = useState("");
  const [slug, setSlug] = useState("");
  const [isSlugManual, setIsSlugManual] = useState(false);
  const [adminFullName, setAdminFullName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [primaryColor, setPrimaryColor] = useState(DEFAULT_PRESET.primary);
  const [secondaryColor, setSecondaryColor] = useState(DEFAULT_PRESET.secondary);
  const [activeHex, setActiveHex] = useState(DEFAULT_PRESET.hex);
  const [hexInput, setHexInput] = useState(DEFAULT_PRESET.hex);
  const [loading, setLoading] = useState(false);

  const isHexInvalid = hexInput.trim().length > 0 && normalizeHex(hexInput) === null;
  const previewContrastColor = getContrastTextColor(activeHex);

  const handleNameChange = (val: string) => {
    setTenantName(val);
    if (!isSlugManual) {
      const generated = val
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      setSlug(generated);
    }
  };

  const handleGeneratePassword = () => {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
    let pwd = "";
    for (let i = 0; i < 14; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setAdminPassword(pwd);
  };

  const handleApplyPreset = (preset: typeof COLOR_PRESETS[0]) => {
    setPrimaryColor(preset.primary);
    setSecondaryColor(preset.secondary);
    setActiveHex(preset.hex);
    setHexInput(preset.hex);
  };

  const handleColorPickerChange = (hexValue: string) => {
    const normalized = normalizeHex(hexValue);
    if (!normalized) return;
    setActiveHex(normalized);
    setHexInput(normalized);
    const hsl = hexToHsl(normalized);
    if (hsl) {
      setPrimaryColor(hsl);
      setSecondaryColor(deriveSecondaryHsl(hsl));
    }
  };

  const handleHexInputChange = (rawValue: string) => {
    const cleaned = rawValue.replace(/[^#0-9A-Fa-f]/g, "");
    setHexInput(cleaned);
    const normalized = normalizeHex(cleaned);
    if (normalized) {
      setActiveHex(normalized);
      const hsl = hexToHsl(normalized);
      if (hsl) {
        setPrimaryColor(hsl);
        setSecondaryColor(deriveSecondaryHsl(hsl));
      }
    }
  };

  const handleHexInputBlur = () => {
    const normalized = normalizeHex(hexInput);
    if (normalized) {
      setHexInput(normalized);
      setActiveHex(normalized);
    } else {
      setHexInput(activeHex);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!tenantName.trim()) {
      toast.error("Please provide a tenant workspace name");
      return;
    }
    if (!slug.trim()) {
      toast.error("Please provide a unique workspace slug");
      return;
    }
    if (!adminFullName.trim() || !adminEmail.trim()) {
      toast.error("Please provide the administrator's name and email");
      return;
    }
    if (!adminPassword || adminPassword.length < 8) {
      toast.error("Password must be at least 8 characters long");
      return;
    }
    if (isHexInvalid) {
      toast.error("Please enter a valid hex color code (e.g. #EB5A1E)");
      return;
    }

    setLoading(true);

    try {
      const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-");
      const { data: existingTenant } = await (supabase as any)
        .from("tenants")
        .select("id")
        .eq("slug", cleanSlug)
        .maybeSingle();

      if (existingTenant) {
        throw new Error(`Tenant with slug "${cleanSlug}" already exists.`);
      }

      // 1. Create the admin's login account on the server, already email-confirmed
      const { data: created, error: createError } = await supabase.functions.invoke("create-tenant-admin", {
        body: {
          email: adminEmail.trim().toLowerCase(),
          password: adminPassword,
          full_name: adminFullName.trim(),
        },
      });

      if (createError || !created?.ok || !created.user_id) {
        throw new Error(created?.error || createError?.message || "Failed to create administrator account");
      }

      const adminUserId: string = created.user_id;

      // 2. Call the Atomic Provisioning RPC
      const { data: newTenantId, error: rpcError } = await (supabase as any).rpc(
        "provision_tenant_workspace",
        {
          p_tenant_name: tenantName.trim(),
          p_tenant_slug: slug.trim().toLowerCase(),
          p_admin_user_id: adminUserId,
          p_admin_email: adminEmail.trim().toLowerCase(),
          p_admin_full_name: adminFullName.trim(),
          p_primary_color: primaryColor,
          p_secondary_color: secondaryColor,
          p_logo_url: null,
        }
      );

      if (rpcError) {
        throw new Error(rpcError.message || "Failed to provision workspace database");
      }

      toast.success(
        `Workspace "${tenantName}" successfully provisioned! Tenant ID: ${newTenantId.slice(0, 8)}...`
      );

      // Reset form
      setTenantName("");
      setSlug("");
      setIsSlugManual(false);
      setAdminFullName("");
      setAdminEmail("");
      setAdminPassword("");
      setPrimaryColor(DEFAULT_PRESET.primary);
      setSecondaryColor(DEFAULT_PRESET.secondary);
      setActiveHex(DEFAULT_PRESET.hex);
      setHexInput(DEFAULT_PRESET.hex);
      onSuccess();
      onOpenChange(false);
    } catch (err: any) {
      console.error("Provisioning error:", err);
      toast.error(err.message || "Failed to provision tenant");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-primary/10 text-primary">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-xl">Provision New Workspace</DialogTitle>
              <DialogDescription>
                Bootstrap a fully isolated tenant instance with initial administrator & settings.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6 pt-2">
          {/* Workspace Details */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" /> Workspace Profile
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="tenant-name" className="text-xs font-medium">
                  Workspace / Organization Name *
                </Label>
                <Input
                  id="tenant-name"
                  placeholder="e.g. Apex Global Corp"
                  value={tenantName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  disabled={loading}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tenant-slug" className="text-xs font-medium">
                  Unique Slug Identifier *
                </Label>
                <Input
                  id="tenant-slug"
                  placeholder="e.g. apex-global"
                  value={slug}
                  onChange={(e) => {
                    setSlug(e.target.value);
                    setIsSlugManual(true);
                  }}
                  disabled={loading}
                  required
                />
              </div>
            </div>
          </div>

          {/* Admin Account */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
              <User className="w-3.5 h-3.5" /> Default Tenant Administrator
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="admin-name" className="text-xs font-medium">
                  Administrator Full Name *
                </Label>
                <Input
                  id="admin-name"
                  placeholder="e.g. Sarah Jenkins"
                  value={adminFullName}
                  onChange={(e) => setAdminFullName(e.target.value)}
                  disabled={loading}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-email" className="text-xs font-medium">
                  Administrator Email *
                </Label>
                <Input
                  id="admin-email"
                  type="email"
                  placeholder="e.g. sarah@apex.com"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  disabled={loading}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="admin-pwd" className="text-xs font-medium flex items-center gap-1">
                  <Key className="w-3 h-3 text-muted-foreground" /> Initial Password *
                </Label>
                <button
                  type="button"
                  onClick={handleGeneratePassword}
                  className="text-xs text-primary hover:underline flex items-center gap-1 font-medium"
                >
                  <Sparkles className="w-3 h-3" /> Generate Secure Password
                </button>
              </div>
              <PasswordInput
                id="admin-pwd"
                placeholder="At least 8 characters"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                disabled={loading}
                required
              />
            </div>
          </div>

          {/* White-Label Branding Color */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5" /> Theme & Branding Color
              </h4>
              <span className="text-[11px] font-mono text-muted-foreground">
                {activeHex}
              </span>
            </div>

            <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3.5">
              {/* Color Picker + Hex Code Input + Live Mini Preview */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <label
                    htmlFor="brand-color-picker"
                    title="Pick a custom brand color"
                    className="relative w-11 h-11 rounded-lg shrink-0 cursor-pointer border border-black/15 shadow-sm transition-transform hover:scale-105 focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-foreground/40 overflow-hidden"
                    style={{ backgroundColor: activeHex }}
                  >
                    <input
                      id="brand-color-picker"
                      type="color"
                      value={activeHex}
                      onChange={(e) => handleColorPickerChange(e.target.value)}
                      disabled={loading}
                      className="sr-only"
                      aria-label="Select brand color"
                    />
                    <span className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-inset ring-white/25" />
                  </label>

                  <div className="flex-1 min-w-0 space-y-1">
                    <Label
                      htmlFor="brand-hex-code"
                      className="text-[11px] font-medium text-muted-foreground"
                    >
                      Color Code (HEX)
                    </Label>
                    <Input
                      id="brand-hex-code"
                      value={hexInput}
                      onChange={(e) => handleHexInputChange(e.target.value)}
                      onBlur={handleHexInputBlur}
                      placeholder="#EB5A1E"
                      maxLength={7}
                      disabled={loading}
                      className={`h-8 font-mono text-xs uppercase bg-background ${
                        isHexInvalid ? "border-destructive focus-visible:ring-destructive" : ""
                      }`}
                    />
                    {isHexInvalid && (
                      <p className="text-[11px] text-destructive">
                        Enter a valid hex code (e.g. #EB5A1E)
                      </p>
                    )}
                  </div>
                </div>

                {/* Live Mini Preview */}
                <div className="sm:border-l sm:border-border/70 sm:pl-3.5 flex items-center justify-between sm:justify-start gap-2.5 shrink-0">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center font-bold text-xs shadow-sm shrink-0 border border-black/10"
                    style={{
                      backgroundColor: activeHex,
                      color: previewContrastColor,
                    }}
                  >
                    {(tenantName.trim() || "ZW").slice(0, 2).toUpperCase()}
                  </div>
                  <div className="space-y-0.5">
                    <span
                      className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold shadow-sm"
                      style={{
                        backgroundColor: activeHex,
                        color: previewContrastColor,
                      }}
                    >
                      Primary Button
                    </span>
                    <p className="text-[10px] text-muted-foreground leading-none">
                      Live brand preview
                    </p>
                  </div>
                </div>
              </div>

              {/* Quick-Pick Swatches */}
              <div className="pt-3 border-t border-border/60 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Quick presets
                </span>
                <div className="flex items-center gap-2">
                  {COLOR_PRESETS.map((preset) => {
                    const isSelected = activeHex.toUpperCase() === preset.hex.toUpperCase();
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        title={`${preset.name} (${preset.hex})`}
                        aria-label={`Select ${preset.name}`}
                        aria-pressed={isSelected}
                        disabled={loading}
                        onClick={() => handleApplyPreset(preset)}
                        className={`w-6 h-6 rounded-full flex items-center justify-center border border-black/15 transition-all cursor-pointer hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-foreground/60 ${
                          isSelected ? "ring-2 ring-offset-2 ring-foreground/75 scale-105" : ""
                        }`}
                        style={{ backgroundColor: preset.hex }}
                      >
                        {isSelected && (
                          <Check
                            className="w-3.5 h-3.5"
                            style={{ color: getContrastTextColor(preset.hex) }}
                            strokeWidth={3}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={loading} className="gap-2">
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? "Provisioning Workspace..." : "Create Tenant Workspace"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

