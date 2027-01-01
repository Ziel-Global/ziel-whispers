import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Sliders, Layers, Clock, Languages, Sparkles, Loader2, CheckCircle2 } from "lucide-react";
import { TenantFeatureMode } from "@/lib/tenantTheme";

interface TenantFeatureTogglesCardProps {
  featureMode: TenantFeatureMode;
  isSaving: boolean;
  onChangeMode: (nextMode: TenantFeatureMode) => void;
  arabicEnabled: boolean;
  isSavingArabic: boolean;
  onToggleArabic: (enabled: boolean) => void;
  frenchEnabled: boolean;
  isSavingFrench: boolean;
  onToggleFrench: (enabled: boolean) => void;
  aiEnabled: boolean;
  isSavingAi?: boolean;
  onToggleAi: (enabled: boolean) => void;
}

export function TenantFeatureTogglesCard({
  featureMode,
  isSaving,
  onChangeMode,
  arabicEnabled,
  isSavingArabic,
  onToggleArabic,
  frenchEnabled,
  isSavingFrench,
  onToggleFrench,
  aiEnabled,
  isSavingAi = false,
  onToggleAi,
}: TenantFeatureTogglesCardProps) {
  const isAllActive = featureMode === "all";
  const isAttendanceActive = featureMode === "attendance_only";
  const anySaving = isSaving || isSavingArabic || isSavingFrench || isSavingAi;

  const handleToggleAll = (checked: boolean) => {
    if (isSaving) return;
    if (checked && !isAllActive) {
      onChangeMode("all");
    } else if (!checked && isAllActive) {
      // Single-active mode: turning All off switches to Attendance
      onChangeMode("attendance_only");
    }
  };

  const handleToggleAttendance = (checked: boolean) => {
    if (isSaving) return;
    if (checked && !isAttendanceActive) {
      onChangeMode("attendance_only");
    } else if (!checked && isAttendanceActive) {
      // Single-active mode: turning Attendance off switches back to All
      onChangeMode("all");
    }
  };

  return (
    <Card className="border-border/80 shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Sliders className="w-4 h-4 text-primary" />
              Feature Access Controls
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Control which modules are visible for this workspace across Admin, HR, PM, and Employee roles. Only one mode is active at a time.
            </CardDescription>
          </div>

          {anySaving && (
            <Badge variant="outline" className="gap-1.5 text-[11px] self-start sm:self-auto">
              <Loader2 className="w-3 h-3 animate-spin" /> Saving…
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* Toggle 1: All (Full System) */}
        <div
          className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all ${
            isAllActive
              ? "border-primary/50 bg-primary/[0.03] shadow-xs"
              : "border-border bg-card hover:border-border/80"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  isAllActive
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-foreground">All Features</h4>
                  <Badge variant="outline" className="text-[10px] font-semibold">
                    Default
                  </Badge>
                  {isAllActive && (
                    <Badge className="bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/10 border border-emerald-500/20 text-[10px] gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Active
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Full platform access including Attendance, Daily Logs, Leave, Projects, Clients, Reports, Analytics &amp; BI, Announcements, Notifications, and Audit Logs.
                </p>
              </div>
            </div>

            <Switch
              checked={isAllActive}
              disabled={isSaving}
              onCheckedChange={handleToggleAll}
              aria-label="Enable All Features"
            />
          </div>
        </div>

        {/* Toggle 2: Attendance Only */}
        <div
          className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all ${
            isAttendanceActive
              ? "border-amber-500/50 bg-amber-500/[0.04] shadow-xs"
              : "border-border bg-card hover:border-border/80"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  isAttendanceActive
                    ? "bg-amber-500/15 text-amber-600"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-foreground">Attendance</h4>
                  {isAttendanceActive && (
                    <Badge className="bg-amber-500/15 text-amber-700 hover:bg-amber-500/15 border border-amber-500/25 text-[10px] gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Active
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Restricts the workspace to Dashboard, My Attendance (with Clock In &amp; manual Clock Out), Attendance Admin, Attendance Reports, Active Users, Settings, and Profile.
                </p>
              </div>
            </div>

            <Switch
              checked={isAttendanceActive}
              disabled={isSaving}
              onCheckedChange={handleToggleAttendance}
              aria-label="Enable Attendance Only"
            />
          </div>
        </div>

        {/* Toggle 3: Arabic Language & RTL (Independent, Default Off) */}
        <div
          className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all ${
            arabicEnabled
              ? "border-sky-500/50 bg-sky-500/[0.04] shadow-xs"
              : "border-border bg-card hover:border-border/80"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  arabicEnabled
                    ? "bg-sky-500/15 text-sky-600"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                <Languages className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-foreground">Arabic Language (RTL)</h4>
                  {arabicEnabled && (
                    <Badge className="bg-sky-500/15 text-sky-700 hover:bg-sky-500/15 border border-sky-500/25 text-[10px] gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Active
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Enables an English / العربية switcher with full RTL layout and Arabic numerals across all portals for this workspace. Off by default.
                </p>
              </div>
            </div>

            <Switch
              checked={arabicEnabled}
              disabled={isSavingArabic}
              onCheckedChange={(checked) => {
                if (!isSavingArabic) onToggleArabic(checked);
              }}
              aria-label="Enable Arabic Language (RTL)"
            />
          </div>
        </div>

        {/* Toggle 4: French Language (Independent, Default Off) */}
        <div
          className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all ${
            frenchEnabled
              ? "border-indigo-500/50 bg-indigo-500/[0.04] shadow-xs"
              : "border-border bg-card hover:border-border/80"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  frenchEnabled
                    ? "bg-indigo-500/15 text-indigo-600"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                <Languages className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-foreground">French Language</h4>
                  {frenchEnabled && (
                    <Badge className="bg-indigo-500/15 text-indigo-700 hover:bg-indigo-500/15 border border-indigo-500/25 text-[10px] gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Active
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Enables Français in the portal language selector with localized dates, numbers, notifications, and error messages across this workspace. Off by default.
                </p>
              </div>
            </div>

            <Switch
              checked={frenchEnabled}
              disabled={isSavingFrench}
              onCheckedChange={(checked) => {
                if (!isSavingFrench) onToggleFrench(checked);
              }}
              aria-label="Enable French Language"
            />
          </div>
        </div>

        {/* Toggle 5: Ziel AI Command Centre (Independent, UI Mock Toggle) */}
        <div
          className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all ${
            aiEnabled
              ? "border-orange-500/50 bg-orange-500/[0.04] shadow-xs"
              : "border-border bg-card hover:border-border/80"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  aiEnabled
                    ? "bg-orange-500/15 text-orange-600"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-foreground">AI Command Centre</h4>
                  {aiEnabled && (
                    <Badge className="bg-orange-500/15 text-orange-700 hover:bg-orange-500/15 border border-orange-500/25 text-[10px] gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Active
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Enables the global Ziel AI floating launcher and command workspace across Admin, Manager, Employee, and Client Member portals for this workspace.
                </p>
              </div>
            </div>

            <Switch
              checked={aiEnabled}
              disabled={isSavingAi}
              onCheckedChange={(checked) => {
                if (!isSavingAi) onToggleAi(checked);
              }}
              aria-label="Enable AI Command Centre"
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
