import { useEffect, useMemo, useState, type ComponentType } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Building2,
  Check,
  Clock,
  ListChecks,
  MapPin,
  Shield,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { GlobalSettingsTab } from "@/components/settings/GlobalSettingsTab";
import { TenantBrandingSettingsTab } from "@/components/settings/TenantBrandingSettingsTab";
import { WorkingPoliciesTab } from "@/components/settings/WorkingPoliciesTab";
import { WorkLogCategoriesTab } from "@/components/settings/WorkLogCategoriesTab";
import { useAuth } from "@/contexts/AuthContext";
import { settingsApi } from "@/lib/api";
import { translateError } from "@/lib/errorTranslator";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import "@/styles/zielRedesign.css";

type SettingsMap = Record<string, string>;

type SettingsSectionId =
  | "organisation"
  | "policies"
  | "log-rules"
  | "attendance"
  | "notifications"
  | "security"
  | "branding";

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

export default function SettingsPage() {
  const { t } = useTranslation(["settings", "common"]);
  const { profile, isSSA } = useAuth();
  const features = useTenantFeatures();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [saving, setSaving] = useState(false);

  // Local-only notification preview toggles (matches existing template behavior)
  const [systemEmailsOn, setSystemEmailsOn] = useState(true);
  const [managerDigestOn, setManagerDigestOn] = useState(true);

  const navItems = useMemo<
    { id: SettingsSectionId; label: string; subtitle: string; icon: ComponentType<{ className?: string }> }[]
  >(() => {
    const list: {
      id: SettingsSectionId;
      label: string;
      subtitle: string;
      icon: ComponentType<{ className?: string }>;
    }[] = [
      {
        id: "organisation",
        label: "Organisation",
        subtitle: "Workspace identity and departments",
        icon: Building2,
      },
    ];

    if (!isSSA) {
      list.push({
        id: "policies",
        label: "Working Policies",
        subtitle: "Flexible session caps, time zones, reminders and grace rules",
        icon: Clock,
      });
      if (features.logs) {
        list.push({
          id: "log-rules",
          label: "Log Rules & Categories",
          subtitle: "Active work categories and retrospective logging safeguards",
          icon: ListChecks,
        });
      }
      list.push({
        id: "attendance",
        label: "Attendance",
        subtitle: "Geofencing and onsite network policy",
        icon: MapPin,
      });
    }

    if (features.notifications) {
      list.push({
        id: "notifications",
        label: "Notifications",
        subtitle: "Workspace notification channels",
        icon: Bell,
      });
    }

    list.push({
      id: "security",
      label: "Security",
      subtitle: "Session policy, lockout and audit readiness",
      icon: Shield,
    });

    if (!isSSA) {
      list.push({
        id: "branding",
        label: "Branding",
        subtitle: "White-label logo, favicon and colour theme",
        icon: Sparkles,
      });
    }

    return list;
  }, [isSSA, features.notifications]);

  // Support both ?section=... and legacy ?tab=global|branding links
  const requestedSection = searchParams.get("section") || searchParams.get("tab");
  const activeSection: SettingsSectionId = useMemo(() => {
    if (requestedSection === "policies" && !isSSA) return "policies";
    if (requestedSection === "log-rules" && !isSSA && features.logs) return "log-rules";
    if (requestedSection === "branding" && !isSSA) return "branding";
    if (requestedSection === "attendance" && !isSSA) return "attendance";
    if (requestedSection === "notifications" && features.notifications) return "notifications";
    if (requestedSection === "security") return "security";
    return "organisation";
  }, [requestedSection, isSSA, features.notifications, features.logs]);

  const setActiveSection = (nextId: SettingsSectionId) => {
    const next = new URLSearchParams(searchParams);
    next.delete("tab");
    if (nextId === "organisation") next.delete("section");
    else next.set("section", nextId);
    setSearchParams(next, { replace: true });
  };

  const { data: settings, isLoading } = useQuery({
    queryKey: ["system-settings"],
    queryFn: async () => {
      const res = await settingsApi.getSystemSettings();
      return res.settings as SettingsMap;
    },
  });

  const [form, setForm] = useState<SettingsMap>({});

  useEffect(() => {
    if (settings) setForm({ ...settings });
  }, [settings]);

  const val = (key: string, fallback = "") => form[key] ?? fallback;
  const set = (key: string, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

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

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: Record<string, string> = {};
      for (const key of PERSISTED_KEYS) {
        payload[key] = form[key] ?? defaultsFor(key);
      }
      await settingsApi.updateSystemSettings(payload);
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

  const activeNavMeta =
    navItems.find((item) => item.id === activeSection) ?? navItems[0];
  const showSystemSave =
    activeSection !== "branding" &&
    activeSection !== "policies" &&
    activeSection !== "log-rules";

  if (isLoading) {
    return (
      <div className="zr-page space-y-4">
        <div className="zr-page-head">
          <div>
            <h1>Settings</h1>
            <p>Manage organisation configuration and platform preferences.</p>
          </div>
        </div>
        <Skeleton className="h-[420px] w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="zr-page pb-8">
      {/* 1. Header — Exact HTML settingsPage() */}
      <div className="zr-page-head">
        <div>
          <h1>Settings</h1>
          <p>
            {isSSA
              ? t("settings:subtitleSSA")
              : "Manage organisation configuration and platform preferences."}
          </p>
        </div>

        {showSystemSave && (
          <div className="zr-head-actions">
            <button
              type="button"
              className="zr-btn primary"
              disabled={saving}
              onClick={handleSave}
            >
              <Check className="h-3.5 w-3.5" />
              {saving ? t("common:saving") : "Save all changes"}
            </button>
          </div>
        )}
      </div>

      {/* 2. 2-Column Settings Shell */}
      <div className="zr-settings-layout">
        {/* Left Navigation Card */}
        <nav className="zr-card zr-settings-nav" aria-label="Settings sections">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={activeSection === id ? "active" : ""}
              onClick={() => setActiveSection(id)}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {/* Right Configuration Card */}
        <section className="zr-card overflow-hidden">
          <div className="zr-card-head">
            <div>
              <h2>{activeNavMeta.label}</h2>
              <p>{activeNavMeta.subtitle}</p>
            </div>
            <span className="zr-pill">Configuration</span>
          </div>
          <div className="zr-divider" />

          {/* ORGANISATION */}
          {activeSection === "organisation" && (
            <>
              <div className="zr-settings-section">
                <h3>Organisation profile</h3>
                <p>General details used across the workspace.</p>
                <div className="zr-form-grid">
                  <div className="zr-field">
                    <label htmlFor="zr-app-name">{t("settings:general.appName")}</label>
                    <input
                      id="zr-app-name"
                      type="text"
                      className="zr-input w-full"
                      value={val("app_name", "Ziel Logs")}
                      onChange={(e) => set("app_name", e.target.value)}
                    />
                  </div>
                  <div className="zr-field">
                    <label>Time zone</label>
                    <input
                      type="text"
                      className="zr-input w-full bg-[#f8f7f5] text-[#6b6e74]"
                      value={val("timezone", "Asia/Karachi") + " (managed in Working Policies)"}
                      readOnly
                    />
                  </div>
                </div>
              </div>

              {!isSSA && (
                <div className="zr-settings-section">
                  <h3>Departments</h3>
                  <p>Configure the source of truth for department assignments across this tenant.</p>
                  <GlobalSettingsTab />
                </div>
              )}
            </>
          )}

          {/* WORKING POLICIES (v1.4 Module A1 — A04–A07) */}
          {activeSection === "policies" && !isSSA && <WorkingPoliciesTab />}

          {/* LOG RULES & CATEGORIES (v1.4 Module A1 — A08) */}
          {activeSection === "log-rules" && !isSSA && features.logs && <WorkLogCategoriesTab />}

          {/* ATTENDANCE (Geofence + Onsite IP) */}
          {activeSection === "attendance" && !isSSA && (
            <>
              <div className="zr-settings-section">
                <h3>Office geofencing</h3>
                <p>{t("settings:geofence.subtitle")}</p>
                <div className="zr-form-grid">
                  <div className="zr-field">
                    <label htmlFor="zr-geo-lat">{t("settings:geofence.latitude")}</label>
                    <input
                      id="zr-geo-lat"
                      type="text"
                      className="zr-input w-full"
                      value={val("onsite_latitude", "33.712417")}
                      onChange={(e) => set("onsite_latitude", e.target.value)}
                    />
                  </div>
                  <div className="zr-field">
                    <label htmlFor="zr-geo-lng">{t("settings:geofence.longitude")}</label>
                    <input
                      id="zr-geo-lng"
                      type="text"
                      className="zr-input w-full"
                      value={val("onsite_longitude", "73.039444")}
                      onChange={(e) => set("onsite_longitude", e.target.value)}
                    />
                  </div>
                  <div className="zr-field">
                    <label htmlFor="zr-geo-rad">{t("settings:geofence.radius")}</label>
                    <input
                      id="zr-geo-rad"
                      type="number"
                      min={10}
                      max={5000}
                      className="zr-input w-full"
                      value={val("onsite_radius_meters", "300")}
                      onChange={(e) => set("onsite_radius_meters", e.target.value)}
                    />
                  </div>
                </div>

                <div className="zr-switch-row mt-3">
                  <div>
                    <strong>{t("settings:geofence.enforceTitle")}</strong>
                    <small>
                      {geofenceEnabled
                        ? t("settings:geofence.enforced")
                        : t("settings:geofence.bypassed")}
                    </small>
                  </div>
                  <Switch
                    checked={geofenceEnabled}
                    onCheckedChange={(checked) =>
                      set("geofence_enabled", checked ? "true" : "false")
                    }
                    aria-label={t("settings:geofence.enforceAria")}
                  />
                </div>
              </div>

              <div className="zr-settings-section">
                <h3>Onsite office network (IP)</h3>
                <p>{t("settings:network.subtitle")}</p>
                <div className="zr-form-grid">
                  <div className="zr-field">
                    <label htmlFor="zr-onsite-ip">{t("settings:network.allowedIps")}</label>
                    <input
                      id="zr-onsite-ip"
                      type="text"
                      className="zr-input w-full"
                      value={val("onsite_ip", "110.93.223.225")}
                      onChange={(e) => set("onsite_ip", e.target.value)}
                    />
                  </div>
                </div>

                <div className="zr-switch-row mt-3">
                  <div>
                    <strong>{t("settings:network.enforceTitle")}</strong>
                    <small>
                      {onsiteIpEnabled
                        ? t("settings:network.enforced")
                        : t("settings:network.bypassed")}
                    </small>
                  </div>
                  <Switch
                    checked={onsiteIpEnabled}
                    onCheckedChange={(checked) =>
                      set("onsite_ip_enabled", checked ? "true" : "false")
                    }
                    aria-label={t("settings:network.enforceAria")}
                  />
                </div>
              </div>
            </>
          )}

          {/* NOTIFICATIONS */}
          {activeSection === "notifications" && features.notifications && (
            <div className="zr-settings-section">
              <h3>Email and in-app preferences</h3>
              <p>{t("settings:notifications.subtitle")}</p>

              <div className="zr-switch-row">
                <div>
                  <strong>{t("settings:notifications.systemEmails")}</strong>
                  <small>{t("settings:notifications.systemEmailsHelp")}</small>
                </div>
                <Switch
                  checked={systemEmailsOn}
                  onCheckedChange={setSystemEmailsOn}
                  aria-label={t("settings:notifications.systemEmailsAria")}
                />
              </div>

              {!isSSA && (
                <div className="zr-switch-row">
                  <div>
                    <strong>{t("settings:notifications.managerDigest")}</strong>
                    <small>{t("settings:notifications.managerDigestHelp")}</small>
                  </div>
                  <Switch
                    checked={managerDigestOn}
                    onCheckedChange={setManagerDigestOn}
                    aria-label={t("settings:notifications.managerDigestAria")}
                  />
                </div>
              )}
            </div>
          )}

          {/* SECURITY */}
          {activeSection === "security" && (
            <>
              <div className="zr-settings-section">
                <h3>Authentication &amp; session policy</h3>
                <p>{t("settings:security.subtitle")}</p>
                <div className="zr-form-grid">
                  <div className="zr-field">
                    <label htmlFor="zr-sec-timeout">
                      {t("settings:security.sessionTimeout")}
                    </label>
                    <input
                      id="zr-sec-timeout"
                      type="number"
                      min={1}
                      max={48}
                      className="zr-input w-full"
                      value={val("session_timeout_hours", "8")}
                      onChange={(e) => set("session_timeout_hours", e.target.value)}
                    />
                  </div>
                  <div className="zr-field">
                    <label htmlFor="zr-sec-lockout">
                      {t("settings:security.lockoutWindow")}
                    </label>
                    <input
                      id="zr-sec-lockout"
                      type="number"
                      min={1}
                      max={240}
                      className="zr-input w-full"
                      value={val("lockout_window_minutes", "15")}
                      onChange={(e) => set("lockout_window_minutes", e.target.value)}
                    />
                  </div>
                  <div className="zr-field">
                    <label htmlFor="zr-sec-attempts">
                      {t("settings:security.maxFailedLogins")}
                    </label>
                    <input
                      id="zr-sec-attempts"
                      type="number"
                      min={1}
                      max={20}
                      className="zr-input w-full"
                      value={val("max_failed_login_attempts", "5")}
                      onChange={(e) => set("max_failed_login_attempts", e.target.value)}
                    />
                  </div>
                  <div className="zr-field flex flex-col justify-end">
                    <label>{t("settings:security.recommended")}</label>
                    <div className="h-[34px] flex items-center">
                      <span
                        className={`zr-pill ${securityBaselineMet ? "green" : "amber"}`}
                      >
                        {securityBaselineMet
                          ? t("settings:security.baselineMet")
                          : t("settings:security.completeFields")}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="zr-settings-section">
                <h3>Configuration health &amp; audit</h3>
                <p>Status of active workspace safeguards.</p>

                {!isSSA && (
                  <>
                    <div className="zr-switch-row">
                      <div>
                        <strong>{t("settings:health.geofenceTitle")}</strong>
                        <small>{t("settings:health.geofenceCopy")}</small>
                      </div>
                      <span className={`zr-pill ${geofenceReady ? "green" : "amber"}`}>
                        {geofenceReady
                          ? t("settings:health.ready")
                          : t("settings:health.needsSetup")}
                      </span>
                    </div>
                    <div className="zr-switch-row">
                      <div>
                        <strong>{t("settings:health.networkTitle")}</strong>
                        <small>{t("settings:health.networkCopy")}</small>
                      </div>
                      <span className={`zr-pill ${onsiteIpReady ? "green" : "amber"}`}>
                        {onsiteIpReady
                          ? t("settings:health.ready")
                          : t("settings:health.needsSetup")}
                      </span>
                    </div>
                  </>
                )}

                <div className="zr-switch-row">
                  <div>
                    <strong>{t("settings:health.securityTitle")}</strong>
                    <small>{t("settings:health.securityCopy")}</small>
                  </div>
                  <span className={`zr-pill ${securityBaselineMet ? "green" : "amber"}`}>
                    {securityBaselineMet
                      ? t("settings:health.ready")
                      : t("settings:health.needsSetup")}
                  </span>
                </div>

                {!isSSA && features.audit && (
                  <div className="mt-4">
                    <button
                      type="button"
                      className="zr-btn sm"
                      onClick={() => navigate("/audit")}
                    >
                      <Shield className="h-3.5 w-3.5" />
                      View audit log
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {/* BRANDING */}
          {activeSection === "branding" && !isSSA && (
            <div className="p-5">
              <TenantBrandingSettingsTab />
            </div>
          )}

          {/* Footer Save Bar */}
          {showSystemSave && (
            <div className="zr-settings-foot">
              <span className="text-[11px] text-[#737579]">
                Changes apply immediately to this workspace.
              </span>
              <button
                type="button"
                className="zr-btn primary"
                disabled={saving}
                onClick={handleSave}
              >
                <Check className="h-3.5 w-3.5" />
                {saving ? t("common:saving") : "Save changes"}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
