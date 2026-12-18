import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Plus, Calendar as CalendarIcon, Trash2, X } from "lucide-react";
import { format } from "date-fns";
import { formatDate, formatNumber } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export interface AutomationRuleModalProps {
  automationRulesOpen: boolean;
  setAutomationRulesOpen: (open: boolean) => void;
  editRuleId: string | null;
    ruleName: string; setRuleName: (v: string) => void;
  ruleDescription: string; setRuleDescription: (v: string) => void;
  ruleStatus: string; setRuleStatus: (v: string) => void;
  ruleTriggerType: string; setRuleTriggerType: (v: string) => void;
  rulePriority: number; setRulePriority: (v: number) => void;
  ruleAllowTriggering: boolean; setRuleAllowTriggering: (v: boolean) => void;
  ruleConditions: any; setRuleConditions: (v: any) => void;
  ruleActions: any; setRuleActions: (v: any) => void;
  saveAutomationRule: (e: React.FormEvent) => void;
  resetRuleForm: () => void;
  workflowStatuses: any[];
  members: any[];
  projectRoles?: any[];
}

export function AutomationRuleModal(props: AutomationRuleModalProps) {
  const { t } = useTranslation(["projectModals", "common"]);
  const [ruleDatePickerOpenIdx, setRuleDatePickerOpenIdx] = useState<number | null>(null);

  const addCondition = () => {
    props.setRuleConditions([...props.ruleConditions, { field: "status_id", operator: "eq", value: "" }]);
  };
  const updateCondition = (index: number, key: string, val: string) => {
    props.setRuleConditions(props.ruleConditions.map((c: any, i: number) => i === index ? { ...c, [key]: val } : c));
  };
  const removeCondition = (index: number) => {
    props.setRuleConditions(props.ruleConditions.filter((_: any, i: number) => i !== index));
  };
  const addAction = () => {
    props.setRuleActions([...props.ruleActions, { type: "change_status", params: {} }]);
  };
  const setActionType = (index: number, type: string) => {
    props.setRuleActions(props.ruleActions.map((a: any, i: number) => i === index ? { type, params: {} } : a));
  };
  const setActionParam = (index: number, key: string, val: any) => {
    props.setRuleActions(props.ruleActions.map((a: any, i: number) => i === index ? { ...a, params: { ...(a.params || {}), [key]: val } } : a));
  };
  const updateAction = (index: number, key: string, val: any) => {
    props.setRuleActions(props.ruleActions.map((a: any, i: number) => i === index ? { ...a, [key]: val } : a));
  };
  const removeAction = (index: number) => {
    props.setRuleActions(props.ruleActions.filter((_: any, i: number) => i !== index));
  };
  const {
    automationRulesOpen, setAutomationRulesOpen,
    editRuleId,   ruleName, setRuleName,
    ruleDescription, setRuleDescription,
    ruleStatus, setRuleStatus,
    ruleTriggerType, setRuleTriggerType,
    rulePriority, setRulePriority,
    ruleAllowTriggering, setRuleAllowTriggering,
    ruleConditions, setRuleConditions,
    ruleActions, setRuleActions,
    saveAutomationRule, resetRuleForm,
    workflowStatuses, members,
    projectRoles = []
  } = props;

  const assignableMembers = (members || []).filter(
    (m: any) => m.users && (m.users.role === "employee" || m.users.role === "project_manager")
  );

  return (
      <Dialog open={automationRulesOpen} onOpenChange={(o) => { if (!o) { resetRuleForm(); } setAutomationRulesOpen(o); }}>
        <DialogContent className="sm:max-w-[640px] max-h-[90vh] overflow-y-auto rounded-[20px] border-black/[0.08] p-0 gap-0">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-black/[0.06]">
            <DialogTitle className="text-[17px] font-bold text-[#17171A]">
              {editRuleId ? t("automation.editTitle") : t("automation.createTitle")}
            </DialogTitle>
            <p className="text-[12.5px] text-muted-foreground mt-1">
              {t("automation.subtitle")}
            </p>
          </DialogHeader>
          <form onSubmit={saveAutomationRule} className="space-y-6 px-6 py-5">
            {/* Section 1: Basic Info & Trigger */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="ruleName" className="text-[13px] font-semibold text-[#17171A]">{t("automation.ruleName")}</Label>
                <Input
                  id="ruleName"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder={t("automation.ruleNamePlaceholder")}
                  required
                  className="rounded-[10px] border-black/10 text-[13.5px] shadow-none"
                />
                <p className="text-[11.5px] text-muted-foreground">
                  {t("automation.ruleNameHelp")}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ruleDescription" className="text-[13px] font-semibold text-[#17171A]">{t("automation.description")}</Label>
                <Textarea
                  id="ruleDescription"
                  value={ruleDescription}
                  onChange={(e) => setRuleDescription(e.target.value)}
                  placeholder={t("automation.descriptionPlaceholder")}
                  rows={2}
                  required
                  className="rounded-[10px] border-black/10 text-[13.5px] shadow-none resize-y"
                />
                <p className="text-[11.5px] text-muted-foreground">
                  {t("automation.descriptionHelp")}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1.5">
                  <Label className="text-[13px] font-semibold text-[#17171A]">{t("automation.ruleStatus")}</Label>
                  <Select value={ruleStatus} onValueChange={setRuleStatus}>
                    <SelectTrigger className="rounded-[10px] border-black/10 shadow-none"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="draft">{t("automation.statuses.draft")}</SelectItem>
                      <SelectItem value="enabled">{t("automation.statuses.enabled")}</SelectItem>
                      <SelectItem value="disabled">{t("automation.statuses.disabled")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11.5px] text-muted-foreground">
                    {t("automation.ruleStatusHelp")}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-[13px] font-semibold text-[#17171A]">{t("automation.triggerLabel")}</Label>
                  <Select value={ruleTriggerType} onValueChange={setRuleTriggerType}>
                    <SelectTrigger className="rounded-[10px] border-black/10 shadow-none"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="status_change">{t("automation.triggers.status_change")}</SelectItem>
                      <SelectItem value="blocker_raised">{t("automation.triggers.blocker_raised")}</SelectItem>
                      <SelectItem value="blocker_resolved">{t("automation.triggers.blocker_resolved")}</SelectItem>
                      <SelectItem value="scheduled">{t("automation.triggers.scheduled")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11.5px] text-muted-foreground">
                    {t("automation.triggerHelp")}
                  </p>
                </div>
              </div>
            </div>

            {/* Section 2: Execution Settings */}
            <div className="rounded-[12px] border border-black/[0.08] bg-[#FAFAFB] p-4 space-y-4">
              <div>
                <h4 className="text-[13px] font-semibold text-[#17171A]">{t("automation.executionSettings")}</h4>
                <p className="text-[11.5px] text-muted-foreground">{t("automation.executionSettingsHelp")}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                <div className="space-y-1.5">
                  <Label htmlFor="rulePriority" className="text-[12.5px] font-medium text-[#4B4B52]">{t("automation.executionOrder")}</Label>
                  <Input
                    id="rulePriority"
                    type="number"
                    value={rulePriority}
                    onChange={(e) => setRulePriority(Number(e.target.value))}
                    className="rounded-[10px] border-black/10 bg-white shadow-none"
                  />
                  <p className="text-[11.5px] text-muted-foreground">
                    {t("automation.executionOrderHelp", { default: formatNumber(0) })}
                  </p>
                </div>

                <div className="space-y-1.5 sm:pt-1">
                  <Label htmlFor="ruleAllowTriggering" className="text-[12.5px] font-medium text-[#4B4B52] block">{t("automation.chainOtherRules")}</Label>
                  <div className="flex items-center gap-2.5 rounded-[10px] border border-black/[0.08] bg-white px-3 py-2">
                    <Switch
                      id="ruleAllowTriggering"
                      checked={ruleAllowTriggering}
                      onCheckedChange={setRuleAllowTriggering}
                      className="data-[state=checked]:bg-[#EB5A1E]"
                    />
                    <span className="text-[12.5px] text-[#4B4B52]">{t("automation.allowTriggering")}</span>
                  </div>
                  <p className="text-[11.5px] text-muted-foreground">
                    {t("automation.allowTriggeringHelp")}
                  </p>
                </div>
              </div>
            </div>

            {/* Section 3: Conditions */}
            <div className="space-y-3 pt-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Label className="text-[13px] font-semibold text-[#17171A]">{t("automation.conditions.heading")}</Label>
                  <p className="text-[11.5px] text-muted-foreground mt-0.5">
                    {t("automation.conditions.help")}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={addCondition} type="button" className="shrink-0 rounded-[10px] border-black/10">
                  <Plus className="h-4 w-4 me-1" /> {t("automation.conditions.addButton")}
                </Button>
              </div>
              {ruleConditions.length === 0 ? (
                <div className="rounded-[10px] border border-dashed border-black/10 bg-[#FAFAFB] px-4 py-3 text-xs text-muted-foreground">
                  {t("automation.conditions.empty")}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {ruleConditions.map((cond, idx) => (
                    <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-[10px] border border-black/[0.08] bg-[#FAFAFB] p-2.5">
                      <Select value={cond.field} onValueChange={(v) => setRuleConditions(ruleConditions.map((c, i) => i === idx ? { field: v, operator: "eq", value: "" } : c))}>
                        <SelectTrigger className="w-[160px] bg-white rounded-[8px] border-black/10"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="status_id">{t("automation.conditions.fields.status_id")}</SelectItem>
                          <SelectItem value="priority">{t("automation.conditions.fields.priority")}</SelectItem>
                          <SelectItem value="due_date">{t("automation.conditions.fields.due_date")}</SelectItem>
                          <SelectItem value="assigned_to">{t("automation.conditions.fields.assigned_to")}</SelectItem>
                          <SelectItem value="description">{t("automation.conditions.fields.description")}</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select value={cond.operator} onValueChange={(v) => updateCondition(idx, "operator", v)}>
                        <SelectTrigger className="w-[130px] bg-white rounded-[8px] border-black/10"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="eq">{t("automation.conditions.operators.eq")}</SelectItem>
                          <SelectItem value="neq">{t("automation.conditions.operators.neq")}</SelectItem>
                          <SelectItem value="gt">{t("automation.conditions.operators.gt")}</SelectItem>
                          <SelectItem value="lt">{t("automation.conditions.operators.lt")}</SelectItem>
                          <SelectItem value="contains">{t("automation.conditions.operators.contains")}</SelectItem>
                        </SelectContent>
                      </Select>
                      {cond.field === "status_id" ? (
                        <Select value={cond.value || undefined} onValueChange={(v) => updateCondition(idx, "value", v)}>
                          <SelectTrigger className="flex-1 bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.conditions.chooseStatus")} /></SelectTrigger>
                          <SelectContent>
                            {(workflowStatuses || []).length === 0 ? (
                              <SelectItem value="__none__" disabled>{t("automation.conditions.noStatuses")}</SelectItem>
                            ) : (
                              (workflowStatuses || []).map((s: any) => (
                                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                      ) : cond.field === "priority" ? (
                        <Select value={cond.value} onValueChange={(v) => updateCondition(idx, "value", v)}>
                          <SelectTrigger className="flex-1 bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.conditions.choosePriority")} /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="high">{t("common:priorities.high")}</SelectItem>
                            <SelectItem value="medium">{t("common:priorities.medium")}</SelectItem>
                            <SelectItem value="low">{t("common:priorities.low")}</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : cond.field === "due_date" ? (
                        <Popover open={ruleDatePickerOpenIdx === idx} onOpenChange={(open) => setRuleDatePickerOpenIdx(open ? idx : null)}>
                          <PopoverTrigger asChild>
                            <Button variant="outline" className={cn("flex-1 justify-start text-start font-normal bg-white rounded-[8px] border-black/10", !cond.value && "text-muted-foreground")}>
                              <CalendarIcon className="me-2 h-4 w-4" />
                              {cond.value ? formatDate(new Date(cond.value + "T00:00:00"), "PPP") : <span>{t("common.pickDate")}</span>}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar mode="single" selected={cond.value ? new Date(cond.value + "T00:00:00") : undefined} onSelect={(d) => { updateCondition(idx, "value", d ? format(d, "yyyy-MM-dd") : ""); setRuleDatePickerOpenIdx(null); }} initialFocus />
                          </PopoverContent>
                        </Popover>
                      ) : cond.field === "assigned_to" ? (
                        <Select value={cond.value} onValueChange={(v) => updateCondition(idx, "value", v)}>
                          <SelectTrigger className="flex-1 bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.conditions.chooseMember")} /></SelectTrigger>
                          <SelectContent>
                            {assignableMembers.map((m: any) => (
                              <SelectItem key={m.user_id} value={m.user_id}>{m.users?.full_name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input value={cond.value} onChange={(e) => updateCondition(idx, "value", e.target.value)} placeholder={t("automation.conditions.enterText")} className="flex-1 bg-white rounded-[8px] border-black/10" />
                      )}
                      <Button variant="ghost" size="icon" onClick={() => removeCondition(idx)} type="button" title={t("automation.conditions.removeTitle")}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 4: Actions */}
            <div className="space-y-3 pt-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Label className="text-[13px] font-semibold text-[#17171A]">{t("automation.actions.heading")}</Label>
                  <p className="text-[11.5px] text-muted-foreground mt-0.5">
                    {t("automation.actions.help")}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={addAction} type="button" className="shrink-0 rounded-[10px] border-black/10">
                  <Plus className="h-4 w-4 me-1" /> {t("automation.actions.addButton")}
                </Button>
              </div>
              {ruleActions.length === 0 && (
                <div className="rounded-[10px] border border-dashed border-black/10 bg-[#FAFAFB] px-4 py-3 text-xs text-muted-foreground">
                  {t("automation.actions.emptyBefore")} <strong>{t("automation.actions.addButton")}</strong> {t("automation.actions.emptyAfter")}
                </div>
              )}
              {ruleActions.map((act, idx) => (
                <Card key={idx} className="p-4 rounded-[12px] border-black/[0.08] bg-[#FAFAFB] shadow-none space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/[0.06]">
                    <div className="flex items-center gap-2.5 flex-1">
                      <span className="inline-flex items-center justify-center h-6 px-2 rounded-full bg-black/[0.06] text-[11px] font-semibold text-[#4B4B52]">
                        {t("automation.actions.stepNumber", { number: formatNumber(idx + 1) })}
                      </span>
                      <Select value={act.type} onValueChange={(v) => setActionType(idx, v)}>
                        <SelectTrigger className="w-[240px] bg-white rounded-[8px] border-black/10"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="change_status">{t("automation.actions.types.change_status")}</SelectItem>
                          <SelectItem value="assign_user">{t("automation.actions.types.assign_user")}</SelectItem>
                          <SelectItem value="assign_role">{t("automation.actions.types.assign_role")}</SelectItem>
                          <SelectItem value="reassign_to_stage_owner">{t("automation.actions.types.reassign_to_stage_owner")}</SelectItem>
                          <SelectItem value="add_comment">{t("automation.actions.types.add_comment")}</SelectItem>
                          <SelectItem value="resolve_blocker">{t("automation.actions.types.resolve_blocker")}</SelectItem>
                          <SelectItem value="notify_user">{t("automation.actions.types.notify_user")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => removeAction(idx)} type="button" title={t("automation.actions.removeTitle")}>
                      <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                    </Button>
                  </div>

                  {act.type === "change_status" && (
                    <div className="space-y-1.5">
                      <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.newTaskStatus")}</Label>
                      <Select value={act.params.status_id || undefined} onValueChange={(v) => setActionParam(idx, "status_id", v)}>
                        <SelectTrigger className="bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.actions.chooseMoveStatus")} /></SelectTrigger>
                        <SelectContent>
                          {(workflowStatuses || []).length === 0 ? (
                            <SelectItem value="__none__" disabled>{t("automation.conditions.noStatuses")}</SelectItem>
                          ) : (
                            (workflowStatuses || []).map((s: any) => (
                              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                            ))
                          )}
                        </SelectContent>
                      </Select>
                      <p className="text-[11.5px] text-muted-foreground">{t("automation.actions.moveStatusHelp")}</p>
                    </div>
                  )}

                  {act.type === "assign_user" && (
                    <div className="space-y-1.5">
                      <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.assignTaskTo")}</Label>
                      <Select value={act.params.user_id || ""} onValueChange={(v) => setActionParam(idx, "user_id", v)}>
                        <SelectTrigger className="bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.actions.chooseMember")} /></SelectTrigger>
                        <SelectContent>
                          {assignableMembers.map((m: any) => (
                            <SelectItem key={m.user_id} value={m.user_id}>{m.users?.full_name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-[11.5px] text-muted-foreground">{t("automation.actions.assignUserHelp")}</p>
                    </div>
                  )}

                  {act.type === "assign_role" && (
                    <div className="space-y-1.5">
                      <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.assignToRole")}</Label>
                      <Select value={act.params.role_id || undefined} onValueChange={(v) => setActionParam(idx, "role_id", v)}>
                        <SelectTrigger className="bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.actions.chooseRole")} /></SelectTrigger>
                        <SelectContent>
                          {(projectRoles || []).length === 0 ? (
                            <SelectItem value="__none__" disabled>{t("automation.actions.noRoles")}</SelectItem>
                          ) : (
                            (projectRoles || []).map((r: any) => (
                              <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                            ))
                          )}
                        </SelectContent>
                      </Select>
                      <p className="text-[11.5px] text-muted-foreground">
                        {t("automation.actions.assignRoleHelp")}
                      </p>
                    </div>
                  )}

                  {act.type === "add_comment" && (
                    <div className="space-y-1.5">
                      <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.commentMessage")}</Label>
                      <Textarea
                        value={act.params.body || ""}
                        onChange={(e) => setActionParam(idx, "body", e.target.value)}
                        placeholder={t("automation.actions.commentPlaceholder")}
                        rows={2}
                        className="bg-white rounded-[8px] border-black/10"
                      />
                      <p className="text-[11.5px] text-muted-foreground">{t("automation.actions.commentHelp")}</p>
                    </div>
                  )}

                  {act.type === "resolve_blocker" && (
                    <p className="text-xs text-muted-foreground bg-white rounded-[8px] border border-black/[0.06] p-2.5">
                      {t("automation.actions.resolveBlockerInfo")}
                    </p>
                  )}

                  {act.type === "reassign_to_stage_owner" && (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.stageToLookUp")}</Label>
                        <Select value={act.params.status_id || undefined} onValueChange={(v) => setActionParam(idx, "status_id", v)}>
                          <SelectTrigger className="bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.actions.chooseStagePlaceholder")} /></SelectTrigger>
                          <SelectContent>
                            {(workflowStatuses || []).length === 0 ? (
                              <SelectItem value="__none__" disabled>{t("automation.conditions.noStatuses")}</SelectItem>
                            ) : (
                              (workflowStatuses || []).map((s: any) => (
                                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                        <p className="text-[11.5px] text-muted-foreground">
                          {t("automation.actions.stageToLookUpHelp")}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.whichPerson")}</Label>
                        <Select value={act.params.lookup_by || undefined} onValueChange={(v) => setActionParam(idx, "lookup_by", v)}>
                          <SelectTrigger className="bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.actions.chooseOption")} /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="from">{t("automation.actions.lookupFrom")}</SelectItem>
                            <SelectItem value="to">{t("automation.actions.lookupTo")}</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="text-[11.5px] text-muted-foreground">
                          {t("automation.actions.whichPersonHelp")}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.backupRole")}</Label>
                        <Select value={act.params.fallback_role_id || ""} onValueChange={(v) => setActionParam(idx, "fallback_role_id", v)}>
                          <SelectTrigger className="bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.actions.backupRolePlaceholder")} /></SelectTrigger>
                          <SelectContent>
                            {(projectRoles || []).map((r: any) => (
                              <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-[11.5px] text-muted-foreground">
                          {t("automation.actions.backupRoleHelp")}
                        </p>
                      </div>
                    </div>
                  )}

                  {act.type === "notify_user" && (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.whoNotified")}</Label>
                        <Select value={act.params.recipient || "task_assignee"} onValueChange={(v) => setActionParam(idx, "recipient", v)}>
                          <SelectTrigger className="bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.actions.chooseRecipient")} /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="task_assignee">{t("automation.actions.recipients.task_assignee")}</SelectItem>
                            <SelectItem value="specific_user">{t("automation.actions.recipients.specific_user")}</SelectItem>
                            <SelectItem value="admins_managers">{t("automation.actions.recipients.admins_managers")}</SelectItem>
                            <SelectItem value="project_members">{t("automation.actions.recipients.project_members")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {act.params.recipient === "specific_user" && (
                        <div className="space-y-1.5">
                          <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.selectMember")}</Label>
                          <Select value={act.params.user_id || ""} onValueChange={(v) => setActionParam(idx, "user_id", v)}>
                            <SelectTrigger className="bg-white rounded-[8px] border-black/10"><SelectValue placeholder={t("automation.actions.chooseUserNotify")} /></SelectTrigger>
                            <SelectContent>
                              {(members || []).map((m: any) => (
                                <SelectItem key={m.user_id} value={m.user_id}>{m.users?.full_name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.notificationTitle")}</Label>
                        <Input
                          value={act.params.title || ""}
                          onChange={(e) => setActionParam(idx, "title", e.target.value)}
                          placeholder={t("automation.actions.notificationTitlePlaceholder")}
                          className="bg-white rounded-[8px] border-black/10"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-[12px] font-medium text-[#4B4B52]">{t("automation.actions.notificationMessage")}</Label>
                        <Textarea
                          value={act.params.message_template || ""}
                          onChange={(e) => setActionParam(idx, "message_template", e.target.value)}
                          placeholder={t("automation.actions.notificationMessagePlaceholder")}
                          rows={2}
                          className="bg-white rounded-[8px] border-black/10"
                        />
                        <p className="text-[11.5px] text-muted-foreground">
                          {t("automation.actions.optionalPlaceholders")}{" "}
                          <code dir="ltr">{"{task_title}"}</code>, <code dir="ltr">{"{project_name}"}</code>, <code dir="ltr">{"{assignee_name}"}</code>.
                        </p>
                      </div>
                    </div>
                  )}
                </Card>
              ))}
            </div>
            <DialogFooter className="px-0 pt-2 pb-1 gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => { resetRuleForm(); setAutomationRulesOpen(false); }}
                className="rounded-[10px] border-black/10"
              >
                {t("common:cancel")}
              </Button>
              <Button
                type="submit"
                className="rounded-[10px] bg-[#EB5A1E] text-white hover:bg-[#d64f18]"
              >
                {editRuleId ? t("automation.saveButton") : t("automation.createButton")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
  );
}
