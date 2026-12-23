import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toSlug, hasRichContent, stripHtml } from "@/lib/utils";
import {
  buildTranslationsPayload,
  getLanguageMeta,
  getLocalizedText,
  validateLocalizedField,
} from "@/lib/localizedContent";
import { LocalizedInput } from "@/components/ui/localized-field";
import { translateError } from "@/lib/errorTranslator";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { tx } from "@/components/admin/kit";
import { Input } from "@/components/ui/input";
import { ClassicEditor } from "@/components/ui/classic-editor";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { ArrowLeft } from "lucide-react";

type FormValues = {
  name: string;
  description?: string;
  client_id: string;
  workflow_template_id: string;
  start_date: string;
  end_date?: string;
  baseline_end_date?: string;
  budget_hours?: string;
  billing_type: "t_and_m" | "fixed" | "retainer" | "internal";
  is_billable: boolean;
  document_link?: string;
};

/** With `onClose` the form sits in the admin slider instead of being a page. */
export default function ProjectNewPage({ onClose }: { onClose?: () => void }) {
  const { t } = useTranslation(["projects", "common"]);
  const { language } = useLanguage();
  const activeMeta = getLanguageMeta(language);
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [saving, setSaving] = useState(false);
  const [nameLoc, setNameLoc] = useState("");
  const [descriptionLoc, setDescriptionLoc] = useState("");

  const schema = useMemo(
    () =>
      z.object({
        name: z.string().min(1, t("projects:create.validation.nameRequired")).max(200),
        description: z.string().optional(),
        client_id: z.string().min(1, t("projects:create.validation.clientRequired")),
        workflow_template_id: z.string().min(1, t("projects:create.validation.templateRequired")),
        start_date: z.string().min(1, t("projects:create.validation.startDateRequired")),
        end_date: z.string().optional(),
        baseline_end_date: z.string().optional(),
        budget_hours: z.string().optional(),
        billing_type: z.enum(["t_and_m", "fixed", "retainer", "internal"]),
        is_billable: z.boolean(),
        document_link: z.string().url(t("projects:create.validation.validUrl")).optional().or(z.literal("")),
      }),
    [t]
  );

  const { data: clients = [] } = useQuery({
    queryKey: ["clients-active"],
    queryFn: async () => {
      const { data } = await supabase.from("clients").select("id, name, translations").eq("status", "active").order("name");
      return data || [];
    },
  });

  const { data: templates = [] } = useQuery({
    queryKey: ["workflow-templates-list"],
    queryFn: async () => {
      const { data } = await supabase.from("workflow_templates").select("id, name, translations").order("name");
      return data || [];
    },
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      description: "",
      client_id: "",
      workflow_template_id: "",
      start_date: new Date().toISOString().split("T")[0],
      end_date: "",
      baseline_end_date: "",
      budget_hours: "",
      billing_type: "t_and_m",
      is_billable: true,
      document_link: "",
    },
  });

  const onSubmit = async (data: FormValues) => {
    const nameCheck = validateLocalizedField(data.name, nameLoc, language, {
      required: true,
      fieldLabel: t("projects:create.name"),
    });
    if (!nameCheck.valid) {
      toast.error(nameCheck.error);
      return;
    }
    const descEn = hasRichContent(data.description || "") ? stripHtml(data.description || "") || "[media]" : "";
    const descLoc = hasRichContent(descriptionLoc) ? stripHtml(descriptionLoc) || "[media]" : "";
    const descCheck = validateLocalizedField(descEn, descLoc, language, {
      required: false,
      fieldLabel: t("projects:create.description"),
    });
    if (!descCheck.valid) {
      toast.error(descCheck.error);
      return;
    }

    setSaving(true);
    try {
      const budgetVal = data.budget_hours ? Number(data.budget_hours) : null;
      const translations = buildTranslationsPayload(null, language, {
        name: nameLoc,
        description: hasRichContent(descriptionLoc) ? descriptionLoc : "",
      });

      const { data: project, error } = await supabase
        .from("projects")
        .insert({
          name: data.name.trim(),
          description: hasRichContent(data.description || "") ? data.description : null,
          client_id: data.client_id,
          start_date: data.start_date,
          end_date: data.end_date || null,
          baseline_end_date: data.baseline_end_date || data.end_date || null,
          budget_hours: budgetVal !== null && !isNaN(budgetVal) ? budgetVal : null,
          billing_type: data.billing_type,
          is_billable: data.is_billable,
          document_link: data.document_link || null,
          workflow_template_id: data.workflow_template_id,
          created_by: profile?.id,
          translations,
        } as any)
        .select("id")
        .single();

      if (error) throw error;

      await supabase.from("audit_logs").insert({
        actor_id: profile?.id,
        action: "project.created",
        target_entity: "projects",
        target_id: project.id,
      });

      toast.success(t("projects:create.createdToast"));
      navigate(`/projects/${toSlug(data.name)}`);
    } catch (err: any) {
      toast.error(err?.message ? translateError(err) : t("projects:create.failedToast"));
    } finally {
      setSaving(false);
    }
  };

  // the slider has no numbered steps
  const sectionTitle = (text: string) => (onClose ? text.replace(/^[\d٠-٩]+[.\s]+/, "") : text);

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className={onClose ? "hidden" : "flex items-center gap-3"}>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            if (window.history.length > 1) navigate(-1);
            else navigate("/projects");
          }}
        >
          <ArrowLeft className="h-4 w-4 rtl-flip" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("projects:create.title")}</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t("projects:create.subtitle")}
          </p>
        </div>
      </div>

      <Card className="p-6 sm:p-8 border border-black/[0.08] dark:border-white/[0.08] rounded-xl shadow-sm bg-card">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-7">
            {/* 1. General Project Details */}
            <div className="space-y-4">
              <div className="pb-2 border-b">
                <h2 className="text-sm font-semibold text-foreground">{onClose ? tx("Project information") : t("projects:create.section1")}</h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem className={onClose ? "" : "md:col-span-2"}>
                      <FormLabel className="text-xs font-semibold">{t("projects:create.name")}</FormLabel>
                      <FormControl>
                        <LocalizedInput
                          value={field.value}
                          onChange={field.onChange}
                          translatedValue={nameLoc}
                          onTranslatedChange={setNameLoc}
                          placeholder={t("projects:create.namePlaceholder")}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="client_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold">{t("projects:create.client")}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || undefined}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t("projects:create.selectClient")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {clients.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {getLocalizedText(c.name, (c as any).translations, "name", language)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="workflow_template_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold">{t("projects:create.workflowTemplate")}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || undefined}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t("projects:create.selectTemplate")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {templates.map((tmpl) => (
                            <SelectItem key={tmpl.id} value={tmpl.id}>
                              {getLocalizedText(tmpl.name, (tmpl as any).translations, "name", language)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem className="md:col-span-2">
                      <FormLabel className="text-xs font-semibold">{t("projects:create.description")}</FormLabel>
                      <FormControl>
                        {language === "en" ? (
                          <ClassicEditor
                            value={field.value || ""}
                            onChange={field.onChange}
                            placeholder={t("projects:create.descriptionPlaceholder")}
                            variant="full"
                            rows={3}
                          />
                        ) : (
                          <div className="space-y-2.5">
                            <div className="space-y-1" dir="ltr">
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">EN</span>
                                <span className="text-[11px] text-muted-foreground">{t("common:localizedField.english")}</span>
                              </div>
                              <ClassicEditor
                                value={field.value || ""}
                                onChange={field.onChange}
                                placeholder={t("projects:create.descriptionPlaceholder")}
                                variant="full"
                                rows={3}
                              />
                            </div>
                            <div className="space-y-1" dir={activeMeta.dir}>
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{activeMeta.shortCode}</span>
                                <span className="text-[11px] text-muted-foreground">{activeMeta.nativeName}</span>
                              </div>
                              <ClassicEditor
                                value={descriptionLoc}
                                onChange={setDescriptionLoc}
                                placeholder={t("projects:create.descriptionPlaceholder")}
                                variant="full"
                                rows={3}
                              />
                            </div>
                          </div>
                        )}
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {/* 2. Timeline & Schedule Baseline */}
            <div className="space-y-4">
              <div className="pb-2 border-b">
                <h2 className="text-sm font-semibold text-foreground">{sectionTitle(t("projects:create.section2"))}</h2>
              </div>

              <div className={onClose ? "grid grid-cols-1 md:grid-cols-2 gap-4" : "grid grid-cols-1 md:grid-cols-3 gap-4"}>
                <FormField
                  control={form.control}
                  name="start_date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold">{t("projects:create.startDate")}</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="end_date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold">{t("projects:create.targetEndDate")}</FormLabel>
                      <FormControl>
                        <Input
                          type="date"
                          {...field}
                          onChange={(e) => {
                            field.onChange(e);
                            // Auto-populate baseline date if not manually edited
                            if (!form.getValues("baseline_end_date")) {
                              form.setValue("baseline_end_date", e.target.value);
                            }
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="baseline_end_date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold flex items-center justify-between">
                        <span>{t("projects:create.baselineDate")}</span>
                        <span className="text-[10px] text-muted-foreground font-normal">{t("projects:create.slippageRef")}</span>
                      </FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormDescription className="text-[10px]">
                        {t("projects:create.baselineHelp")}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {/* 3. Budget & Commercial Model */}
            <div className="space-y-4">
              <div className="pb-2 border-b">
                <h2 className="text-sm font-semibold text-foreground">{sectionTitle(t("projects:create.section3"))}</h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="billing_type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold">{t("projects:create.billingType")}</FormLabel>
                      <Select
                        onValueChange={(val: any) => {
                          field.onChange(val);
                          if (val === "internal") {
                            form.setValue("is_billable", false);
                          } else {
                            form.setValue("is_billable", true);
                          }
                        }}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t("projects:create.selectBillingType")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="t_and_m">{t("projects:create.billingTypes.t_and_m")}</SelectItem>
                          <SelectItem value="fixed">{t("projects:create.billingTypes.fixed")}</SelectItem>
                          <SelectItem value="retainer">{t("projects:create.billingTypes.retainer")}</SelectItem>
                          <SelectItem value="internal">{t("projects:create.billingTypes.internal")}</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="budget_hours"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold flex items-center justify-between">
                        <span>{t("projects:create.budgetHours")}</span>
                        <span className="text-[10px] text-muted-foreground font-normal">{t("projects:create.capacityCap")}</span>
                      </FormLabel>
                      <FormControl>
                        <Input type="number" min="0" step="1" placeholder={t("projects:create.budgetPlaceholder")} {...field} />
                      </FormControl>
                      <FormDescription className="text-[10px]">
                        {t("projects:create.budgetHelp")}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="is_billable"
                  render={({ field }) => (
                    <FormItem className="md:col-span-2 flex flex-row items-center justify-between rounded-lg border p-3 bg-muted/20">
                      <div className="space-y-0.5">
                        <FormLabel className="text-xs font-semibold">{t("projects:create.billableProject")}</FormLabel>
                        <FormDescription className="text-[11px]">
                          {t("projects:create.billableHelp")}
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {/* 4. External Documentation */}
            <div className="space-y-3 pt-1">
              <FormField
                control={form.control}
                name="document_link"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-semibold">
                      {t("projects:create.documentLink")}{" "}
                      <span className="text-muted-foreground font-normal">{t("projects:create.optional")}</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="https://drive.google.com/..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t">
              <Button
                type="button"
                variant="outline"
                onClick={onClose || (() => navigate("/projects"))}
                disabled={saving}
              >
                {t("common:cancel")}
              </Button>
              <Button type="submit" disabled={saving} className="font-semibold px-6">
                {saving ? t("projects:create.creating") : t("projects:create.createProject")}
              </Button>
            </div>
          </form>
        </Form>
      </Card>
    </div>
  );
}
