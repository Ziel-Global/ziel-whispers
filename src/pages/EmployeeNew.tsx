import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Card } from "@/components/ui/card";
import { ArrowLeft, Mail } from "lucide-react";
import { PasswordInput } from "@/components/ui/password-input";
import { formatTime12h } from "@/hooks/useWorkSettings";
import { WorkingDaysSelector } from "@/components/employee/WorkingDaysSelector";
import { DEFAULT_WORKING_DAYS_COUNT, DEFAULT_WORKING_DAYS_OF_WEEK } from "@/lib/workingDays";

import { DEPARTMENTS, EMP_TYPES, REMINDER_OPTIONS, type AppRole as RoleType } from "@/lib/constants";

// ─── Schema for Admin / Manager / Employee ───────────────────────────────────
const staffSchema = z.object({
  full_name: z.string().min(3, "Name must be between 3 and 60 characters").max(60).regex(/^[a-zA-Z\s.'-]+$/, "Name must contain only letters"),
  email: z.string().email("Please enter a valid email address").refine((v) => !/\s/.test(v), "No spaces allowed"),
  phone: z.string().optional().refine((v) => !v || /^03\d{9}$/.test(v), "Please enter a valid Pakistani phone number (03XXXXXXXXX)"),
  designation: z.string().min(1, "Designation is required").max(100),
  department: z.string().min(1, "Department is required"),
  join_date: z.string().min(1, "Join date is required").refine((v) => new Date(v) <= new Date(), "Cannot be a future date"),
  employment_type: z.string().min(1, "Employment type is required"),
  role: z.string().min(1, "Role is required"),
  shift_start: z.string().min(1, "Shift start required"),
  shift_end: z.string().min(1, "Shift end required"),
  reminder_offset_minutes: z.number().min(1),
  password: z.string().min(8, "Min 8 characters").regex(/[0-9]/, "Must contain a number").regex(/[^a-zA-Z0-9]/, "Must contain a special character"),
  working_days: z.number().int().min(1, "Min 1 day").max(7, "Max 7 days"),
  working_days_of_week: z.array(z.number().int().min(0).max(6)).min(1, "Select at least 1 working day"),
}).refine((data) => new Set(data.working_days_of_week).size === data.working_days, {
  message: "Number of selected working days must match the chosen working days count",
  path: ["working_days_of_week"],
});

// ─── Schema for Client ────────────────────────────────────────────────────────
const clientSchema = z.object({
  full_name: z.string().min(3, "Name must be between 3 and 60 characters").max(60).regex(/^[a-zA-Z\s.'-]+$/, "Name must contain only letters"),
  email: z.string().email("Please enter a valid email address").refine((v) => !/\s/.test(v), "No spaces allowed"),
  password: z.string().min(8, "Min 8 characters").regex(/[0-9]/, "Must contain a number").regex(/[^a-zA-Z0-9]/, "Must contain a special character"),
  project_ids: z.array(z.string()).optional(),
});

type StaffFormData = z.infer<typeof staffSchema>;
type ClientFormData = z.infer<typeof clientSchema>;

// ─── Component: Multi-Project Selector ───────────────────────────────────────
function MultiProjectSelector({
  projects,
  selectedIds,
  onChange,
}: {
  projects: { id: string; name: string }[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const toggleProject = (id: string) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((pId) => pId !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const selectAll = () => onChange(projects.map((p) => p.id));
  const deselectAll = () => onChange([]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-sm font-medium">
          Assign to Projects <span className="text-muted-foreground text-xs">(optional)</span>
        </label>
        {projects.length > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <button type="button" onClick={selectAll} className="text-blue-600 hover:underline">Select All</button>
            <span className="text-gray-300">|</span>
            <button type="button" onClick={deselectAll} className="text-gray-500 hover:underline">Clear</button>
          </div>
        )}
      </div>

      <div className="border rounded-md p-3 max-h-48 overflow-y-auto space-y-2 bg-background">
        {projects.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2 text-center">No active projects found</p>
        ) : (
          projects.map((p) => {
            const isSelected = selectedIds.includes(p.id);
            return (
              <label
                key={p.id}
                className={`flex items-center gap-2.5 p-2 rounded cursor-pointer transition-colors text-sm ${
                  isSelected ? "bg-blue-50/70 text-blue-900 font-medium" : "hover:bg-muted/50 text-foreground"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleProject(p.id)}
                  className="h-4 w-4 rounded border-gray-300 accent-blue-600 cursor-pointer"
                />
                <span className="truncate">{p.name}</span>
              </label>
            );
          })
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {selectedIds.length === 0
          ? "No projects selected. User will be created without project assignments."
          : `Assigned to ${selectedIds.length} project${selectedIds.length > 1 ? "s" : ""}.`}
      </p>
    </div>
  );
}

// ─── Step 1: Role Picker (Dropdown style) ─────────────────────────────────────
function RolePicker({ onSelect }: { onSelect: (role: RoleType) => void }) {
  const [primaryRole, setPrimaryRole] = useState<"admin" | "manager" | "employee" | "client member" | "">("");
  const [managerType, setManagerType] = useState<"hr_manager" | "project_manager">("hr_manager");

  const effectiveRole: RoleType | "" = primaryRole === "manager" ? managerType : primaryRole;

  return (
    <div className="max-w-md mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Add New User</h1>
        <p className="text-muted-foreground mt-1">Select the type of user you want to create</p>
      </div>

      <Card className="p-6 space-y-5">
        <div className="space-y-2">
          <label className="text-sm font-medium">
            Role <span className="text-destructive">*</span>
          </label>
          <Select
            value={primaryRole}
            onValueChange={(v) => {
              setPrimaryRole(v as any);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select a role…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="admin">Admin</SelectItem>
              <SelectItem value="manager">Manager</SelectItem>
              <SelectItem value="employee">Employee</SelectItem>
              <SelectItem value="client member">Client Member</SelectItem>
            </SelectContent>
          </Select>
          {primaryRole && primaryRole !== "manager" && (
            <p className="text-xs text-muted-foreground pt-0.5">
              {primaryRole === "admin" && "Full system access — manage users, settings & all data"}
              {primaryRole === "employee" && "Standard employee — submit logs, apply for leave"}
              {primaryRole === "client member" && "Member of the client's team — portal access to assigned projects"}
            </p>
          )}
        </div>

        {/* Sub-dropdown shown when Manager is selected */}
        {primaryRole === "manager" && (
          <div className="space-y-2 pt-1 border-t border-border/60">
            <label className="text-sm font-medium">
              Manager Type <span className="text-destructive">*</span>
            </label>
            <Select
              value={managerType}
              onValueChange={(v) => setManagerType(v as "hr_manager" | "project_manager")}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select manager type…" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="hr_manager">HR / Operational Manager</SelectItem>
                <SelectItem value="project_manager">Project Manager</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground pt-0.5">
              {managerType === "hr_manager" && "Operations & People — attendance management, leave approvals, operational review"}
              {managerType === "project_manager" && "Project Delivery — full control on projects, sprints, tasks, and team logs review"}
            </p>
          </div>
        )}

        <div className="flex justify-end">
          <Button
            className="rounded-button"
            disabled={!effectiveRole}
            onClick={() => effectiveRole && onSelect(effectiveRole)}
          >
            Continue
          </Button>
        </div>
      </Card>
    </div>
  );
}

// ─── Step 2A: Staff Form (Admin / Manager / Employee) ─────────────────────────
function StaffForm({ selectedRole, onBack }: { selectedRole: RoleType; onBack: () => void }) {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);

  const { data: settings } = useQuery({
    queryKey: ["system-settings-defaults-new-emp"],
    queryFn: async () => {
      const { data } = await supabase
        .from("system_settings")
        .select("key, value")
        .in("key", ["default_shift_start", "default_shift_end", "reminder_offset_minutes"]);
      const map: Record<string, string> = {};
      (data || []).forEach((s) => { map[s.key] = s.value; });
      return map;
    },
  });

  const defaultShiftStart = settings?.default_shift_start ?? "";
  const defaultShiftEnd = settings?.default_shift_end ?? "";
  const defaultReminder = Number(settings?.reminder_offset_minutes ?? 0);

  const form = useForm<StaffFormData>({
    resolver: zodResolver(staffSchema),
    defaultValues: {
      full_name: "", email: "", phone: "", designation: "", department: "",
      join_date: "", employment_type: "", role: selectedRole,
      shift_start: "", shift_end: "", reminder_offset_minutes: 0,
      password: "", working_days: DEFAULT_WORKING_DAYS_COUNT, working_days_of_week: [...DEFAULT_WORKING_DAYS_OF_WEEK],
    },
  });

  useEffect(() => {
    if (settings) {
      if (defaultShiftStart && !form.getValues("shift_start")) form.setValue("shift_start", defaultShiftStart);
      if (defaultShiftEnd && !form.getValues("shift_end")) form.setValue("shift_end", defaultShiftEnd);
      if (defaultReminder && !form.getValues("reminder_offset_minutes")) form.setValue("reminder_offset_minutes", defaultReminder);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const onSubmit = async (data: StaffFormData) => {
    if (!defaultShiftStart || !defaultShiftEnd || !defaultReminder) {
      toast.error("System settings missing. Ask an admin to configure default shift times and reminder offset in Settings.");
      return;
    }
    setSubmitting(true);
    try {
      const { data: result, error } = await supabase.functions.invoke("invite-user", { body: { ...data, app_url: window.location.origin } });
      if (error) { toast.error(error.message || "Failed to create user"); setSubmitting(false); return; }
      const res = result as { ok?: boolean; user_id?: string; error?: string };
      if (!res.ok) { toast.error(res.error || "Failed to create user"); setSubmitting(false); return; }
      toast.success(`${selectedRole.charAt(0).toUpperCase() + selectedRole.slice(1)} created successfully`);
      navigate("/employees");
    } catch (err: any) { toast.error(err.message || "Unexpected error"); }
    finally { setSubmitting(false); }
  };

  const roleLabel = selectedRole.charAt(0).toUpperCase() + selectedRole.slice(1);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft className="h-4 w-4" /></Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Add New {roleLabel}</h1>
          <p className="text-muted-foreground mt-1">Fill in the details for the new {roleLabel.toLowerCase()} account</p>
        </div>
      </div>

      <Card className="p-6">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField control={form.control} name="full_name" render={({ field }) => (
                <FormItem><FormLabel>Full Name <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} placeholder="John Doe" /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="email" render={({ field }) => (
                <FormItem><FormLabel>Email Address <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} type="email" placeholder="john@company.com" /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="phone" render={({ field }) => (
                <FormItem><FormLabel>Phone Number</FormLabel><FormControl><Input {...field} placeholder="03001234567" /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="designation" render={({ field }) => (
                <FormItem><FormLabel>Designation <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} placeholder="Software Engineer" /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="department" render={({ field }) => (
                <FormItem><FormLabel>Department <span className="text-destructive">*</span></FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger></FormControl>
                    <SelectContent>{DEPARTMENTS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                  </Select><FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="join_date" render={({ field }) => (
                <FormItem><FormLabel>Join Date <span className="text-destructive">*</span></FormLabel><FormControl><Input {...field} type="date" max={new Date().toISOString().split("T")[0]} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="employment_type" render={({ field }) => (
                <FormItem><FormLabel>Employment Type <span className="text-destructive">*</span></FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select type"><span className="capitalize">{field.value}</span></SelectValue></SelectTrigger></FormControl>
                    <SelectContent>{EMP_TYPES.map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}</SelectContent>
                  </Select><FormMessage />
                </FormItem>
              )} />
              {/* Role is pre-set but shown as read-only */}
              <FormField control={form.control} name="role" render={({ field }) => (
                <FormItem><FormLabel>Role <span className="text-destructive">*</span></FormLabel>
                  <FormControl>
                    <Input {...field} readOnly className="bg-muted cursor-not-allowed capitalize" value={field.value} />
                  </FormControl><FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="shift_start" render={({ field }) => (
                <FormItem>
                  <FormLabel>Shift Start</FormLabel>
                  <FormControl><Input {...field} type="time" /></FormControl>
                  {field.value && <p className="text-xs text-muted-foreground">Displayed as {formatTime12h(field.value)}</p>}
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="shift_end" render={({ field }) => (
                <FormItem>
                  <FormLabel>Shift End</FormLabel>
                  <FormControl><Input {...field} type="time" /></FormControl>
                  {field.value && <p className="text-xs text-muted-foreground">Displayed as {formatTime12h(field.value)}</p>}
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="reminder_offset_minutes" render={({ field }) => (
                <FormItem><FormLabel>Reminder Offset</FormLabel>
                  <Select onValueChange={(v) => field.onChange(Number(v))} value={String(field.value || "")}><FormControl><SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger></FormControl>
                    <SelectContent>{REMINDER_OPTIONS.map((m) => <SelectItem key={m} value={String(m)}>{m} minutes</SelectItem>)}</SelectContent>
                  </Select><FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="password" render={({ field }) => (
                <FormItem>
                  <FormLabel>Password <span className="text-destructive">*</span></FormLabel>
                  <FormControl>
                    <PasswordInput {...field} placeholder="Min 8 characters" showStrength />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <div className="md:col-span-2">
                <WorkingDaysSelector
                  workingDaysCount={form.watch("working_days")}
                  selectedDays={form.watch("working_days_of_week")}
                  onCountChange={(count) => {
                    form.setValue("working_days", count, { shouldDirty: true, shouldValidate: true });
                    form.trigger("working_days_of_week");
                  }}
                  onSelectedDaysChange={(days) => {
                    form.setValue("working_days_of_week", days, { shouldDirty: true, shouldValidate: true });
                  }}
                  required
                  countError={form.formState.errors.working_days?.message}
                  daysError={form.formState.errors.working_days_of_week?.message}
                />
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={onBack}>Back</Button>
              <Button type="submit" disabled={submitting} className="rounded-button">
                {submitting ? "Creating…" : `Create ${roleLabel}`}
              </Button>
            </div>
          </form>
        </Form>
      </Card>
    </div>
  );
}

// ─── Step 2B: Client Form ──────────────────────────────────────────────────────
function ClientForm({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [submitting, setSubmitting] = useState(false);

  const { data: projects = [] } = useQuery({
    queryKey: ["projects-list-for-client"],
    queryFn: async () => {
      const { data } = await supabase
        .from("projects")
        .select("id, name")
        .in("status", ["active", "on_hold"])
        .order("name");
      return data || [];
    },
  });

  const form = useForm<ClientFormData>({
    resolver: zodResolver(clientSchema),
    defaultValues: { full_name: "", email: "", password: "", project_ids: [] },
  });

  const onSubmit = async (data: ClientFormData) => {
    setSubmitting(true);
    try {
      const payload = {
        full_name: data.full_name,
        email: data.email,
        password: data.password,
        designation: "Client",
        role: "client",
        department: "Other",
        employment_type: "contract",
        join_date: new Date().toISOString().split("T")[0],
      };

      const { data: result, error } = await supabase.functions.invoke("invite-user", { body: { ...payload, app_url: window.location.origin } });
      if (error) { toast.error(error.message || "Failed to create client"); setSubmitting(false); return; }
      const res = result as { ok?: boolean; user_id?: string; error?: string };
      if (!res.ok) { toast.error(res.error || "Failed to create client"); setSubmitting(false); return; }

      // Process all selected projects
      const selectedProjectIds = data.project_ids || [];
      if (selectedProjectIds.length > 0 && res.user_id) {
        for (const projectId of selectedProjectIds) {
          let roleId: string | null = null;
          const { data: existingRole } = await supabase
            .from("project_roles")
            .select("id")
            .eq("project_id", projectId)
            .eq("name", "Client")
            .maybeSingle();

          if (existingRole) {
            roleId = existingRole.id;
          } else {
            const { data: newRole } = await supabase
              .from("project_roles")
              .insert({ project_id: projectId, name: "Client" })
              .select("id")
              .single();
            roleId = newRole?.id || null;
          }

          await supabase.from("project_members").insert({
            project_id: projectId,
            user_id: res.user_id,
            project_role_id: roleId,
          });

          await supabase.from("audit_logs").insert({
            actor_id: profile?.id,
            action: "project.member_added",
            target_entity: "project_members",
            target_id: projectId,
            metadata: { user_id: res.user_id, via: "client_creation" },
          });
        }
      }

      toast.success("Client created successfully. A welcome email with password setup link has been sent.");
      navigate("/employees?tab=client-members");
    } catch (err: any) { toast.error(err.message || "Unexpected error"); }
    finally { setSubmitting(false); }
  };

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft className="h-4 w-4" /></Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Add New Client</h1>
          <p className="text-muted-foreground mt-1">Create a client portal account</p>
        </div>
      </div>

      <Card className="p-6">
        <div className="mb-6 p-4 rounded-lg bg-muted border border-border text-sm text-foreground">
          <p className="font-semibold mb-1 flex items-center gap-1.5">
            <Mail className="w-4 h-4 text-primary" /> Welcome Email
          </p>
          <p className="text-muted-foreground">The client will automatically receive a branded welcome email with a link to set their password and access the portal.</p>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <FormField control={form.control} name="full_name" render={({ field }) => (
              <FormItem>
                <FormLabel>Full Name <span className="text-destructive">*</span></FormLabel>
                <FormControl><Input {...field} placeholder="e.g. Ahmed Khan" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="email" render={({ field }) => (
              <FormItem>
                <FormLabel>Email Address <span className="text-destructive">*</span></FormLabel>
                <FormControl><Input {...field} type="email" placeholder="client@company.com" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="password" render={({ field }) => (
              <FormItem>
                <FormLabel>Password <span className="text-destructive">*</span></FormLabel>
                <FormControl>
                  <PasswordInput {...field} placeholder="Min 8 characters" showStrength />
                </FormControl>
                <p className="text-xs text-muted-foreground">The client will be prompted to change this via the welcome email link.</p>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="project_ids" render={({ field }) => (
              <FormItem>
                <MultiProjectSelector
                  projects={projects}
                  selectedIds={field.value || []}
                  onChange={field.onChange}
                />
                <FormMessage />
              </FormItem>
            )} />

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={onBack}>Back</Button>
              <Button type="submit" disabled={submitting} className="rounded-button">
                {submitting ? "Creating…" : "Create Client"}
              </Button>
            </div>
          </form>
        </Form>
      </Card>
    </div>
  );
}

// ─── Step 2C: Client Member Form ────────────────────────────────────────────────
function ClientMemberForm({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [submitting, setSubmitting] = useState(false);

  const { data: projects = [] } = useQuery({
    queryKey: ["projects-list-for-client-member"],
    queryFn: async () => {
      const { data } = await supabase
        .from("projects")
        .select("id, name")
        .in("status", ["active", "on_hold"])
        .order("name");
      return data || [];
    },
  });

  const form = useForm<ClientFormData>({
    resolver: zodResolver(clientSchema),
    defaultValues: { full_name: "", email: "", password: "", project_ids: [] },
  });

  const onSubmit = async (data: ClientFormData) => {
    setSubmitting(true);
    try {
      const payload = {
        full_name: data.full_name,
        email: data.email,
        password: data.password,
        designation: "Client Member",
        role: "client member",
        department: "Other",
        employment_type: "contract",
        join_date: new Date().toISOString().split("T")[0],
      };

      const { data: result, error } = await supabase.functions.invoke("invite-user", { body: { ...payload, app_url: window.location.origin } });
      if (error) { toast.error(error.message || "Failed to create client member"); setSubmitting(false); return; }
      const res = result as { ok?: boolean; user_id?: string; error?: string };
      if (!res.ok) { toast.error(res.error || "Failed to create client member"); setSubmitting(false); return; }

      // Process all selected projects
      const selectedProjectIds = data.project_ids || [];
      if (selectedProjectIds.length > 0 && res.user_id) {
        for (const projectId of selectedProjectIds) {
          let roleId: string | null = null;
          const { data: existingRole } = await supabase
            .from("project_roles")
            .select("id")
            .eq("project_id", projectId)
            .eq("name", "Client")
            .maybeSingle();

          if (existingRole) {
            roleId = existingRole.id;
          } else {
            const { data: newRole } = await supabase
              .from("project_roles")
              .insert({ project_id: projectId, name: "Client" })
              .select("id")
              .single();
            roleId = newRole?.id || null;
          }

          await supabase.from("project_members").insert({
            project_id: projectId,
            user_id: res.user_id,
            project_role_id: roleId,
          });

          await supabase.from("audit_logs").insert({
            actor_id: profile?.id,
            action: "project.member_added",
            target_entity: "project_members",
            target_id: projectId,
            metadata: { user_id: res.user_id, via: "client_member_creation" },
          });
        }
      }

      toast.success("Client Member created successfully. A welcome email with password setup link has been sent.");
      navigate("/employees?tab=client-members");
    } catch (err: any) { toast.error(err.message || "Unexpected error"); }
    finally { setSubmitting(false); }
  };

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft className="h-4 w-4" /></Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Add New Client Member</h1>
          <p className="text-muted-foreground mt-1">Create an account for a member of the client's team</p>
        </div>
      </div>

      <Card className="p-6">
        <div className="mb-6 p-4 rounded-lg bg-muted border border-border text-sm text-foreground">
          <p className="font-semibold mb-1 flex items-center gap-1.5">
            <Mail className="w-4 h-4 text-primary" /> Welcome Email
          </p>
          <p className="text-muted-foreground">The client member will automatically receive a branded welcome email with a link to set their password and access the portal.</p>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <FormField control={form.control} name="full_name" render={({ field }) => (
              <FormItem>
                <FormLabel>Full Name <span className="text-destructive">*</span></FormLabel>
                <FormControl><Input {...field} placeholder="e.g. Sara Ahmed" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="email" render={({ field }) => (
              <FormItem>
                <FormLabel>Email Address <span className="text-destructive">*</span></FormLabel>
                <FormControl><Input {...field} type="email" placeholder="member@client-company.com" /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="password" render={({ field }) => (
              <FormItem>
                <FormLabel>Password <span className="text-destructive">*</span></FormLabel>
                <FormControl>
                  <PasswordInput {...field} placeholder="Min 8 characters" showStrength />
                </FormControl>
                <p className="text-xs text-muted-foreground">The client member will be prompted to change this via the welcome email link.</p>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="project_ids" render={({ field }) => (
              <FormItem>
                <MultiProjectSelector
                  projects={projects}
                  selectedIds={field.value || []}
                  onChange={field.onChange}
                />
                <FormMessage />
              </FormItem>
            )} />

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={onBack}>Back</Button>
              <Button type="submit" disabled={submitting} className="rounded-button">
                {submitting ? "Creating…" : "Create Client Member"}
              </Button>
            </div>
          </form>
        </Form>
      </Card>
    </div>
  );
}

// ─── Main Page: Orchestrates the 2-step flow ───────────────────────────────────
export default function EmployeeNewPage() {
  const navigate = useNavigate();
  const [selectedRole, setSelectedRole] = useState<RoleType | null>(null);

  const handleBack = () => setSelectedRole(null);

  // Step 1: No role selected — show the role picker
  if (!selectedRole) {
    return (
      <div className="space-y-6">
        <Button variant="ghost" size="icon" onClick={() => { if (window.history.length > 1) navigate(-1); else navigate("/employees"); }}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <RolePicker onSelect={setSelectedRole} />
      </div>
    );
  }

  // Step 2B: Client selected
  if (selectedRole === "client") {
    return <ClientForm onBack={handleBack} />;
  }

  // Step 2C: Client Member selected
  if (selectedRole === "client member") {
    return <ClientMemberForm onBack={handleBack} />;
  }

  // Step 2A: Admin / Manager / Employee
  return <StaffForm selectedRole={selectedRole} onBack={handleBack} />;
}
