import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatNumber } from "@/lib/formatters";

const TRIGGERS = [
  { value: "status_change", labelKey: "automation.triggers.status_change" },
  { value: "blocker_raised", labelKey: "automation.triggers.blocker_raised" },
  { value: "blocker_resolved", labelKey: "automation.triggers.blocker_resolved" },
  { value: "scheduled", labelKey: "automation.triggers.scheduled" },
] as const;

function triggerLabel(type: string, t: any) {
  const found = TRIGGERS.find((tr) => tr.value === type);
  return found ? t(found.labelKey) : type.replace(/_/g, " ");
}

function statusPill(status: string, t: any) {
  if (status === "enabled") return { label: t("automation.enabled"), bg: "#DFF6E4", color: "#1B8A46" };
  if (status === "draft") return { label: t("automation.draft"), bg: "#FDF3E3", color: "#A9720B" };
  return { label: t("automation.disabled"), bg: "#F6F5F3", color: "#6B6B72" };
}

type Props = {
  automationRules: any[];
  openAddRule: () => void;
  openEditRule: (rule: any) => void;
  toggleRuleStatus: (id: string, checked: boolean) => void;
  setDeleteRuleConfirmId: (id: string | null) => void;
};

export function AdminAutomationRulesPanel({
  automationRules,
  openAddRule,
  openEditRule,
  toggleRuleStatus,
  setDeleteRuleConfirmId,
}: Props) {
  const { t } = useTranslation(["projectDetail", "common"]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [triggerFilter, setTriggerFilter] = useState("all");
  const [sort, setSort] = useState<"priority" | "recent">("priority");

  const filtered = useMemo(() => {
    let list = [...(automationRules || [])];
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          (r.name || "").toLowerCase().includes(q) ||
          (r.description || "").toLowerCase().includes(q)
      );
    }
    if (statusFilter !== "all") {
      list = list.filter((r) => r.status === statusFilter);
    }
    if (triggerFilter !== "all") {
      list = list.filter((r) => r.trigger_type === triggerFilter);
    }
    if (sort === "priority") {
      list.sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0));
    } else {
      list.sort((a, b) => {
        const da = a.updated_at || a.created_at || "";
        const db = b.updated_at || b.created_at || "";
        return db.localeCompare(da);
      });
    }
    return list;
  }, [automationRules, search, statusFilter, triggerFilter, sort]);

  const total = automationRules?.length ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2.5">
        <div>
          <div className="text-[18px] font-bold text-[#17171A]">{t("automation.rules")}</div>
          <div className="text-[12.5px] text-[#8B8B92] mt-1">
            {t("common.ruleCount", { count: total }).replace(String(total), formatNumber(total))}
          </div>
        </div>
        <button
          type="button"
          onClick={openAddRule}
          className="inline-flex items-center gap-[7px] bg-[#EB5A1E] text-white font-semibold text-[13px] px-4 py-[9px] rounded-[10px] hover:bg-[#d64f18] transition-colors"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
          {t("automation.addRule")}
        </button>
      </div>

      {total > 1 && (
        <div className="bg-white border border-black/[0.08] rounded-[14px] px-4 py-3 flex flex-wrap items-center gap-2.5">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("automation.searchRules")}
            className="h-9 w-[200px] rounded-[10px] border-black/10 text-[13px] bg-[#F6F5F3] shadow-none"
          />
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-[130px] rounded-[10px] border-black/10 text-[13px] shadow-none">
              <SelectValue placeholder={t("common:status")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("automation.allStatuses")}</SelectItem>
              <SelectItem value="enabled">{t("automation.enabled")}</SelectItem>
              <SelectItem value="disabled">{t("automation.disabled")}</SelectItem>
              <SelectItem value="draft">{t("automation.draft")}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={triggerFilter} onValueChange={setTriggerFilter}>
            <SelectTrigger className="h-9 w-[160px] rounded-[10px] border-black/10 text-[13px] shadow-none">
              <SelectValue placeholder={t("automation.trigger")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("automation.allTriggers")}</SelectItem>
              {TRIGGERS.map((tr) => (
                <SelectItem key={tr.value} value={tr.value}>
                  {t(tr.labelKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={sort} onValueChange={(v) => setSort(v as "priority" | "recent")}>
            <SelectTrigger className="h-9 w-[130px] rounded-[10px] border-black/10 text-[13px] shadow-none">
              <SelectValue placeholder={t("automation.sort")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="priority">{t("automation.priority")}</SelectItem>
              <SelectItem value="recent">{t("automation.recent")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {total === 0 ? (
        <div className="bg-white border border-black/[0.08] rounded-[14px] py-14 px-6 text-center">
          <div className="text-[15px] font-bold text-[#17171A] mb-1.5">{t("automation.noRulesTitle")}</div>
          <p className="text-[13px] text-[#8B8B92] mb-5 max-w-sm mx-auto">
            {t("automation.noRulesDesc")}
          </p>
          <button
            type="button"
            onClick={openAddRule}
            className="inline-flex items-center gap-[7px] bg-[#EB5A1E] text-white font-semibold text-[13px] px-4 py-[9px] rounded-[10px] hover:bg-[#d64f18] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
            {t("automation.createFirstRule")}
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-black/[0.08] rounded-[14px] py-10 text-center text-[13px] text-[#8B8B92]">
          {t("automation.noRulesMatch")}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((rule: any) => {
            const pill = statusPill(rule.status, t);
            return (
              <div
                key={rule.id}
                className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] flex items-start justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <div className="text-[14.5px] font-bold text-[#17171A]">{rule.name}</div>
                    <span
                      className="text-[11px] font-bold px-[9px] py-[3px] rounded-full"
                      style={{ background: "#E6E9FF", color: "#4C57D9" }}
                    >
                      {triggerLabel(rule.trigger_type, t)}
                    </span>
                    <span
                      className="text-[11px] font-bold px-[9px] py-[3px] rounded-full"
                      style={{ background: pill.bg, color: pill.color }}
                    >
                      {pill.label}
                    </span>
                  </div>
                  {rule.description && (
                    <p className="text-[12.5px] text-[#8B8B92] mb-1.5 line-clamp-2">{rule.description}</p>
                  )}
                  <div className="text-[12px] text-[#8B8B92]">
                    {t("automation.priorityValue", { priority: formatNumber(rule.priority ?? 0) })} ·{" "}
                    {rule.allow_triggering_other_rules ? t("automation.chainable") : t("automation.noChaining")}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Switch
                    checked={rule.status === "enabled"}
                    onCheckedChange={(c) => toggleRuleStatus(rule.id, c)}
                    className="data-[state=checked]:bg-[#EB5A1E]"
                  />
                  <button
                    type="button"
                    onClick={() => openEditRule(rule)}
                    className="w-[30px] h-[30px] rounded-lg bg-[#F6F5F3] flex items-center justify-center"
                    title={t("common:edit")}
                  >
                    <Pencil className="h-3.5 w-3.5 text-[#4B4B52]" strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteRuleConfirmId(rule.id)}
                    className="w-[30px] h-[30px] rounded-lg bg-[#FDECEC] flex items-center justify-center"
                    title={t("common:delete")}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#E5484D]" strokeWidth={2} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
