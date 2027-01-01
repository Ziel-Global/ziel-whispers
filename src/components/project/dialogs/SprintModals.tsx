import { getStatusDisplay, getStatusColor } from "@/lib/workflow";
import { useTranslation } from "react-i18next";
import { formatHours, formatNumber } from "@/lib/formatters";
import { Command, CommandInput, CommandItem, CommandList, CommandEmpty, CommandGroup } from "@/components/ui/command";
import React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Search, X } from "lucide-react";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { LocalizedInput } from "@/components/ui/localized-field";
import { Btn, Drawer, tx, useAdminUi } from "@/components/admin/kit";

export interface SprintModalsProps {
  addSprintOpen: boolean; setAddSprintOpen: (open: boolean) => void;
  editSprintOpen: boolean; setEditSprintOpen: (open: boolean) => void;
  sprintTasksOpen: boolean; setSprintTasksOpen: (open: boolean) => void;
  selectedSprint: any;
  sprintName: string; setSprintName: (v: string) => void;
  sprintNameLoc?: string; setSprintNameLoc?: (v: string) => void;
  sprintStartDate: string; setSprintStartDate: (v: string) => void;
  sprintEndDate: string; setSprintEndDate: (v: string) => void;
  sprintPhaseId: string; setSprintPhaseId: (v: string) => void;
  sprintTaskIds: string[]; setSprintTaskIds: React.Dispatch<React.SetStateAction<string[]>>;
  sprintTaskSearch: string; setSprintTaskSearch: (v: string) => void;
  editSprintId: string | null; setEditSprintId: (v: string | null) => void;
  editSprintName: string; setEditSprintName: (v: string) => void;
  editSprintNameLoc?: string; setEditSprintNameLoc?: (v: string) => void;
  editSprintStartDate: string; setEditSprintStartDate: (v: string) => void;
  editSprintEndDate: string; setEditSprintEndDate: (v: string) => void;
  editSprintStatus: string; setEditSprintStatus: (v: string) => void;
  editSprintPhaseId: string; setEditSprintPhaseId: (v: string) => void;
  editSprintTaskIds: string[]; setEditSprintTaskIds: React.Dispatch<React.SetStateAction<string[]>>;
  createSprint: (e: React.FormEvent) => void;
  handleEditSprintSave: (e: React.FormEvent) => void;
  tasks: any[];
  phases: any[];
  openEditTask?: (task: any) => void;
  setViewTaskData?: (task: any) => void;
  PRIORITY_COLORS: Record<string, string>;
  sprintTaskCount?: Record<string, number>;
  workflowStatuses?: any[];
  doneStatusIds?: Set<string> | any;
}

