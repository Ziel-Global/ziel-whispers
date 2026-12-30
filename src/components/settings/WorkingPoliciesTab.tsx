import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getTimeZones } from "@vvo/tzdb";
import { AlertTriangle, Check, ChevronsUpDown, Clock, Info, Plus, Trash2, Edit2, Play } from "lucide-react";
import { toast } from "sonner";
import {
  settingsApi,
  type WorkingPolicyDto,
  type PolicyPreviewResponse,
} from "@/lib/api/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { translateError } from "@/lib/errorTranslator";

function formatPreview12Hour(isoUtc: string | undefined, timeZone: string, fallback: string): string {
  if (!isoUtc) return fallback;
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(isoUtc));
  } catch {
    return fallback;
  }
}

function FieldLabel({ label, tip, required }: { label: string; tip: string; required?: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <Label className="text-xs font-medium text-foreground">
        {label}
        {required && <span className="text-destructive ml-0.5">*</span>}
      </Label>
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center justify-center text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
            aria-label={`Info: ${label}`}
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="z-[100] max-w-[260px] text-xs leading-relaxed">
          {tip}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

interface PolicyFormState {
  id: string | null;
  name: string;
  scope_type: "org" | "group" | "employee";
  is_default: boolean;
  iana_timezone: string;
  planned_hours: string;
  max_continuous_hours: string;
  allow_declared_end: boolean;
  extension_increments_csv: string;
  reminder_before_end_csv: string;
  pending_reminder_csv: string;
  log_grace_minutes: string;
  auto_submit_valid_drafts: boolean;
  approval_enabled: boolean;
  breaks_enabled: boolean;
  reference_shift_start: string;
  reference_shift_end: string;
  review_reminder_business_days: string;
  review_escalation_business_days: string;
  is_active: boolean;
}

const DEFAULT_FORM: PolicyFormState = {
  id: null,
  name: "",
  scope_type: "group",
  is_default: false,
  iana_timezone: "Asia/Karachi",
  planned_hours: "9",
  max_continuous_hours: "12",
  allow_declared_end: true,
  extension_increments_csv: "30, 60",
  reminder_before_end_csv: "30, 10, 5",
  pending_reminder_csv: "5, 15",
  log_grace_minutes: "5",
  auto_submit_valid_drafts: true,
  approval_enabled: false,
  breaks_enabled: true,
  reference_shift_start: "09:00",
  reference_shift_end: "18:00",
  review_reminder_business_days: "1",
  review_escalation_business_days: "3",
  is_active: true,
};

function parseMinutesCsv(raw: string): number[] {
  return raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 720);
}

function policyToForm(p: WorkingPolicyDto): PolicyFormState {
  return {
    id: p.id,
    name: p.name,
    scope_type: p.scope_type,
    is_default: p.is_default,
    iana_timezone: p.iana_timezone,
    planned_hours: String(Math.round((p.planned_duration_seconds / 3600) * 100) / 100),
    max_continuous_hours: String(Math.round((p.max_continuous_seconds / 3600) * 100) / 100),
    allow_declared_end: p.allow_declared_end,
    extension_increments_csv: (p.extension_increments_minutes ?? [30, 60]).join(", "),
    reminder_before_end_csv: (p.reminder_before_end_minutes ?? [30, 10, 5]).join(", "),
    pending_reminder_csv: (p.pending_reminder_minutes ?? [5, 15]).join(", "),
    log_grace_minutes: String(p.log_grace_minutes),
    auto_submit_valid_drafts: p.auto_submit_valid_drafts,
    approval_enabled: p.approval_enabled,
    breaks_enabled: p.breaks_enabled,
    reference_shift_start: p.reference_shift_start ?? "",
    reference_shift_end: p.reference_shift_end ?? "",
    review_reminder_business_days: String(p.review_reminder_business_days ?? 1),
    review_escalation_business_days: String(p.review_escalation_business_days ?? 3),
    is_active: p.is_active,
  };
}

export function WorkingPoliciesTab() {
  const queryClient = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  const [tzPickerOpen, setTzPickerOpen] = useState(false);
  const [form, setForm] = useState<PolicyFormState>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);

  // Department assignment controls
  const [assignPolicyId, setAssignPolicyId] = useState("");
  const [assignDept, setAssignDept] = useState("");
  const [assigning, setAssigning] = useState(false);

  // Sample clock-in preview (A06)
  const [previewPolicyId, setPreviewPolicyId] = useState("");
  const [sampleClockIn, setSampleClockIn] = useState("10:15");
  const [previewResult, setPreviewResult] = useState<PolicyPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const timezoneOptions = useMemo(() => {
    const raw = getTimeZones();
    const seen = new Set<string>();
    const list: Array<{ name: string; label: string }> = [];
    for (const tz of raw) {
      if (seen.has(tz.name)) continue;
      seen.add(tz.name);
      const sign = tz.currentTimeOffsetInMinutes >= 0 ? "+" : "-";
      const absMin = Math.abs(tz.currentTimeOffsetInMinutes);
      const hh = String(Math.floor(absMin / 60)).padStart(2, "0");
      const mm = String(absMin % 60).padStart(2, "0");
      list.push({ name: tz.name, label: `${tz.name} (UTC${sign}${hh}:${mm})` });
    }
    if (!seen.has("UTC")) list.unshift({ name: "UTC", label: "UTC (UTC+00:00)" });
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["working-policies"],
    queryFn: () => settingsApi.listWorkingPolicies(),
  });

  const { data: deptData } = useQuery({
    queryKey: ["departments-for-policy"],
    queryFn: () => settingsApi.listDepartments({ includeLegacyNames: true }),
  });

  const policies = data?.policies ?? [];
  const assignments = data?.assignments ?? [];
  const conflictingDepartments = data?.conflictingDepartments ?? [];
  const groupAssignments = assignments.filter((a) => a.target_type === "group");
  const employeeOverrides = assignments.filter((a) => a.target_type === "employee");

  const departmentNames = useMemo(() => {
    const set = new Set<string>();
    for (const d of deptData?.departments ?? []) if (d.name) set.add(d.name);
    for (const legacy of deptData?.legacyDepartments ?? []) if (legacy) set.add(legacy);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [deptData]);

  const policyById = useMemo(
    () => new Map(policies.map((p) => [p.id, p])),
    [policies]
  );

  const openCreate = () => {
    setForm({ ...DEFAULT_FORM, name: "" });
    setEditorOpen(true);
  };

  const openEdit = (p: WorkingPolicyDto) => {
    setForm(policyToForm(p));
    setEditorOpen(true);
  };

  const handleSavePolicy = async () => {
    const plannedHrs = Number(form.planned_hours);
    const maxHrs = Number(form.max_continuous_hours);
    const graceMins = Number(form.log_grace_minutes);
    const reminderDays = Number(form.review_reminder_business_days);
    const escalationDays = Number(form.review_escalation_business_days);

    if (!form.name.trim()) {
      toast.error("Policy name is required.");
      return;
    }
    if (!Number.isFinite(plannedHrs) || plannedHrs <= 0 || plannedHrs > 24) {
      toast.error("Planned working duration must be between 0.5 and 24 hours.");
      return;
    }
    if (!Number.isFinite(maxHrs) || maxHrs < plannedHrs || maxHrs > 24) {
      toast.error("Maximum continuous duration must be >= planned duration (up to 24 hours).");
      return;
    }
    if (!Number.isInteger(graceMins) || graceMins < 0 || graceMins > 15) {
      toast.error("Log closure grace window must be an integer between 0 and 15 minutes.");
      return;
    }

    const payload = {
      name: form.name.trim(),
      scope_type: form.scope_type,
      is_default: form.is_default,
      iana_timezone: form.iana_timezone,
      planned_duration_seconds: Math.round(plannedHrs * 3600),
      max_continuous_seconds: Math.round(maxHrs * 3600),
      allow_declared_end: form.allow_declared_end,
      extension_increments_minutes: parseMinutesCsv(form.extension_increments_csv),
      reminder_before_end_minutes: parseMinutesCsv(form.reminder_before_end_csv),
      pending_reminder_minutes: parseMinutesCsv(form.pending_reminder_csv),
      log_grace_minutes: graceMins,
      auto_submit_valid_drafts: form.auto_submit_valid_drafts,
      approval_enabled: form.approval_enabled,
      manual_logs_enabled: false,
      breaks_enabled: form.breaks_enabled,
      reference_shift_start: form.reference_shift_start.trim() || null,
      reference_shift_end: form.reference_shift_end.trim() || null,
      review_reminder_business_days: Math.max(1, reminderDays || 1),
      review_escalation_business_days: Math.max(reminderDays || 1, escalationDays || 3),
      is_active: form.is_active,
    };

    setSaving(true);
    try {
      if (form.id) {
        await settingsApi.updateWorkingPolicy(form.id, payload);
        toast.success("Working policy updated (new version applies to future sessions).");
      } else {
        await settingsApi.createWorkingPolicy(payload);
        toast.success("Working policy created.");
      }
      setEditorOpen(false);
      queryClient.invalidateQueries({ queryKey: ["working-policies"] });
      queryClient.invalidateQueries({ queryKey: ["system-settings-global"] });
      queryClient.invalidateQueries({ queryKey: ["canonical-work-state"] });
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAssignDepartment = async () => {
    if (!assignPolicyId || !assignDept) {
      toast.error("Select both a policy and a department.");
      return;
    }
    setAssigning(true);
    try {
      await settingsApi.assignWorkingPolicy({
        policy_id: assignPolicyId,
        target_type: "group",
        target_department: assignDept,
      });
      toast.success(`Assigned policy to ${assignDept}.`);
      setAssignDept("");
      queryClient.invalidateQueries({ queryKey: ["working-policies"] });
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setAssigning(false);
    }
  };

  const handleRemoveGroupAssignment = async (policyId: string, dept: string) => {
    try {
      await settingsApi.assignWorkingPolicy({
        policy_id: policyId,
        target_type: "group",
        target_department: dept,
        remove: true,
      });
      toast.success(`Removed policy assignment for ${dept}.`);
      queryClient.invalidateQueries({ queryKey: ["working-policies"] });
    } catch (err: any) {
      toast.error(translateError(err));
    }
  };

  const handleRunPreview = async () => {
    const targetPolicyId = previewPolicyId || policies[0]?.id;
    if (!targetPolicyId) return;
    const pol = policyById.get(targetPolicyId);
    const todayIsoDate = new Date().toISOString().slice(0, 10);
    const [hh = "10", mm = "15"] = sampleClockIn.split(":");
    // Build a UTC sample instant matching the selected HH:mm on today's date
    const sampleDate = new Date(`${todayIsoDate}T${hh.padStart(2, "0")}:${mm.padStart(2, "0")}:00Z`);

    setPreviewLoading(true);
    try {
      const res = await settingsApi.previewPolicyEffectiveEnd({
        policy_id: targetPolicyId,
        sample_clock_in: sampleDate.toISOString(),
      });
      setPreviewResult(res.preview);
    } catch (err: any) {
      toast.error(translateError(err));
      setPreviewResult(null);
    } finally {
      setPreviewLoading(false);
    }
    if (pol && !previewPolicyId) setPreviewPolicyId(pol.id);
  };

  return (
    <div className="space-y-0">
      {/* Conflict Alert (Sec. 12.1) */}
      {conflictingDepartments.length > 0 && (
        <div className="mx-5 mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
          <div>
            <strong>Conflicting group policies detected:</strong>{" "}
            {conflictingDepartments.join(", ")} have more than one active group policy assigned.
            Employees in those departments will be blocked from clocking in until you remove duplicate assignments.
          </div>
        </div>
      )}

      {/* 1. Policy Catalog */}
      <div className="zr-settings-section">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
          <div>
            <h3>Flexible working &amp; session policies</h3>
            <p>
              Precedence: <strong>Employee override &gt; Department group &gt; Organisation default</strong>.
              Active sessions snapshot their policy version at clock-in; edits apply to future sessions only.
              Self-extensions within the continuous cap never require manager approval or overtime labels.
            </p>
          </div>
          <Button type="button" size="sm" onClick={openCreate} className="gap-1.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white">
            <Plus className="h-3.5 w-3.5" />
            New Policy
          </Button>
        </div>

        {isLoading ? (
          <p className="text-xs text-muted-foreground py-4">Loading working policies…</p>
        ) : (
          <div className="space-y-2.5">
            {policies.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-border bg-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-foreground">{p.name}</span>
                    {p.is_default && (
                      <Badge className="bg-[#FDECE3] text-[#C64715] border-none text-[10px]">
                        Org Default
                      </Badge>
                    )}
                    <Badge variant="outline" className="text-[10px]">
                      {p.scope_type} · v{p.version}
                    </Badge>
                    {!p.is_active && (
                      <Badge variant="secondary" className="text-[10px]">
                        Inactive
                      </Badge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-1">
                    <span>TZ: <strong>{p.iana_timezone}</strong></span>
                    <span>Planned: <strong>{Math.round((p.planned_duration_seconds / 3600) * 10) / 10}h</strong></span>
                    <span>Max cap: <strong>{Math.round((p.max_continuous_seconds / 3600) * 10) / 10}h</strong></span>
                    <span>Grace: <strong>{p.log_grace_minutes}m</strong></span>
                    <span>Auto-submit: <strong>{p.auto_submit_valid_drafts ? "ON" : "OFF"}</strong></span>
                    <span>Breaks: <strong>{p.breaks_enabled ? "ON" : "OFF"}</strong></span>
                    {p.reference_shift_start && p.reference_shift_end && (
                      <span>Ref shift: <strong>{p.reference_shift_start}–{p.reference_shift_end}</strong> (info)</span>
                    )}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openEdit(p)}
                  className="gap-1.5 shrink-0"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  Edit
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Effective-End Preview Tool (Sec. 10.2 A06) */}
      <div className="zr-settings-section">
        <h3>Effective-end preview (sample clock-in)</h3>
        <p>Verify how a policy computes initial expected end and hard maximum continuous boundary from an actual clock-in instant.</p>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px_auto] gap-3 items-end">
          <div className="space-y-1">
            <FieldLabel
              label="Policy"
              tip="Pick any working policy to simulate how its timezone, planned duration, and safety cap behave for a sample clock-in."
            />
            <Select
              value={previewPolicyId || policies[0]?.id || ""}
              onValueChange={setPreviewPolicyId}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Select policy" />
              </SelectTrigger>
              <SelectContent>
                {policies.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({p.iana_timezone})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <FieldLabel
              label="Sample Clock-In (UTC)"
              tip="Enter a test clock-in time in UTC. The preview converts it into the policy's IANA timezone and computes Expected End and Max Cap."
            />
            <Input
              type="time"
              value={sampleClockIn}
              onChange={(e) => setSampleClockIn(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={previewLoading || policies.length === 0}
            onClick={handleRunPreview}
            className="h-9 gap-1.5"
          >
            <Play className="h-3.5 w-3.5" />
            Preview
          </Button>
        </div>

        {previewResult && (
          <div className="mt-3 rounded-xl border border-border bg-muted/40 p-3.5 text-xs grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <div className="text-muted-foreground">Local Clock-In ({previewResult.iana_timezone})</div>
              <div className="font-mono font-semibold mt-0.5">
                {formatPreview12Hour(
                  previewResult.sample_clock_in_utc,
                  previewResult.iana_timezone,
                  previewResult.local_clock_in
                )}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">Initial Expected End</div>
              <div className="font-mono font-semibold text-emerald-700 mt-0.5">
                {formatPreview12Hour(
                  previewResult.initial_expected_end_utc,
                  previewResult.iana_timezone,
                  previewResult.local_expected_end
                )}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">Max Continuous Cap</div>
              <div className="font-mono font-semibold text-amber-700 mt-0.5">
                {formatPreview12Hour(
                  previewResult.max_end_utc,
                  previewResult.iana_timezone,
                  previewResult.local_max_end
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Department Group Policy Assignments */}
      <div className="zr-settings-section">
        <h3>Department group policy assignments</h3>
        <p>Assign a policy to a department group. Individual overrides can be set on each employee&apos;s Access Controls tab ({employeeOverrides.length} active employee override{employeeOverrides.length === 1 ? "" : "s"}).</p>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end mb-4">
          <div className="space-y-1">
            <FieldLabel
              label="Policy"
              tip="Choose an active policy to assign to an entire department group. Assigning two different policies to the same department flags a conflict."
            />
            <Select value={assignPolicyId} onValueChange={setAssignPolicyId}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Choose policy" />
              </SelectTrigger>
              <SelectContent>
                {policies.filter((p) => p.is_active).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({p.iana_timezone})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <FieldLabel
              label="Department"
              tip="Every employee in this department will inherit the selected policy unless they have an individual Employee Override."
            />
            <Select value={assignDept} onValueChange={setAssignDept}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Choose department" />
              </SelectTrigger>
              <SelectContent>
                {departmentNames.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={assigning || !assignPolicyId || !assignDept}
            onClick={handleAssignDepartment}
            className="h-9"
          >
            Assign
          </Button>
        </div>

        {groupAssignments.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No department-specific overrides assigned. All departments inherit the Organisation Default policy.
          </p>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {groupAssignments.map((a) => {
              const pol = policyById.get(a.policy_id);
              const isConflict = conflictingDepartments.includes(
                String(a.target_department || "").trim().toLowerCase()
              );
              return (
                <div key={a.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs bg-card">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">{a.target_department}</span>
                    <span className="text-muted-foreground">→</span>
                    <span>{pol?.name ?? a.policy_id}</span>
                    {isConflict && (
                      <Badge variant="destructive" className="text-[10px]">
                        Conflict
                      </Badge>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleRemoveGroupAssignment(a.policy_id, a.target_department || "")}
                    className="h-7 px-2 text-destructive hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Policy Right-Side Drawer */}
      <Sheet open={editorOpen} onOpenChange={setEditorOpen}>
        <SheetContent
          side="right"
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="w-[min(640px,95vw)] sm:max-w-[640px] p-0 flex flex-col gap-0 rounded-l-xl overflow-hidden"
        >
          <SheetHeader className="px-6 py-4 border-b border-border bg-background shrink-0 text-left space-y-1">
            <SheetTitle className="flex items-center gap-2 text-base font-semibold">
              <Clock className="h-4 w-4 text-[#EB5A1E]" />
              {form.id ? "Edit Working Policy" : "Create Working Policy"}
            </SheetTitle>
            <SheetDescription className="text-xs leading-relaxed">
              Configure flexible working session defaults, safety caps, reminders, and end-of-session rules.
              Edits increment the policy version and apply to future sessions only.
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 space-y-1.5">
                <FieldLabel
                  label="Policy Name"
                  required
                  tip="A clear label shown to admins and recorded in audit logs (e.g. 'Engineering Flexible 9h' or 'UK Remote Team')."
                />
                <Input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Engineering Flexible 9h"
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Scope"
                  tip="Defines who this policy targets. Precedence order is: Employee Override > Department Group > Organisation Default."
                />
                <Select
                  value={form.scope_type}
                  disabled={Boolean(form.id)}
                  onValueChange={(v) => setForm((f) => ({ ...f, scope_type: v as any }))}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="group">Group / Department</SelectItem>
                    <SelectItem value="employee">Employee Override</SelectItem>
                    {form.is_default && <SelectItem value="org">Organisation Default</SelectItem>}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Reporting IANA Time Zone"
                  required
                  tip="Official IANA time zone (DST-aware) used to compute local work dates, midnight splits, reminders, and reports."
                />
                <Popover open={tzPickerOpen} onOpenChange={setTzPickerOpen} modal={true}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={tzPickerOpen}
                      className="h-9 w-full justify-between text-xs font-normal px-3"
                    >
                      <span className="truncate">
                        {timezoneOptions.find((tz) => tz.name === form.iana_timezone)?.label ??
                          form.iana_timezone}
                      </span>
                      <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="z-[100] w-[300px] p-0" align="start">
                    <Command>
                      <CommandInput
                        placeholder="Search time zone (e.g. Karachi, London, New_York)..."
                        className="h-9 text-xs"
                      />
                      <CommandList className="max-h-60">
                        <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">
                          No time zone found.
                        </CommandEmpty>
                        <CommandGroup>
                          {timezoneOptions.map((tz) => (
                            <CommandItem
                              key={tz.name}
                              value={tz.label}
                              onSelect={() => {
                                setForm((f) => ({ ...f, iana_timezone: tz.name }));
                                setTzPickerOpen(false);
                              }}
                              className="text-xs"
                            >
                              <Check
                                className={cn(
                                  "mr-2 h-3.5 w-3.5 shrink-0",
                                  form.iana_timezone === tz.name ? "opacity-100" : "opacity-0"
                                )}
                              />
                              <span className="truncate">{tz.label}</span>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Planned Elapsed Duration (hours)"
                  tip="Default session length from the employee's actual clock-in instant if they do not declare a custom expected end (e.g. 9 hours)."
                />
                <Input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="24"
                  value={form.planned_hours}
                  onChange={(e) => setForm((f) => ({ ...f, planned_hours: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Max Continuous Safety Cap (hours)"
                  tip="Hard safety boundary for a single continuous session. Employees can self-extend up to this cap; sessions auto-close here. Must be >= Planned Duration."
                />
                <Input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="24"
                  value={form.max_continuous_hours}
                  onChange={(e) => setForm((f) => ({ ...f, max_continuous_hours: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Extension Increments (minutes, CSV)"
                  tip="Quick-extend button choices shown when an employee clicks 'Continue Working' (e.g. 30, 60 lets them add +30m or +60m within the max cap without approval)."
                />
                <Input
                  value={form.extension_increments_csv}
                  onChange={(e) => setForm((f) => ({ ...f, extension_increments_csv: e.target.value }))}
                  placeholder="30, 60"
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Log-Only Grace Window (0–15 min)"
                  tip="Extra minutes after clock-out or cutoff for employees to finish writing pending work logs before they turn into Missed Logs. Setting 0 marks them Missed immediately."
                />
                <Input
                  type="number"
                  min="0"
                  max="15"
                  value={form.log_grace_minutes}
                  onChange={(e) => setForm((f) => ({ ...f, log_grace_minutes: e.target.value }))}
                />
                {Number(form.log_grace_minutes) === 0 && (
                  <p className="text-[11px] text-amber-700">
                    Grace = 0 marks unresolved captures as Missed immediately at cutoff.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Pre-End Reminders (minutes before end)"
                  tip="Comma-separated minutes before confirmed end time when employees get a heads-up notification to either extend or wrap up (e.g. 30, 10, 5)."
                />
                <Input
                  value={form.reminder_before_end_csv}
                  onChange={(e) => setForm((f) => ({ ...f, reminder_before_end_csv: e.target.value }))}
                  placeholder="30, 10, 5"
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Pending Log Reminders (minutes)"
                  tip="Minutes after stopping or pausing a task without saving its log before reminding the employee to complete the pending entry (e.g. 5, 15)."
                />
                <Input
                  value={form.pending_reminder_csv}
                  onChange={(e) => setForm((f) => ({ ...f, pending_reminder_csv: e.target.value }))}
                  placeholder="5, 15"
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Reference Shift Start (informational)"
                  tip="Typical workday start time shown for context only. It never blocks early/late clock-ins or creates late penalties."
                />
                <Input
                  type="time"
                  value={form.reference_shift_start}
                  onChange={(e) => setForm((f) => ({ ...f, reference_shift_start: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Reference Shift End (informational)"
                  tip="Typical workday end time shown for context only. Actual session end is always calculated from the employee's real clock-in instant."
                />
                <Input
                  type="time"
                  value={form.reference_shift_end}
                  onChange={(e) => setForm((f) => ({ ...f, reference_shift_end: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Review Reminder SLA (business days)"
                  tip="Number of business days before a manager is reminded about an open missed-log exception waiting for review."
                />
                <Input
                  type="number"
                  min="1"
                  value={form.review_reminder_business_days}
                  onChange={(e) => setForm((f) => ({ ...f, review_reminder_business_days: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel
                  label="Review Escalation SLA (business days)"
                  tip="Number of business days before an unreviewed missed-log exception automatically escalates to an admin. Must be >= Reminder SLA."
                />
                <Input
                  type="number"
                  min="1"
                  value={form.review_escalation_business_days}
                  onChange={(e) => setForm((f) => ({ ...f, review_escalation_business_days: e.target.value }))}
                />
              </div>

              <div className="sm:col-span-2 space-y-3 pt-3 border-t border-border">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <FieldLabel
                      label="Allow employee-declared expected end at clock-in"
                      tip="When ON, employees can optionally pick a custom expected end time when starting their session (always capped by the Max Continuous Safety Cap)."
                    />
                    <div className="text-[11px] text-muted-foreground mt-0.5">Always bounded by the continuous safety cap.</div>
                  </div>
                  <Switch
                    checked={form.allow_declared_end}
                    onCheckedChange={(v) => setForm((f) => ({ ...f, allow_declared_end: v }))}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <FieldLabel
                      label="Auto-submit complete valid drafts on session closure"
                      tip="When ON, any complete valid draft log left open when a session closes is automatically submitted by SYSTEM so employees don't lose saved work."
                    />
                    <div className="text-[11px] text-muted-foreground mt-0.5">Records actor as SYSTEM and notifies the employee.</div>
                  </div>
                  <Switch
                    checked={form.auto_submit_valid_drafts}
                    onCheckedChange={(v) => setForm((f) => ({ ...f, auto_submit_valid_drafts: v }))}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <FieldLabel
                      label="Enable Break Tracking (Start/End Break)"
                      tip="When ON, employees can record breaks during an active attendance session. Starting a break pauses any running task timer and deducts break time from Net Attendance."
                    />
                    <div className="text-[11px] text-muted-foreground mt-0.5">Deducts recorded breaks from net attendance; pauses active timers.</div>
                  </div>
                  <Switch
                    checked={form.breaks_enabled}
                    onCheckedChange={(v) => setForm((f) => ({ ...f, breaks_enabled: v }))}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <FieldLabel
                      label="Optional submitted-log approval workflow"
                      tip="OFF by default. Turn ON only if managers must explicitly Approve or Reject submitted work logs before they count as approved."
                    />
                    <div className="text-[11px] text-muted-foreground mt-0.5">OFF by default. When ON, Submitted logs await Approved/Rejected review.</div>
                  </div>
                  <Switch
                    checked={form.approval_enabled}
                    onCheckedChange={(v) => setForm((f) => ({ ...f, approval_enabled: v }))}
                  />
                </div>
              </div>
            </div>
          </div>

          <SheetFooter className="px-6 py-3.5 border-t border-border bg-background shrink-0 flex flex-row justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={handleSavePolicy}
              className="gap-1.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white"
            >
              <Check className="h-3.5 w-3.5" />
              {saving ? "Saving…" : "Save Policy"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
