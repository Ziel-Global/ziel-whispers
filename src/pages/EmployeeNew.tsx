import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { TFunction } from "i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LocalizedInput } from "@/components/ui/localized-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Card } from "@/components/ui/card";
import { PasswordInput } from "@/components/ui/password-input";
import { formatTime12h } from "@/hooks/useWorkSettings";
import { EMP_TYPES, REMINDER_OPTIONS, type AppRole } from "@/lib/constants";
import { useDepartments } from "@/hooks/useDepartments";
import { WorkingDaysSelector } from "@/components/employee/WorkingDaysSelector";
import { DEFAULT_WORKING_DAYS_COUNT, DEFAULT_WORKING_DAYS_OF_WEEK } from "@/lib/workingDays";
import { AlertCircle, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatNumber, toArabicDigits, toWesternDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import {
  buildTranslationsPayload,
  validateLocalizedField,
} from "@/lib/localizedContent";

type PrimaryRole = "employee" | "manager" | "admin" | "client member";
type ManagerSubRole = "hr_manager" | "project_manager";

const PRIMARY_ROLE_IDS: PrimaryRole[] = ["employee", "manager", "admin", "client member"];
const MANAGER_SUB_ROLE_IDS: ManagerSubRole[] = ["hr_manager", "project_manager"];

function buildCreateUserSchema(t: TFunction<"employees">) {
  return z
    .object({
      role: z.string().min(1, t("create.validation.roleRequired")),
      full_name: z
        .string()
        .min(3, t("create.validation.nameLength"))
        .max(60, t("create.validation.nameLength"))
        .regex(/^[\p{L}\s.'-]+$/u, t("create.validation.nameLetters")),
      email: z
        .string()
        .email(t("create.validation.emailInvalid"))
        .refine((v) => !/\s/.test(v), t("create.validation.noSpaces")),
      password: z
        .string()
        .min(8, t("create.validation.minPassword"))
        .regex(/[0-9]/, t("create.validation.needNumber"))
        .regex(/[^a-zA-Z0-9]/, t("create.validation.needSpecial")),
      phone: z.string().optional(),
      designation: z.string().optional(),
      department: z.string().optional(),
      join_date: z.string().optional(),
      employment_type: z.string().optional(),
      shift_start: z.string().optional(),
      shift_end: z.string().optional(),
      reminder_offset_minutes: z.number().optional(),
      working_days: z.number().optional(),
      working_days_of_week: z.array(z.number().int().min(0).max(6)).optional(),
      project_ids: z.array(z.string()).optional(),
    })
    .superRefine((data, ctx) => {
      if (data.role === "client member") return;

      if (data.phone && !/^03\d{9}$/.test(toWesternDigits(data.phone))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["phone"],
          message: t("create.validation.invalidPhone"),
        });
      }
      if (!data.designation || !data.designation.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["designation"],
          message: t("create.validation.designationRequired"),
        });
      } else if (data.designation.length > 100) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["designation"],
          message: t("create.validation.designationMax"),
        });
      }
      if (!data.department) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["department"],
          message: t("create.validation.departmentRequired"),
        });
      }
      if (!data.join_date) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["join_date"],
          message: t("create.validation.joinDateRequired"),
        });
      } else if (new Date(data.join_date) > new Date()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["join_date"],
          message: t("create.validation.futureDate"),
        });
      }
      if (!data.employment_type) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["employment_type"],
          message: t("create.validation.empTypeRequired"),
        });
      }
      if (!data.shift_start) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shift_start"],
          message: t("create.validation.shiftStartRequired"),
        });
      }
      if (!data.shift_end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shift_end"],
          message: t("create.validation.shiftEndRequired"),
        });
      }
      if (!data.reminder_offset_minutes || data.reminder_offset_minutes < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["reminder_offset_minutes"],
          message: t("create.validation.reminderRequired"),
        });
      }
      if (!data.working_days || data.working_days < 1 || data.working_days > 7) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["working_days"],
          message: t("create.validation.workingDaysRequired"),
        });
      }
      if (!data.working_days_of_week || new Set(data.working_days_of_week).size !== data.working_days) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["working_days_of_week"],
          message: "Number of selected working days must match the chosen working days count",
        });
      }
    });
}