export function SprintModals(props: SprintModalsProps) {
  const { t } = useTranslation(["projectModals", "common"]);
  const { language } = useLanguage();
  const adminUi = useAdminUi();
  const closeNewSprint = () => { props.setAddSprintOpen(false); props.setSprintTaskIds([]); };
  const statusColor = (statusId: string | null) => {
    if (!statusId) return "";
    return getStatusColor(props.workflowStatuses || [], statusId);
  };
  const workflowStatuses = props.workflowStatuses || [];
  const doneStatusIds = props.doneStatusIds || new Set();
  const sprintMap: Record<string, string> = {};
  const {
    addSprintOpen, setAddSprintOpen,
    editSprintOpen, setEditSprintOpen,
    sprintTasksOpen, setSprintTasksOpen,
    selectedSprint, sprintName, setSprintName,
    sprintNameLoc, setSprintNameLoc,
    sprintStartDate, setSprintStartDate, sprintEndDate, setSprintEndDate,
    sprintPhaseId, setSprintPhaseId, sprintTaskIds, setSprintTaskIds,
    editSprintId, setEditSprintId,
    editSprintName, setEditSprintName,
    editSprintNameLoc, setEditSprintNameLoc,
    editSprintStartDate, setEditSprintStartDate,
    editSprintEndDate, setEditSprintEndDate, editSprintStatus, setEditSprintStatus,
    editSprintPhaseId, setEditSprintPhaseId, editSprintTaskIds, setEditSprintTaskIds,
    createSprint, handleEditSprintSave, tasks, phases,
    PRIORITY_COLORS,
  } = props;

  return (
    <>
      <Dialog open={sprintTasksOpen} onOpenChange={setSprintTasksOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("sprint.tasksTitle", { name: getLocalizedText(selectedSprint?.name, selectedSprint?.translations, "name", language) })}</DialogTitle></DialogHeader>
          {(() => {
            const sprintTasks = (tasks || []).filter((task: any) => task.sprint_id === selectedSprint?.id);
            if (sprintTasks.length === 0) return <p className="text-sm text-muted-foreground py-4">{t("sprint.noTasks")}</p>;
            return (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {sprintTasks.map((task: any) => (
                  <div key={task.id} className="flex items-center justify-between p-3 border rounded-md">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-sm font-medium">{getLocalizedText(task.title, task.translations, "title", language)}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge className={statusColor(task.status_id) || ""}>{getStatusDisplay(workflowStatuses || [], task.status_id).name}</Badge>
                      {(task as any).users?.full_name && <Badge variant="secondary" className="text-xs">{(task as any).users?.full_name}</Badge>}
                      {task.estimated_hours && <Badge variant="secondary" className="text-xs">{formatHours(Number(task.estimated_hours))}</Badge>}
                      <Badge className={PRIORITY_COLORS[task.priority] || ""}>{t(`common:priorities.${task.priority}`, { defaultValue: task.priority })}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Add Sprint Dialog */}
      {adminUi && addSprintOpen && (
        <Drawer center t="New sprint" onClose={closeNewSprint} foot={<><Btn l="Cancel" on={closeNewSprint} /><button type="submit" form="new-sprint" className="btn primary">{tx("Create sprint")}</button></>}>
          <form id="new-sprint" className="form-grid" onSubmit={createSprint}>
            <div className="field">
              <label htmlFor="sprint-name">{tx("Sprint name")} <span className="required">*</span></label>
              <LocalizedInput id="sprint-name" value={sprintName} onChange={setSprintName} translatedValue={sprintNameLoc ?? ""} onTranslatedChange={setSprintNameLoc ?? (() => {})} required />
            </div>
            <div className="field">
              <label htmlFor="sprint-phase">{tx("Phase")}</label>
              <select id="sprint-phase" className="select" value={sprintPhaseId} onChange={(e) => setSprintPhaseId(e.target.value)}>
                <option value="">{tx("No phase")}</option>
                {(phases || []).map((p: any) => <option key={p.id} value={p.id}>{getLocalizedText(p.title, p.translations, "title", language)}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sprint-start">{tx("Start date")} <span className="required">*</span></label>
              <input id="sprint-start" type="date" value={sprintStartDate} onChange={(e) => setSprintStartDate(e.target.value)} required max={sprintEndDate || undefined} />
            </div>
            <div className="field">
              <label htmlFor="sprint-end">{tx("End date")} <span className="required">*</span></label>
              <input id="sprint-end" type="date" value={sprintEndDate} onChange={(e) => setSprintEndDate(e.target.value)} required min={sprintStartDate || undefined} />
            </div>
          </form>
        </Drawer>
      )}
      <Dialog open={addSprintOpen && !adminUi} onOpenChange={(open) => { setAddSprintOpen(open); if (!open) { setSprintTaskIds([]); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("sprint.addTitle")}</DialogTitle></DialogHeader>
          <form onSubmit={createSprint} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.sprintName")}</label>
              {setSprintNameLoc ? (
                <LocalizedInput
                  value={sprintName}
                  onChange={setSprintName}
                  translatedValue={sprintNameLoc ?? ""}
                  onTranslatedChange={setSprintNameLoc}
                  placeholder={t("sprint.sprintNamePlaceholder")}
                  required
                />
              ) : (
                <Input value={sprintName} onChange={(e) => setSprintName(e.target.value)} placeholder={t("sprint.sprintNamePlaceholder")} required />
              )}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.phase")}</label>
              <Select value={sprintPhaseId} onValueChange={setSprintPhaseId}>
                <SelectTrigger><SelectValue placeholder={t("sprint.selectPhase")} /></SelectTrigger>
                <SelectContent>
                  {(phases || []).map((p: any) => (
                    <SelectItem key={p.id} value={p.id}>{getLocalizedText(p.title, p.translations, "title", language)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.startDateRequired")}</label>
              <Input type="date" value={sprintStartDate} onChange={(e) => setSprintStartDate(e.target.value)} required max={sprintEndDate || undefined} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.endDateRequired")}</label>
              <Input type="date" value={sprintEndDate} onChange={(e) => setSprintEndDate(e.target.value)} required min={sprintStartDate || undefined} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.tasks")} {sprintTaskIds.length > 0 && t("sprint.selectedCount", { count: formatNumber(sprintTaskIds.length) })}</label>
              {sprintTaskIds.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2 max-h-24 overflow-y-auto p-1.5 border rounded-md bg-muted/20">
                  {sprintTaskIds.map((tid) => {
                    const task = (tasks || []).find((tk: any) => tk.id === tid);
                    return task ? (
                      <Badge key={tid} variant="secondary" className="text-xs gap-1">
                        {getLocalizedText(task.title, task.translations, "title", language)}
                        <button type="button" onClick={() => setSprintTaskIds((prev) => prev.filter((id) => id !== tid))} className="ms-0.5 hover:text-destructive">
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ) : null;
                  })}
                </div>
              )}
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" className="w-full justify-start text-sm font-normal text-muted-foreground">
                    <Search className="me-2 h-4 w-4 shrink-0" />
                    {t("sprint.selectTasks")}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start" onPointerDownOutside={(e) => e.preventDefault()}>
                  <Command>
                    <CommandInput placeholder={t("sprint.searchTasks")} className="h-9" />
                    <CommandList className="max-h-[220px] overflow-y-auto" onWheel={(e) => e.stopPropagation()}>
                      <CommandEmpty>{t("sprint.noTasksFound")}</CommandEmpty>
                      <CommandGroup>
                        {(tasks || []).map((task: any) => {
                          const isSelected = sprintTaskIds.includes(task.id);
                          const isAssignedToSprint = !!task.sprint_id;
                          const isComplete = !!(task.status_id && doneStatusIds.has(task.status_id));
                          const disabled = isAssignedToSprint || isComplete;
                          return (
                            <CommandItem
                              key={task.id}
                              disabled={disabled}
                              onSelect={() => { if (!disabled) setSprintTaskIds((prev) => prev.includes(task.id) ? prev.filter((id) => id !== task.id) : [...prev, task.id]); }}
                              className="flex items-center gap-2"
                            >
                              <Checkbox checked={isSelected} disabled={disabled} className="pointer-events-none" />
                              <TruncatedTitle text={getLocalizedText(task.title, task.translations, "title", language)} className="flex-1 truncate font-medium" />
                              <Badge variant="secondary" className="text-[10px] shrink-0">{task.users?.full_name || t("common.unassigned")}</Badge>
                              <Badge className={`text-[10px] shrink-0 ${statusColor(task.status_id) || ""}`}>{getStatusDisplay(workflowStatuses || [], task.status_id).name}</Badge>
                              {isAssignedToSprint && <span className="text-[10px] text-amber-600 shrink-0 whitespace-nowrap">{t("sprint.inSprint", { sprint: sprintMap[task.sprint_id] || t("sprint.defaultSprint") })}</span>}
                            </CommandItem>
                          );
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
            <Button type="submit" className="rounded-button w-full">{t("sprint.createButton")}</Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Sprint Dialog */}
      <Dialog open={editSprintOpen} onOpenChange={(open) => { if (!open) { setEditSprintOpen(false); setEditSprintId(null); setEditSprintTaskIds([]); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("sprint.editTitle")}</DialogTitle></DialogHeader>
          <form onSubmit={handleEditSprintSave} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.sprintName")}</label>
              {setEditSprintNameLoc ? (
                <LocalizedInput
                  value={editSprintName}
                  onChange={setEditSprintName}
                  translatedValue={editSprintNameLoc ?? ""}
                  onTranslatedChange={setEditSprintNameLoc}
                  placeholder={t("sprint.editSprintNamePlaceholder")}
                  required
                />
              ) : (
                <Input value={editSprintName} onChange={(e) => setEditSprintName(e.target.value)} placeholder={t("sprint.editSprintNamePlaceholder")} required />
              )}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.phaseRequired")}</label>
              <Select value={editSprintPhaseId} onValueChange={setEditSprintPhaseId}>
                <SelectTrigger><SelectValue placeholder={t("sprint.selectPhase")} /></SelectTrigger>
                <SelectContent>
                  {(phases || []).map((p: any) => (
                    <SelectItem key={p.id} value={p.id}>{getLocalizedText(p.title, p.translations, "title", language)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.startDateRequired")}</label>
              <Input type="date" value={editSprintStartDate} onChange={(e) => setEditSprintStartDate(e.target.value)} required max={editSprintEndDate || undefined} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.endDateRequired")}</label>
              <Input type="date" value={editSprintEndDate} onChange={(e) => setEditSprintEndDate(e.target.value)} required min={editSprintStartDate || undefined} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("sprint.tasks")} {editSprintTaskIds.length > 0 && t("sprint.selectedCount", { count: formatNumber(editSprintTaskIds.length) })}</label>
              {editSprintTaskIds.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2 max-h-24 overflow-y-auto p-1.5 border rounded-md bg-muted/20">
                  {editSprintTaskIds.map((tid) => {
                    const task = (tasks || []).find((tk: any) => tk.id === tid);
                    return task ? (
                      <Badge key={tid} variant="secondary" className="text-xs gap-1">
                        {getLocalizedText(task.title, task.translations, "title", language)}
                        <button type="button" onClick={() => setEditSprintTaskIds((prev) => prev.filter((id) => id !== tid))} className="ms-0.5 hover:text-destructive">
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ) : null;
                  })}
                </div>
              )}
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" className="w-full justify-start text-sm font-normal text-muted-foreground">
                    <Search className="me-2 h-4 w-4 shrink-0" />
                    {t("sprint.selectTasks")}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start" onPointerDownOutside={(e) => e.preventDefault()}>
                  <Command>
                    <CommandInput placeholder={t("sprint.searchTasks")} className="h-9" />
                    <CommandList className="max-h-[220px] overflow-y-auto" onWheel={(e) => e.stopPropagation()}>
                      <CommandEmpty>{t("sprint.noTasksFound")}</CommandEmpty>
                      <CommandGroup>
                        {(tasks || []).map((task: any) => {
                          const isSelected = editSprintTaskIds.includes(task.id);
                          const isAssignedToOtherSprint = !!task.sprint_id && task.sprint_id !== editSprintId;
                          const isComplete = !!(task.status_id && doneStatusIds.has(task.status_id));
                          const disabled = isAssignedToOtherSprint || isComplete;
                          return (
                            <CommandItem
                              key={task.id}
                              disabled={disabled}
                              onSelect={() => { if (!disabled) setEditSprintTaskIds((prev) => prev.includes(task.id) ? prev.filter((id) => id !== task.id) : [...prev, task.id]); }}
                              className="flex items-center gap-2"
                            >
                              <Checkbox checked={isSelected} disabled={disabled} className="pointer-events-none" />
                              <TruncatedTitle text={getLocalizedText(task.title, task.translations, "title", language)} className="flex-1 truncate font-medium" />
                              <Badge variant="secondary" className="text-[10px] shrink-0">{task.users?.full_name || t("common.unassigned")}</Badge>
                              <Badge className={`text-[10px] shrink-0 ${statusColor(task.status_id) || ""}`}>{getStatusDisplay(workflowStatuses || [], task.status_id).name}</Badge>
                              {isAssignedToOtherSprint && <span className="text-[10px] text-amber-600 shrink-0 whitespace-nowrap">{t("sprint.inSprint", { sprint: sprintMap[task.sprint_id] || t("sprint.defaultSprint") })}</span>}
                            </CommandItem>
                          );
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">{t("common:status")}</label>
              <Select value={editSprintStatus} onValueChange={setEditSprintStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="planned">{t("sprint.statuses.planned")}</SelectItem>
                  <SelectItem value="active">{t("sprint.statuses.active")}</SelectItem>
                  <SelectItem value="completed">{t("sprint.statuses.completed")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setEditSprintOpen(false); setEditSprintId(null); }}>{t("common:cancel")}</Button>
              <Button type="submit">{t("common:save")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
