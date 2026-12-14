/**
 * Settings page — organisation-wide preferences.
 *
 * IMPLEMENTED (persisted via system_settings upsert on Save All):
 *   - app_name
 *   - onsite_ip, onsite_ip_enabled
 *   - session_timeout_hours, lockout_window_minutes, max_failed_login_attempts
 *
 * FRONTEND TEMPLATE ONLY (local state, not saved):
 *   - System Emails / Manager Digest notification toggles
 *
 * REMAINING FOR FUTURE WORK:
 *   - Persist notification prefs (e.g. system_emails_enabled, manager_digest_enabled)
 *   - Wire email/digest jobs to those keys
 */
import { useState, useEffect, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { translateError } from "@/lib/errorTranslator";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Save, Settings2, MapPin, Network, Shield, Bell, Check, Palette, Globe } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TenantBrandingSettingsTab } from "@/components/settings/TenantBrandingSettingsTab";
import { GlobalSettingsTab } from "@/components/settings/GlobalSettingsTab";

type SettingsMap = Record<string, string>;

/** Keys that are upserted on Save All. Notification stubs are intentionally excluded. */
const PERSISTED_KEYS = [
  "app_name",
  "onsite_latitude",
  "onsite_longitude",
  "onsite_radius_meters",
  "geofence_enabled",
  "onsite_ip",
  "onsite_ip_enabled",
  "session_timeout_hours",
  "lockout_window_minutes",
  "max_failed_login_attempts",
] as const;

function SettingsToggle({
  on,
  onClick,
  "aria-label": ariaLabel,
}: {
  on: boolean;
  onClick: () => void;
  "aria-label": string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn(
        "relative w-[38px] h-[22px] rounded-[20px] shrink-0 transition-colors",
        on ? "bg-[#17171A]" : "bg-[#E5E5E8]"
      )}
    >
      <span
        className={cn(
          "absolute top-[3px] w-4 h-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.16)] transition-[inset-inline-start] duration-150",
          on ? "start-[19px]" : "start-[3px]"
        )}
      />
    </button>
  );
}