type CreateUserFormData = z.infer<ReturnType<typeof buildCreateUserSchema>>;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "--";
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

// ─── Multi-Project Selector (Client Member) ──────────────────────────────────
function MultiProjectSelector({
  projects,
  selectedIds,
  onChange,
}: {
  projects: { id: string; name: string }[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const { t } = useTranslation("employees");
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
        <label className="text-sm font-medium text-foreground">
          {t("create.assignToProjects")}{" "}
          <span className="text-xs font-normal text-muted-foreground">{t("create.optional")}</span>
        </label>
        {projects.length > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={selectAll}
              className="text-primary hover:underline font-medium"
            >
              {t("create.selectAll")}
            </button>
            <span className="text-border">|</span>
            <button
              type="button"
              onClick={deselectAll}
              className="text-muted-foreground hover:text-foreground hover:underline"
            >
              {t("create.clear")}
            </button>
          </div>
        )}
      </div>

      <div className="border border-border rounded-lg p-2.5 max-h-48 overflow-y-auto space-y-1 bg-background">
        {projects.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3 text-center">
            {t("create.noActiveProjects")}
          </p>
        ) : (
          projects.map((p) => {
            const isSelected = selectedIds.includes(p.id);
            return (
              <label
                key={p.id}
                className={cn(
                  "flex items-center gap-2.5 px-2.5 py-2 rounded-md cursor-pointer transition-colors text-sm",
                  isSelected
                    ? "bg-primary/10 text-primary font-medium"
                    : "hover:bg-muted/60 text-foreground"
                )}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleProject(p.id)}
                  className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                />
                <span className="truncate">{p.name}</span>
              </label>
            );
          })
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {selectedIds.length === 0
          ? t("create.noProjectsSelected")
          : t(selectedIds.length > 1 ? "create.assignedProjectsCountPlural" : "create.assignedProjectsCount", {
              count: formatNumber(selectedIds.length) as any,
            })}
      </p>
    </div>
  );
}

