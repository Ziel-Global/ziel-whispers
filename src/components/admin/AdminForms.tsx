// Forms of the admin portal that open in the right-hand slider from any page. The address says which: ?form=user&fid=<id>.
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { AdminAddLogDialog } from "@/components/AdminAddLogDialog";
import { ClientMemberProfileForm } from "@/components/employee/ClientMemberProfileCard";
import { EmployeeProfileForm } from "@/components/employee/tabs/EmployeeProfileTab";
import { TaskModals } from "@/components/project/dialogs/TaskModals";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEmployeeProfileData } from "@/hooks/useEmployeeProfileData";
import { getPKTDateString } from "@/hooks/useWorkSettings";
import { createTask } from "@/lib/createTask";
import { translateError } from "@/lib/errorTranslator";
import { buildTranslationsPayload, validateLocalizedField } from "@/lib/localizedContent";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { hasRichContent } from "@/lib/utils";
import { getInitialStatus, isClientRole } from "@/lib/workflow";
import EmployeeNewPage from "@/pages/EmployeeNew";
import ProjectNewPage from "@/pages/ProjectNew";
import { loc, tx, useForms } from "./kit";
import { useProjectMetrics } from "./useAdminData";

type Close = { close: () => void };
const Side = ({ t, s, close, children }: Close & { t: string; s?: string; children: ReactNode }) => (
  <Dialog open onOpenChange={(o) => !o && close()}>
    <DialogContent className="z1-drawer" aria-describedby={undefined}>
      <DialogHeader><DialogTitle>{tx(t)}</DialogTitle>{s && <p className="text-xs text-muted-foreground">{tx(s)}</p>}</DialogHeader>
      {children}
    </DialogContent>
  </Dialog>
);