function SectionHead({
  icon: Icon,
  title,
  sub,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  sub: string;
}) {
  return (
    <div className="flex items-center gap-2.5 mb-3.5">
      <div className="w-[30px] h-[30px] rounded-[9px] bg-[#FFF3ED] text-[#EB5A1E] flex items-center justify-center shrink-0">
        <Icon className="w-[15px] h-[15px]" />
      </div>
      <div>
        <div className="text-[12px] font-bold text-[#17171A]">{title}</div>
        <div className="text-[8.5px] text-[#96969D] mt-0.5 leading-snug">{sub}</div>
      </div>
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-[9px] font-semibold text-[#4B4B52] mb-[5px]">{children}</div>;
}

function FieldHelp({ children }: { children: React.ReactNode }) {
  return <p className="text-[8px] text-[#9A9AA0] mt-1 leading-snug">{children}</p>;
}

export default function SettingsPage() {
  const { t } = useTranslation(["settings", "common"]);
  const { profile, isSSA } = useAuth();
  const features = useTenantFeatures();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [saving, setSaving] = useState(false);

  const requestedTab = searchParams.get("tab");
  const activeTab =
    !isSSA && (requestedTab === "global" || requestedTab === "branding")
      ? requestedTab
      : "general";

  const handleTabChange = (nextTab: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === "general") {
      next.delete("tab");
    } else {
      next.set("tab", nextTab);
    }
    setSearchParams(next, { replace: true });
  };

  /**
   * IMPLEMENTED: UI template matching mock Notifications panel.
   * REMAINING: Persist to system_settings (e.g. system_emails_enabled,
   * manager_digest_enabled) and wire email/digest jobs to read these keys.
   * These toggles are local-only and are NOT included in Save All.
   */
  const [systemEmailsOn, setSystemEmailsOn] = useState(true);
  const [managerDigestOn, setManagerDigestOn] = useState(true);

  const { data: settings, isLoading } = useQuery({
    queryKey: ["system-settings"],
    queryFn: async () => {
      const { data } = await supabase.from("system_settings").select("key, value");
      const map: SettingsMap = {};
      (data || []).forEach((s) => {
        map[s.key] = s.value;
      });
      return map;
    },
  });

  const [form, setForm] = useState<SettingsMap>({});

  useEffect(() => {
    if (settings) setForm({ ...settings });
  }, [settings]);

  const val = (key: string, fallback = "") => form[key] ?? fallback;
  const set = (key: string, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const geofenceEnabled = val("geofence_enabled", "true") === "true";
  const onsiteIpEnabled = val("onsite_ip_enabled", "true") === "true";

  const securityBaselineMet =
    Number(val("session_timeout_hours", "0")) > 0 &&
    Number(val("lockout_window_minutes", "0")) > 0 &&
    Number(val("max_failed_login_attempts", "0")) > 0;

  const geofenceReady =
    !!val("onsite_latitude", "33.712417").trim() &&
    !!val("onsite_longitude", "73.039444").trim() &&
    Number(val("onsite_radius_meters", "300")) > 0;

  const onsiteIpReady = !!val("onsite_ip", "110.93.223.225").trim();

  const notificationsReady = systemEmailsOn || managerDigestOn;

  const handleSave = async () => {
    setSaving(true);
    try {
      const tenantId = profile?.tenant_id || "00000000-0000-0000-0000-000000000001";
      for (const key of PERSISTED_KEYS) {
        const value = form[key] ?? defaultsFor(key);
        await (supabase as any).from("system_settings").upsert(
          { tenant_id: tenantId, key, value, updated_by: profile?.id },
          { onConflict: "tenant_id,key" }
        );
      }
      await supabase.from("audit_logs").insert({
        actor_id: profile?.id,
        action: "settings.updated",
        target_entity: "system_settings",
        metadata: { keys: [...PERSISTED_KEYS] },
      });
      queryClient.invalidateQueries({ queryKey: ["system-settings"] });
      queryClient.invalidateQueries({ queryKey: ["system-settings-global"] });
      queryClient.invalidateQueries({ queryKey: ["auto-clockout-display-label"] });
      toast.success(t("settings:savedToast"));
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-3.5">
        <h1 className="text-[26px] font-bold tracking-[-0.55px] text-[#17171A]">{t("settings:title")}</h1>
        <Skeleton className="h-[400px] w-full rounded-[13px]" />
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.55px] leading-[1.15] text-[#17171A]">{t("settings:title")}</h1>
          <p className="text-[12px] text-[#8B8B92] mt-[5px] leading-relaxed">
            {isSSA
              ? t("settings:subtitleSSA")
              : t("settings:subtitleTenant")}
          </p>
        </div>
        {activeTab === "general" && (
          <Button
            onClick={handleSave}
            disabled={saving}
            className="h-9 rounded-[10px] bg-[#EB5A1E] hover:bg-[#C64715] text-white hover:text-white text-[12px] font-semibold shadow-sm [&_svg]:!text-white [&_svg]:!stroke-white"
          >
            <Save className="h-4 w-4 me-1.5 text-white" stroke="currentColor" />
            {saving ? t("common:saving") : t("settings:saveAll")}
          </Button>
        )}
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full space-y-4">
        {!isSSA && (
          <TabsList className="bg-white border p-1 rounded-xl">
            <TabsTrigger value="general" className="gap-2 text-xs font-semibold">
              <Settings2 className="w-3.5 h-3.5" /> {t("settings:tabs.general")}
            </TabsTrigger>
            <TabsTrigger value="global" className="gap-2 text-xs font-semibold">
              <Globe className="w-3.5 h-3.5" /> {t("settings:tabs.global")}
            </TabsTrigger>
            <TabsTrigger value="branding" className="gap-2 text-xs font-semibold">
              <Palette className="w-3.5 h-3.5" /> {t("settings:tabs.branding")}
            </TabsTrigger>
          </TabsList>
        )}

        <TabsContent value="general">
          <div className="grid grid-cols-1 min-[1100px]:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)] gap-3.5">
            {/* Left stack — wired to system_settings */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <section className="bg-white border border-black/[0.075] rounded-[13px] p-[17px]">
            <SectionHead
              icon={Settings2}
              title={t("settings:general.title")}
              sub={t("settings:general.subtitle")}
            />
            <div className="grid grid-cols-1 gap-3">
              <div>
                <FieldLabel>{t("settings:general.appName")}</FieldLabel>
                <Input
                  value={val("app_name", "Ziel Logs")}
                  onChange={(e) => set("app_name", e.target.value)}
                  className="h-9 text-[12px]"
                />
                <FieldHelp>{t("settings:general.appNameHelp")}</FieldHelp>
              </div>
            </div>
          </section>

          {!isSSA && (
            <section className="bg-white border border-black/[0.075] rounded-[13px] p-[17px]">
              <SectionHead
                icon={MapPin}
                title={t("settings:geofence.title")}
                sub={t("settings:geofence.subtitle")}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <FieldLabel>{t("settings:geofence.latitude")}</FieldLabel>
                  <Input
                    type="text"
                    placeholder={t("settings:geofence.latitudePlaceholder")}
                    value={val("onsite_latitude", "33.712417")}
                    onChange={(e) => set("onsite_latitude", e.target.value)}
                    className="h-9 text-[12px]"
                  />
                  <FieldHelp>{t("settings:geofence.latitudeHelp")}</FieldHelp>
                </div>
                <div>
                  <FieldLabel>{t("settings:geofence.longitude")}</FieldLabel>
                  <Input
                    type="text"
                    placeholder={t("settings:geofence.longitudePlaceholder")}
                    value={val("onsite_longitude", "73.039444")}
                    onChange={(e) => set("onsite_longitude", e.target.value)}
                    className="h-9 text-[12px]"
                  />
                  <FieldHelp>{t("settings:geofence.longitudeHelp")}</FieldHelp>
                </div>
                <div>
                  <FieldLabel>{t("settings:geofence.radius")}</FieldLabel>
                  <Input
                    type="number"
                    min={10}
                    max={5000}
                    placeholder={t("settings:geofence.radiusPlaceholder")}
                    value={val("onsite_radius_meters", "300")}
                    onChange={(e) => set("onsite_radius_meters", e.target.value)}
                    className="h-9 text-[12px]"
                  />
                  <FieldHelp>{t("settings:geofence.radiusHelp")}</FieldHelp>
                </div>
                <div>
                  <FieldLabel>{t("settings:geofence.validation")}</FieldLabel>
                  <div className="flex items-center justify-between gap-3.5 py-[7px]">
                    <div>
                      <div className="text-[10px] font-semibold text-[#17171A]">{t("settings:geofence.enforceTitle")}</div>
                      <div className="text-[8.3px] text-[#96969D] mt-0.5 leading-snug">
                        {geofenceEnabled ? t("settings:geofence.enforced") : t("settings:geofence.bypassed")}
                      </div>
                    </div>
                    <SettingsToggle
                      on={geofenceEnabled}
                      aria-label={t("settings:geofence.enforceAria")}
                      onClick={() => set("geofence_enabled", geofenceEnabled ? "false" : "true")}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {!isSSA && (
            <section className="bg-white border border-black/[0.075] rounded-[13px] p-[17px]">
              <SectionHead
                icon={Network}
                title={t("settings:network.title")}
                sub={t("settings:network.subtitle")}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <FieldLabel>{t("settings:network.allowedIps")}</FieldLabel>
                  <Input
                    type="text"
                    placeholder={t("settings:network.allowedIpsPlaceholder")}
                    value={val("onsite_ip", "110.93.223.225")}
                    onChange={(e) => set("onsite_ip", e.target.value)}
                    className="h-9 text-[12px]"
                  />
                  <FieldHelp>{t("settings:network.allowedIpsHelp")}</FieldHelp>
                </div>
                <div>
                  <FieldLabel>{t("settings:network.validation")}</FieldLabel>
                  <div className="flex items-center justify-between gap-3.5 py-[7px]">
                    <div>
                      <div className="text-[10px] font-semibold text-[#17171A]">{t("settings:network.enforceTitle")}</div>
                      <div className="text-[8.3px] text-[#96969D] mt-0.5 leading-snug">
                        {onsiteIpEnabled ? t("settings:network.enforced") : t("settings:network.bypassed")}
                      </div>
                    </div>
                    <SettingsToggle
                      on={onsiteIpEnabled}
                      aria-label={t("settings:network.enforceAria")}
                      onClick={() => set("onsite_ip_enabled", onsiteIpEnabled ? "false" : "true")}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          <section className="bg-white border border-black/[0.075] rounded-[13px] p-[17px]">
            <SectionHead
              icon={Shield}
              title={t("settings:security.title")}
              sub={t("settings:security.subtitle")}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel>{t("settings:security.sessionTimeout")}</FieldLabel>
                <Input
                  type="number"
                  min={1}
                  max={48}
                  value={val("session_timeout_hours")}
                  onChange={(e) => set("session_timeout_hours", e.target.value)}
                  className="h-9 text-[12px]"
                />
                <FieldHelp>{t("settings:security.sessionTimeoutHelp")}</FieldHelp>
              </div>
              <div>
                <FieldLabel>{t("settings:security.lockoutWindow")}</FieldLabel>
                <Input
                  type="number"
                  min={1}
                  max={240}
                  value={val("lockout_window_minutes")}
                  onChange={(e) => set("lockout_window_minutes", e.target.value)}
                  className="h-9 text-[12px]"
                />
                <FieldHelp>{t("settings:security.lockoutWindowHelp")}</FieldHelp>
              </div>
              <div>
                <FieldLabel>{t("settings:security.maxFailedLogins")}</FieldLabel>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={val("max_failed_login_attempts")}
                  onChange={(e) => set("max_failed_login_attempts", e.target.value)}
                  className="h-9 text-[12px]"
                />
                <FieldHelp>{t("settings:security.maxFailedLoginsHelp")}</FieldHelp>
              </div>
              <div>
                <FieldLabel>{t("settings:security.recommended")}</FieldLabel>
                <div className="h-[38px] flex items-center">
                  {securityBaselineMet ? (
                    <span className="inline-flex items-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold bg-[#E8F6EE] text-[#1F7A45]">
                      {t("settings:security.baselineMet")}
                    </span>
                  ) : (
                    <span className="inline-flex items-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold bg-[#F1F1F3] text-[#66666D]">
                      {t("settings:security.completeFields")}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right stack — Notifications (template) + Configuration Health */}
        <div className="flex flex-col gap-3.5 min-w-0">
          {/*
            IMPLEMENTED: Notifications UI matching mock (System Emails, Manager Digest).
            REMAINING: Persist toggles to system_settings and connect email/digest delivery.
          */}
          {features.notifications && (
          <section className="bg-white border border-black/[0.075] rounded-[13px] p-[17px]">
            <SectionHead
              icon={Bell}
              title={t("settings:notifications.title")}
              sub={t("settings:notifications.subtitle")}
            />
            <div>
              <div
                className={cn(
                  "flex items-center justify-between gap-3.5 py-[11px]",
                  !isSSA && "border-b border-black/[0.055]"
                )}
              >
                <div>
                  <div className="text-[10px] font-semibold text-[#17171A]">{t("settings:notifications.systemEmails")}</div>
                  <div className="text-[8.3px] text-[#96969D] mt-0.5 leading-snug">
                    {t("settings:notifications.systemEmailsHelp")}
                  </div>
                </div>
                <SettingsToggle
                  on={systemEmailsOn}
                  aria-label={t("settings:notifications.systemEmailsAria")}
                  onClick={() => setSystemEmailsOn((v) => !v)}
                />
              </div>
              {!isSSA && (
                <div className="flex items-center justify-between gap-3.5 py-[11px]">
                  <div>
                    <div className="text-[10px] font-semibold text-[#17171A]">{t("settings:notifications.managerDigest")}</div>
                    <div className="text-[8.3px] text-[#96969D] mt-0.5 leading-snug">
                      {t("settings:notifications.managerDigestHelp")}
                    </div>
                  </div>
                  <SettingsToggle
                    on={managerDigestOn}
                    aria-label={t("settings:notifications.managerDigestAria")}
                    onClick={() => setManagerDigestOn((v) => !v)}
                  />
                </div>
              )}
            </div>
          </section>
          )}

          <section className="bg-white border border-black/[0.075] rounded-[13px] p-[17px]">
            <SectionHead
              icon={Check}
              title={t("settings:health.title")}
              sub={t("settings:health.subtitle")}
            />
            <div>
              {!isSSA && (
                <>
                  <HealthRow
                    title={t("settings:health.geofenceTitle")}
                    copy={t("settings:health.geofenceCopy")}
                    ready={geofenceReady}
                    readyLabel={t("settings:health.ready")}
                    needsSetupLabel={t("settings:health.needsSetup")}
                  />
                  <HealthRow
                    title={t("settings:health.networkTitle")}
                    copy={t("settings:health.networkCopy")}
                    ready={onsiteIpReady}
                    readyLabel={t("settings:health.ready")}
                    needsSetupLabel={t("settings:health.needsSetup")}
                  />
                </>
              )}
              <HealthRow
                title={t("settings:health.securityTitle")}
                copy={t("settings:health.securityCopy")}
                ready={securityBaselineMet}
                readyLabel={t("settings:health.ready")}
                needsSetupLabel={t("settings:health.needsSetup")}
                last={!features.notifications}
              />
              {features.notifications && (
                <HealthRow
                  title={t("settings:health.notificationsTitle")}
                  copy={t("settings:health.notificationsCopy")}
                  ready={notificationsReady}
                  readyLabel={t("settings:health.ready")}
                  needsSetupLabel={t("settings:health.needsSetup")}
                  last
                />
              )}
            </div>
          </section>
        </div>
      </div>
    </TabsContent>

    {!isSSA && (
      <TabsContent value="global">
        <GlobalSettingsTab />
      </TabsContent>
    )}

    {!isSSA && (
      <TabsContent value="branding">
        <TenantBrandingSettingsTab />
      </TabsContent>
    )}
  </Tabs>
    </div>
  );
}

function defaultsFor(key: string): string {
  switch (key) {
    case "app_name":
      return "Ziel Logs";
    case "onsite_latitude":
      return "33.712417";
    case "onsite_longitude":
      return "73.039444";
    case "onsite_radius_meters":
      return "300";
    case "geofence_enabled":
      return "true";
    case "onsite_ip":
      return "110.93.223.225";
    case "onsite_ip_enabled":
      return "true";
    case "session_timeout_hours":
      return "8";
    case "lockout_window_minutes":
      return "15";
    case "max_failed_login_attempts":
      return "5";
    default:
      return "";
  }
}

function HealthRow({
  title,
  copy,
  ready,
  readyLabel,
  needsSetupLabel,
  last,
}: {
  title: string;
  copy: string;
  ready: boolean;
  readyLabel: string;
  needsSetupLabel: string;
  last?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3.5 py-[11px]",
        !last && "border-b border-black/[0.055]"
      )}
    >
      <div>
        <div className="text-[10px] font-semibold text-[#17171A]">{title}</div>
        <div className="text-[8.3px] text-[#96969D] mt-0.5 leading-snug">{copy}</div>
      </div>
      <span
        className={cn(
          "inline-flex items-center min-h-[22px] px-2 rounded-full text-[8.5px] font-bold whitespace-nowrap",
          ready ? "bg-[#E8F6EE] text-[#1F7A45]" : "bg-[#FDF3E3] text-[#A9720B]"
        )}
      >
        {ready ? readyLabel : needsSetupLabel}
      </span>
    </div>
  );
}