// ─── Main Create User Page ────────────────────────────────────────────────────
/** With `onClose` the form sits in the admin slider instead of being a page. */
export default function EmployeeNewPage({ onClose }: { onClose?: () => void }) {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { language } = useLanguage();
  const features = useTenantFeatures();
  const { t } = useTranslation("employees");

  const [primaryRole, setPrimaryRole] = useState<PrimaryRole>("employee");
  const [managerType, setManagerType] = useState<ManagerSubRole>("hr_manager");
  const [fullNameTranslated, setFullNameTranslated] = useState("");
  const [designationTranslated, setDesignationTranslated] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const schema = useMemo(() => buildCreateUserSchema(t), [t]);

  const roleOptions = useMemo(
    () =>
      PRIMARY_ROLE_IDS.filter((id) => features.clients || id !== "client member").map((id) => ({
        id,
        label: t(`create.roles.${id}.label` as any),
        description: t(`create.roles.${id}.desc` as any),
      })),
    [features.clients, t]
  );

  const managerSubRoles = useMemo(
    () =>
      MANAGER_SUB_ROLE_IDS.map((id) => ({
        id,
        label: t(`create.managerSubRoles.${id}.label` as any),
        shortLabel: t(`create.managerSubRoles.${id}.short` as any),
        description: t(`create.managerSubRoles.${id}.desc` as any),
      })),
    [t]
  );

  const availableRoles = roleOptions;

  const effectiveRole: AppRole =
    primaryRole === "manager" ? managerType : primaryRole;
  const isClientMember = primaryRole === "client member";
  const isAdmin = profile?.role === "admin";

  const {
    departmentNames,
    getDepartmentLabel,
    hasDepartments,
    isLoading: loadingDepartments,
  } = useDepartments();

  const missingDepartmentsForRole =
    !isClientMember && !loadingDepartments && !hasDepartments;

  const { data: settings } = useQuery({
    queryKey: ["system-settings-defaults-new-emp"],
    queryFn: async () => {
      const { data } = await supabase
        .from("system_settings")
        .select("key, value")
        .in("key", [
          "default_shift_start",
          "default_shift_end",
          "reminder_offset_minutes",
        ]);
      const map: Record<string, string> = {};
      (data || []).forEach((s) => {
        map[s.key] = s.value;
      });
      return map;
    },
  });

  const { data: projects = [] } = useQuery({
    queryKey: ["projects-list-for-client-member"],
    enabled: features.clients,
    queryFn: async () => {
      const { data } = await supabase
        .from("projects")
        .select("id, name")
        .in("status", ["active", "on_hold"])
        .order("name");
      return data || [];
    },
  });

  const defaultShiftStart = settings?.default_shift_start ?? "";
  const defaultShiftEnd = settings?.default_shift_end ?? "";
  const defaultReminder = Number(settings?.reminder_offset_minutes ?? 0);

  const form = useForm<CreateUserFormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      role: "employee",
      full_name: "",
      email: "",
      password: "",
      phone: "",
      designation: "",
      department: "",
      join_date: "",
      employment_type: "",
      shift_start: "",
      shift_end: "",
      reminder_offset_minutes: 0,
      working_days: DEFAULT_WORKING_DAYS_COUNT,
      working_days_of_week: [...DEFAULT_WORKING_DAYS_OF_WEEK],
      project_ids: [],
    },
  });

  // Sync effective role into form state & clear irrelevant field errors
  useEffect(() => {
    form.setValue("role", effectiveRole);
    form.clearErrors([
      "phone",
      "designation",
      "department",
      "join_date",
      "employment_type",
      "shift_start",
      "shift_end",
      "reminder_offset_minutes",
      "working_days",
      "working_days_of_week",
      "project_ids",
    ]);
  }, [effectiveRole, form]);

  // Populate shift & reminder defaults from system_settings
  useEffect(() => {
    if (settings) {
      if (defaultShiftStart && !form.getValues("shift_start")) {
        form.setValue("shift_start", defaultShiftStart);
      }
      if (defaultShiftEnd && !form.getValues("shift_end")) {
        form.setValue("shift_end", defaultShiftEnd);
      }
      if (defaultReminder && !form.getValues("reminder_offset_minutes")) {
        form.setValue("reminder_offset_minutes", defaultReminder);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const watchedName = form.watch("full_name");
  const watchedEmail = form.watch("email");
  const watchedDepartment = form.watch("department");
  const watchedProjectIds = form.watch("project_ids") || [];

  const activeRoleOption =
    availableRoles.find((r) => r.id === primaryRole) || availableRoles[0];
  const activeManagerOption =
    managerSubRoles.find((m) => m.id === managerType) || managerSubRoles[0];

  const previewRoleLabel =
    primaryRole === "manager"
      ? activeManagerOption.shortLabel
      : activeRoleOption.label;

  const handleCancel = () => {
    if (onClose) return onClose();
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/employees");
    }
  };

  const onSubmit = async (data: CreateUserFormData) => {
    const fullNameValidation = validateLocalizedField(
      data.full_name,
      fullNameTranslated,
      language,
      {
        required: true,
        fieldLabel: t("create.fullName"),
      }
    );
    if (!fullNameValidation.valid) {
      toast.error(fullNameValidation.error);
      return;
    }

    if (data.role === "client member") {
      setSubmitting(true);
      try {
        const clientTranslations = buildTranslationsPayload(null, language, {
          full_name: fullNameTranslated,
        });
        const payload = {
          full_name: data.full_name,
          email: data.email,
          password: data.password,
          designation: "Client Member",
          role: "client member",
          department: "Other",
          employment_type: "contract",
          join_date: new Date().toISOString().split("T")[0],
          translations: clientTranslations,
        };

        const { data: result, error } = await supabase.functions.invoke(
          "invite-user",
          {
            body: { ...payload, app_url: window.location.origin },
          }
        );
        if (error) {
          toast.error(translateError(error) || t("create.toasts.failedCreateClient"));
          return;
        }
        const res = result as { ok?: boolean; user_id?: string; error?: string };
        if (!res.ok) {
          toast.error(translateError(res.error) || t("create.toasts.failedCreateClient"));
          return;
        }
        if (res.user_id && Object.keys(clientTranslations).length > 0) {
          await supabase
            .from("users")
            .update({ translations: clientTranslations } as any)
            .eq("id", res.user_id);
        }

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

        toast.success(t("create.toasts.clientCreated"));
        if (onClose) onClose();
        else navigate("/employees?tab=client-members");
      } catch (err: any) {
        toast.error(translateError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Staff creation (Employee / HR Manager / Project Manager / Admin)
    const designationValidation = validateLocalizedField(
      data.designation,
      designationTranslated,
      language,
      {
        required: true,
        fieldLabel: t("create.designation"),
      }
    );
    if (!designationValidation.valid) {
      toast.error(designationValidation.error || t("create.validation.designationRequired"));
      return;
    }

    if (!hasDepartments) {
      toast.error(
        isAdmin ? t("create.missingDeptsAdmin") : t("create.missingDeptsNonAdmin")
      );
      return;
    }

    if (!data.department || !departmentNames.includes(data.department)) {
      toast.error(t("create.toasts.selectValidDept"));
      return;
    }

    if (!defaultShiftStart || !defaultShiftEnd || !defaultReminder) {
      toast.error(t("create.toasts.missingSettings"));
      return;
    }

    setSubmitting(true);
    try {
      const translations = buildTranslationsPayload(null, language, {
        full_name: fullNameTranslated,
        designation: designationTranslated,
      });
      const { project_ids: _unused, ...staffPayload } = data;
      const { data: result, error } = await supabase.functions.invoke(
        "invite-user",
        {
          body: {
            ...staffPayload,
            phone: staffPayload.phone ? toWesternDigits(staffPayload.phone) : staffPayload.phone,
            translations,
            app_url: window.location.origin,
          },
        }
      );
      if (error) {
        toast.error(translateError(error) || t("create.toasts.failedCreateUser"));
        return;
      }
      const res = result as { ok?: boolean; user_id?: string; error?: string };
      if (!res.ok) {
        toast.error(translateError(res.error) || t("create.toasts.failedCreateUser"));
        return;
      }
      if (res.user_id && Object.keys(translations).length > 0) {
        await supabase
          .from("users")
          .update({ translations } as any)
          .eq("id", res.user_id);
      }
      toast.success(t("create.toasts.userCreated", { role: previewRoleLabel }));
      if (onClose) onClose();
      else navigate("/employees");
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const today = new Date().toISOString().split("T")[0];

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        noValidate
        autoComplete="off"
        className="flex flex-col min-h-[calc(100vh-5rem)]"
      >
        <div className="w-full max-w-5xl mx-auto flex-1 space-y-5 pb-8">
          {/* Breadcrumb & Heading */}
          <div className={onClose ? "hidden" : "space-y-2"}>
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-2 text-xs text-muted-foreground"
            >
              <button
                type="button"
                onClick={() => navigate("/employees")}
                className="font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                {t("create.breadcrumbUsers")}
              </button>
              <span aria-hidden="true">/</span>
              <span aria-current="page" className="text-foreground font-medium">
                {t("create.title")}
              </span>
            </nav>

            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {t("create.title")}
              </h1>
              <p className="text-sm text-muted-foreground mt-1">
                {t("create.subtitle")}
              </p>
            </div>
          </div>

          {/* Missing Departments Guard Banner (internal roles only) */}
          {missingDepartmentsForRole && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-amber-950">
                    {t("create.missingDeptsTitle")}
                  </p>
                  <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                    {isAdmin ? t("create.missingDeptsAdmin") : t("create.missingDeptsNonAdmin")}
                  </p>
                </div>
              </div>
              {isAdmin && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => navigate("/settings?tab=global")}
                  className="bg-[#EB5A1E] hover:bg-[#C64715] text-white shrink-0"
                >
                  {t("create.goToGlobalSettings")}
                  <ArrowRight className="h-3.5 w-3.5 ms-1.5 rtl-flip" />
                </Button>
              )}
            </div>
          )}

          {/* Full-width User Role Card */}
          <Card className="p-5 sm:p-6">
            <fieldset className="space-y-3" aria-describedby="cu-role-note">
              <legend className="text-sm font-semibold text-foreground">
                {t("create.userRole")} <span className="text-destructive">*</span>
              </legend>

              <div
                className={cn(
                  "grid grid-cols-1 sm:grid-cols-2 gap-2.5",
                  !onClose && (availableRoles.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")
                )}
              >
                {availableRoles.map((option) => {
                  const selected = primaryRole === option.id;
                  return (
                    <label
                      key={option.id}
                      className={cn(
                        "relative flex items-center justify-between gap-3 h-12 px-3.5 rounded-lg border cursor-pointer transition-colors select-none text-sm",
                        selected
                          ? "border-primary bg-primary/[0.06] text-primary font-semibold"
                          : "border-border bg-card text-foreground font-medium hover:border-primary/40 hover:bg-muted/40"
                      )}
                    >
                      <input
                        type="radio"
                        name="primaryRole"
                        value={option.id}
                        checked={selected}
                        onChange={() => setPrimaryRole(option.id)}
                        className="sr-only"
                      />
                      <span className="truncate">{option.label}</span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "h-4 w-4 rounded-full shrink-0 transition-all",
                          selected
                            ? "border-[4.5px] border-primary bg-background"
                            : "border border-muted-foreground/50 bg-transparent"
                        )}
                      />
                    </label>
                  );
                })}
              </div>

              <p
                id="cu-role-note"
                aria-live="polite"
                className="text-xs text-muted-foreground"
              >
                {activeRoleOption.description}
              </p>

              {/* Manager Type sub-selection */}
              {primaryRole === "manager" && (
                <div className="pt-4 mt-2 border-t border-border/70 space-y-2.5">
                  <div className="text-xs font-semibold text-foreground">
                    {t("create.managerType")} <span className="text-destructive">*</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {managerSubRoles.map((sub) => {
                      const selected = managerType === sub.id;
                      return (
                        <label
                          key={sub.id}
                          className={cn(
                            "flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border cursor-pointer transition-colors select-none text-sm",
                            selected
                              ? "border-primary bg-primary/[0.06] text-primary font-semibold"
                              : "border-border bg-card text-foreground font-medium hover:border-primary/40 hover:bg-muted/40"
                          )}
                        >
                          <input
                            type="radio"
                            name="managerType"
                            value={sub.id}
                            checked={selected}
                            onChange={() => setManagerType(sub.id)}
                            className="sr-only"
                          />
                          <span className="truncate">{sub.label}</span>
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-3.5 w-3.5 rounded-full shrink-0 transition-all",
                              selected
                                ? "border-[4px] border-primary bg-background"
                                : "border border-muted-foreground/50 bg-transparent"
                            )}
                          />
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {activeManagerOption.description}
                  </p>
                </div>
              )}
            </fieldset>
          </Card>

          {/* Main 2-Column Grid */}
          <div className={cn("grid grid-cols-1 gap-4 items-start", !onClose && "lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]")}>
            {/* Primary Column: Details Cards */}
            <div className="space-y-4 min-w-0">
              {/* Personal Details */}
              <Card className="p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    {t("create.personalDetails")}
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="full_name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t("create.fullName")} <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <LocalizedInput
                            value={field.value}
                            onChange={field.onChange}
                            translatedValue={fullNameTranslated}
                            onTranslatedChange={setFullNameTranslated}
                            placeholder={
                              isClientMember ? t("create.fullNamePlaceholderClient") : t("create.fullNamePlaceholderStaff")
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t("create.emailAddress")} <span className="text-destructive">*</span>
                        </FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type="email"
                            placeholder={
                              isClientMember
                                ? t("create.emailPlaceholderClient")
                                : t("create.emailPlaceholderStaff")
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {!isClientMember && (
                    <FormField
                      control={form.control}
                      name="phone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>
                            {t("create.phoneNumber")}{" "}
                            <span className="text-xs font-normal text-muted-foreground">
                              {t("create.optional")}
                            </span>
                          </FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              type="tel"
                              placeholder={t("create.phonePlaceholder")}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>
              </Card>

              {/* Client Member: Project Assignment OR Staff: Employment Details */}
              {isClientMember ? (
                <Card className="p-5 sm:p-6 space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      {t("create.projectAssignment")}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t("create.projectAssignmentSub")}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-lg bg-muted/60 border border-border text-xs text-muted-foreground space-y-1">
                    <p className="font-semibold text-foreground">{t("create.welcomeEmailTitle")}</p>
                    <p>{t("create.welcomeEmailDesc")}</p>
                  </div>

                  <FormField
                    control={form.control}
                    name="project_ids"
                    render={({ field }) => (
                      <FormItem>
                        <MultiProjectSelector
                          projects={projects}
                          selectedIds={field.value || []}
                          onChange={field.onChange}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </Card>
              ) : (
                <>
                  {/* Employment Details */}
                  <Card className="p-5 sm:p-6 space-y-4">
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">
                        {t("create.employmentDetails")}
                      </h2>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="designation"
                        render={({ field }) => (
                          <FormItem className={language !== "en" ? "sm:col-span-2" : undefined}>
                            <FormLabel>
                              {t("create.designation")}{" "}
                              <span className="text-destructive">*</span>
                            </FormLabel>
                            <FormControl>
                              <LocalizedInput
                                value={field.value || ""}
                                onChange={field.onChange}
                                translatedValue={designationTranslated}
                                onTranslatedChange={setDesignationTranslated}
                                placeholder={t("create.designationPlaceholder")}
                                inline
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="department"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              {t("create.department")} <span className="text-destructive">*</span>
                            </FormLabel>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value || ""}
                              disabled={loadingDepartments || !hasDepartments}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue
                                    placeholder={
                                      loadingDepartments
                                        ? t("create.loadingDepartments")
                                        : hasDepartments
                                          ? t("create.selectDepartment")
                                          : t("create.noDepartmentsConfigured")
                                    }
                                  />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {departmentNames.map((d) => (
                                  <SelectItem key={d} value={d}>
                                    {getDepartmentLabel(d, language)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {missingDepartmentsForRole && (
                              <p className="text-xs text-amber-700 mt-1">
                                {isAdmin
                                  ? t("create.addDeptsFirstAdmin")
                                  : t("create.addDeptsFirstNonAdmin")}
                              </p>
                            )}
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="join_date"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              {t("create.joinDate")} <span className="text-destructive">*</span>
                            </FormLabel>
                            <FormControl>
                              <Input {...field} type="date" max={today} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="employment_type"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>
                              {t("create.employmentType")}{" "}
                              <span className="text-destructive">*</span>
                            </FormLabel>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value || ""}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder={t("create.selectEmpType")}>
                                    {field.value
                                      ? t(`list.empTypes.${field.value}` as any, { defaultValue: field.value })
                                      : null}
                                  </SelectValue>
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {EMP_TYPES.map((type) => (
                                  <SelectItem key={type} value={type}>
                                    {t(`list.empTypes.${type}` as any, { defaultValue: type })}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </Card>

                  {/* Work Schedule */}
                  <Card className="p-5 sm:p-6 space-y-4">
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">
                        {t("create.workSchedule")}
                      </h2>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {t("create.workScheduleSub")}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="shift_start"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t("create.shiftStart")}</FormLabel>
                            <FormControl>
                              <Input {...field} type="time" />
                            </FormControl>
                            {field.value && (
                              <p className="text-xs text-muted-foreground">
                                {t("create.displayedAs", { time: toArabicDigits(formatTime12h(field.value)) })}
                              </p>
                            )}
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="shift_end"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t("create.shiftEnd")}</FormLabel>
                            <FormControl>
                              <Input {...field} type="time" />
                            </FormControl>
                            {field.value && (
                              <p className="text-xs text-muted-foreground">
                                {t("create.displayedAs", { time: toArabicDigits(formatTime12h(field.value)) })}
                              </p>
                            )}
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <div className="sm:col-span-2">
                        <WorkingDaysSelector
                          workingDaysCount={form.watch("working_days") ?? DEFAULT_WORKING_DAYS_COUNT}
                          selectedDays={form.watch("working_days_of_week") || []}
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

                      <FormField
                        control={form.control}
                        name="reminder_offset_minutes"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t("create.reminderOffset")}</FormLabel>
                            <Select
                              onValueChange={(v) => field.onChange(Number(v))}
                              value={String(field.value || "")}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder={t("create.selectReminderOffset")} />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {REMINDER_OPTIONS.map((m) => (
                                  <SelectItem key={m} value={String(m)}>
                                    {t("create.minutes", { count: formatNumber(m) as any })}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </Card>
                </>
              )}
            </div>

            {/* Secondary Column: Sign-in Details + Account Preview */}
            <div className="space-y-4 min-w-0 lg:sticky lg:top-6">
              {/* Sign-in Details */}
              <Card className="p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    {t("create.signInDetails")}
                  </h2>
                </div>

                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {t("create.password")} <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <PasswordInput
                          {...field}
                          placeholder={t("create.passwordPlaceholder")}
                          autoComplete="new-password"
                          showStrength
                        />
                      </FormControl>
                      <p className="text-xs text-muted-foreground">
                        {isClientMember
                          ? t("create.passwordHintClient")
                          : t("create.passwordHintStaff")}
                      </p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </Card>

              {/* Live Account Preview */}
              <Card className="p-5 sm:p-6 space-y-4">
                <h2 className="text-sm font-semibold text-foreground">
                  {t("create.accountPreview")}
                </h2>

                <div className="flex items-center gap-3 pb-4 border-b border-border/70">
                  <div
                    aria-hidden="true"
                    className="h-10 w-10 rounded-lg bg-primary/10 text-primary font-semibold text-xs flex items-center justify-center shrink-0 tracking-wide"
                  >
                    {getInitials(watchedName || "")}
                  </div>
                  <div className="min-w-0">
                    <p
                      className="text-sm font-semibold text-foreground truncate"
                      title={
                        (language !== "en" && fullNameTranslated.trim()) ||
                        watchedName?.trim() ||
                        t("create.newUser")
                      }
                    >
                      {(language !== "en" && fullNameTranslated.trim()) ||
                        watchedName?.trim() ||
                        t("create.newUser")}
                    </p>
                    <p
                      className="text-xs text-muted-foreground truncate"
                      title={watchedEmail?.trim() || t("create.emailAddress")}
                    >
                      {watchedEmail?.trim() || t("create.emailAddress")}
                    </p>
                  </div>
                </div>

                <dl className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">{t("create.role")}</dt>
                    <dd className="font-semibold text-foreground text-end truncate">
                      {previewRoleLabel}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">
                      {isClientMember ? t("create.projects") : t("create.department")}
                    </dt>
                    <dd className="font-semibold text-foreground text-end truncate">
                      {isClientMember
                        ? watchedProjectIds.length > 0
                          ? t("create.selectedCount", { count: formatNumber(watchedProjectIds.length) as any })
                          : "—"
                        : watchedDepartment
                          ? getDepartmentLabel(watchedDepartment, language)
                          : "—"}
                    </dd>
                  </div>
                </dl>
              </Card>
            </div>
          </div>
        </div>

        {/* Sticky Bottom Footer Bar */}
        <div className="sticky bottom-0 z-10 mt-auto -mx-4 sm:-mx-6 px-4 sm:px-6 py-3.5 bg-background/95 backdrop-blur border-t border-border">
          <div className="w-full max-w-5xl mx-auto flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              <span className="text-destructive font-medium">*</span> {t("create.requiredFields")}
            </p>
            <div className="flex items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={handleCancel}
                disabled={submitting}
              >
                {t("create.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={submitting || missingDepartmentsForRole}
                className="rounded-button"
              >
                {submitting ? t("create.creating") : t("create.createUser")}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </Form>
  );
}