function EditUser({ id, close }: Close & { id: string }) {
  const d = useEmployeeProfileData(id, close), { t } = useTranslation(["employees", "common"]);
  const shared = { avatarUrl: d.avatarUrl, saving: d.saving, canEdit: d.canEdit, fullNameTranslated: d.fullNameTranslated, setFullNameTranslated: d.setFullNameTranslated, onCancel: close };
  return (
    <>
      <Side t={d.isClientMember ? "Edit client member" : "Edit employee"} s="Configure the employee profile and access." close={close}>
        {!d.employee ? <p className="py-6 text-sm text-muted-foreground">{d.employeeError ? t("employees:detail.failedToLoad") : tx("Loading...")}</p>
          : d.isClientMember ? <ClientMemberProfileForm {...shared} employee={d.employee} clientProjects={d.clientProjects} clientEditForm={d.clientEditForm} clientEditOnSubmit={d.clientEditOnSubmit} />
          : <EmployeeProfileForm {...shared} employee={d.employee} isOwnProfile={d.isOwnProfile} setAvatarFile={d.setAvatarFile} form={d.form} onSubmit={d.onSubmit} />}
      </Side>
      <Dialog open={d.emailWarningOpen} onOpenChange={d.setEmailWarningOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("employees:detail.emailWarning.title")}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{t("employees:detail.emailWarning.body", { from: d.employee?.email || "", to: d.pendingEmail || "" })}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => d.setEmailWarningOpen(false)}>{t("common:cancel")}</Button>
            <Button onClick={d.confirmEmailChange} disabled={d.saving}>{t("employees:detail.emailWarning.confirm")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const EMPTY = { taskTitle: "", taskTitleLoc: "", taskDescription: "", taskDescriptionLoc: "", taskPriority: "medium", taskAssignedTo: "", taskSprintId: "", taskEstimatedHours: "", taskDueDate: "", taskClientVisible: false, taskPhaseId: "", taskStatusId: "", taskStartDate: "" };

/** The project page's "add task" form, with the project chosen inside it. */
function NewTaskForm({ project, status, close }: Close & { project: string; /** Stage chosen on the board. */ status: string }) {
  const { profile } = useAuth(), { language } = useLanguage(), { t } = useTranslation("projectDetail"), qc = useQueryClient(), pm = useProjectMetrics();
  const [id, setId] = useState(project), [v, setV] = useState(() => ({ ...EMPTY, taskStatusId: status, taskStartDate: getPKTDateString() })), [saving, setSaving] = useState(false), set = (k: keyof typeof EMPTY) => (x: any) => setV((o) => ({ ...o, [k]: x }));
  const { data } = useQuery({
    queryKey: ["new-task-options", id],
    queryFn: async () => {
      const p = await supabase.from("projects").select("id, name, workflow_template_id").eq("id", id).single();
      if (p.error) throw p.error;
      const template = p.data.workflow_template_id;
      const [members, sprints, phases, statuses] = await Promise.all([(supabase as any).rpc("get_project_members", { p_project_id: id }), supabase.from("sprints").select("*").eq("project_id", id).order("start_date", { ascending: false }), supabase.from("project_phases").select("*").eq("project_id", id).order("sort_order", { ascending: true }), template ? supabase.from("workflow_statuses").select("*").eq("workflow_template_id", template).order("sort_order", { ascending: true }) : { data: [], error: null }]);
      for (const r of [members, sprints, phases, statuses]) if (r.error) throw r.error;
      return { project: p.data, sprints: sprints.data || [], phases: phases.data || [], statuses: statuses.data || [], members: (members.data || []).map((m: any) => ({ user_id: m.user_id, users: { id: m.user_id, full_name: m.full_name, role: m.user_role } })) };
    },
    enabled: !!id,
  });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!id) { toast.error(tx("Select a project")); return; }
    if (!data) { toast.error(tx("Project details are still loading")); return; }
    const en = hasRichContent(v.taskDescription) ? v.taskDescription.trim() : "", other = hasRichContent(v.taskDescriptionLoc) ? v.taskDescriptionLoc.trim() : "";
    for (const c of [validateLocalizedField(v.taskTitle, v.taskTitleLoc, language, { required: true }), validateLocalizedField(en, other, language, { required: false })]) if (!c.valid) { toast.error(c.error); return; }
    setSaving(true);
    try {
      await createTask(data.project, profile, {
        title: v.taskTitle.trim(), description: en || null, priority: v.taskPriority, estimated_hours: v.taskEstimatedHours ? parseFloat(v.taskEstimatedHours) : null, due_date: v.taskDueDate || null, client_visible: v.taskClientVisible,
        assigned_to: v.taskAssignedTo || null, sprint_id: v.taskSprintId || null, status_id: v.taskStatusId || getInitialStatus(data.statuses as any)?.id || null, phase_id: v.taskPhaseId || null, start_date: v.taskStartDate || null, translations: buildTranslationsPayload(null, language, { title: v.taskTitleLoc, description: other }),
      }, () => { toast.success(t("page.taskCreated")); for (const k of [["project-tasks", id], ["admin-project-metrics"]]) qc.invalidateQueries({ queryKey: k }); close(); });
    } catch (err) { toast.error(translateError(err)); setSaving(false); }
  };
  const props: any = {
    ...v, ...Object.fromEntries(Object.keys(EMPTY).map((k) => ["set" + k[0].toUpperCase() + k.slice(1), set(k as keyof typeof EMPTY)])),
    addTaskOpen: true, setAddTaskOpen: (o: boolean) => !o && close(), handleCreateTask: save, members: data?.members || [], sprints: data?.sprints || [], phases: data?.phases || [], workflowStatuses: data?.statuses || [], tasks: [], csvRows: [], doneStatusIds: new Set(), PRIORITY_COLORS: {}, profile, isAdmin: true, isClient: false,
    projectPicker: (
      <div className="space-y-2">
        <label className="text-sm font-medium">{tx("Project")}</label>
        <Select value={id} onValueChange={(x) => { setId(x); setV((o) => ({ ...o, taskAssignedTo: "", taskSprintId: "", taskPhaseId: "", taskStatusId: "" })); }}>
          <SelectTrigger aria-label={tx("Project")}><SelectValue placeholder={tx("Select a project")} /></SelectTrigger>
          <SelectContent>{pm.projects.filter((p: any) => p.status === "active" || p.id === project).map((p: any) => <SelectItem key={p.id} value={p.id}>{loc(p, "name")}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    ),
  };
  return <TaskModals {...props} />;
}

function NewLogForm({ user, date, close }: Close & { user: string; date: string }) {
  const { data } = useQuery({
    queryKey: ["admin-log-form-users"],
    queryFn: async () => { const { data, error } = await supabase.from("users").select("id, full_name, role, overtime_enabled, working_days, working_days_of_week").eq("status", "active").neq("role", "admin").order("full_name"); if (error) throw error; return (data || []).filter((u: any) => !isClientRole(u)); },
  });
  return <AdminAddLogDialog employees={data || []} preset={{ user, date, onClose: close }} />;
}

export function AdminForms() {
  const { form, id, date, close } = useForms(), f = useTenantFeatures(), qc = useQueryClient();
  const saved = () => { for (const k of ["employees", "admin-people", "admin-directory", "all-employees"]) qc.invalidateQueries({ queryKey: [k] }); close(); };
  if (form === "user" && id) return <EditUser key={id} id={id} close={saved} />;
  if (form === "user") return <Side t="Create new user" s="Configure the employee profile and access." close={close}><EmployeeNewPage onClose={saved} /></Side>;
  if (form === "project" && f.projects) return <Side t="Create project" close={close}><ProjectNewPage onClose={close} /></Side>;
  if (form === "task" && f.projects) return <NewTaskForm key={id + date} project={id} status={date} close={close} />;
  if (form === "log" && f.logs) return <NewLogForm key={id + date} user={id} date={date} close={close} />;
  return null;
}
