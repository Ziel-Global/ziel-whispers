/**
 * Admin user-detail — Skills tab (ud-* Skill Matrix from zielAdmin mock).
 *
 * IMPLEMENTED (wired via useSkillMetricsData):
 *   - Matrix card + 2-col skill grid (L# pill, 5 segments, proficiency foot)
 *   - KPI row: Technical / Domain / Soft / Verified (derived)
 *   - Add Skill dialog → updateEmployeeSkill (+ optional admin evaluation)
 *
 * BEYOND MOCK (kept extras):
 *   - Compact delete + level adjust on each skill card
 *   - Verified Skill Evaluations history below KPIs
 *
 * DEFERRED: page header chrome; other user-detail tabs
 */
import { useMemo, useState } from "react";
import { parseISO, isValid } from "date-fns";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useSkillMetricsData } from "@/hooks/useSkillMetricsData";
import { ProficiencyLevel, PROFICIENCY_MAP, SkillCategory } from "@/types/skills";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAdminUi } from "@/components/admin/kit";
import { SkillsView } from "@/components/admin/SkillsView";
import { formatDate, formatNumber, formatPercent, formatRelativeTime, toArabicDigits } from "@/lib/formatters";

export interface EmployeeSkillsTabProps {
  userId: string;
  isAdmin: boolean;
  isOwnProfile: boolean;
}

function isTechnicalCategory(cat?: string) {
  return cat === "Technical" || cat === "Tools" || !cat;
}

function formatUpdated(iso?: string) {
  if (!iso) return "—";
  try {
    const d = parseISO(iso);
    if (!isValid(d)) return "—";
    const days = (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24);
    if (days < 7) return formatRelativeTime(d);
    return formatDate(d, "MMM d, yyyy");
  } catch {
    return "—";
  }
}

function SkillSegments({ level }: { level: number }) {
  return (
    <div className="flex gap-1 mt-3">
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className="h-[5px] flex-1 rounded"
          style={{ background: i <= level ? "#EB5A1E" : "#EAE9E7" }}
        />
      ))}
    </div>
  );
}

export function EmployeeSkillsTab({ userId, isAdmin, isOwnProfile }: EmployeeSkillsTabProps) {
  const { t } = useTranslation("profile");
  const {
    allSkills,
    employeeSkills,
    loadingEmployeeSkills,
    skillEvaluations,
    updateEmployeeSkill,
    removeEmployeeSkill,
    submitEvaluation,
  } = useSkillMetricsData({ userId });

  const categoryLabel = (cat?: string) =>
    t(`skills.categories.${cat || "Technical"}` as any, { defaultValue: cat || "Technical" });
  const levelLabel = (lvl: ProficiencyLevel) =>
    t(`skills.levels.${lvl}` as any, { defaultValue: PROFICIENCY_MAP[lvl].label });

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedSkillId, setSelectedSkillId] = useState("");
  const [selectedLevel, setSelectedLevel] = useState<ProficiencyLevel>(3);
  const [evalComment, setEvalComment] = useState("");

  const adminUi = useAdminUi();
  const canManage = isAdmin || isOwnProfile;

  const enriched = useMemo(() => {
    return employeeSkills.map((es) => {
      const skillObj = es.skills || allSkills.find((s) => s.id === es.skill_id);
      const isVerified = skillEvaluations.some((ev) => ev.skill_id === es.skill_id);
      return { es, skillObj, isVerified, category: (skillObj?.category || "Technical") as SkillCategory };
    });
  }, [employeeSkills, allSkills, skillEvaluations]);

  const kpis = useMemo(() => {
    const technical = enriched.filter((e) => isTechnicalCategory(e.category));
    const domain = enriched.filter((e) => e.category === "Domain");
    const soft = enriched.filter((e) => e.category === "Soft Skill");
    const verifiedCount = enriched.filter((e) => e.isVerified).length;
    const total = enriched.length;

    const techAvg =
      technical.length > 0
        ? technical.reduce((s, e) => s + e.es.proficiency_level, 0) / technical.length
        : 0;

    return {
      technicalCount: technical.length,
      techAvg: techAvg ? techAvg.toFixed(1) : "—",
      domainCount: domain.length,
      domainSub: domain[0]?.skillObj?.name || "—",
      softCount: soft.length,
      softSub: soft[0]?.skillObj?.name || "—",
      verifiedLabel: total === 0 ? "0/0" : `${verifiedCount}/${total}`,
      verifiedPct: total === 0 ? 0 : Math.round((verifiedCount / total) * 100),
    };
  }, [enriched]);

  const handleSaveSkill = async () => {
    if (!selectedSkillId) return;
    await updateEmployeeSkill(userId, selectedSkillId, selectedLevel);
    if (isAdmin && evalComment.trim()) {
      await submitEvaluation(userId, selectedSkillId, selectedLevel, evalComment);
    }
    setAddModalOpen(false);
    setSelectedSkillId("");
    setSelectedLevel(3);
    setEvalComment("");
  };

  if (adminUi) {
    return (
      <SkillsView
        skills={enriched.map(({ es, skillObj, isVerified, category }) => ({ id: es.skill_id, name: skillObj?.name || t("skills.skillFallback"), category, level: es.proficiency_level, verified: isVerified, updated: formatUpdated(es.updated_at) }))}
        loading={loadingEmployeeSkills}
        canVerify={isAdmin}
        dictionary={allSkills}
        kpis={kpis}
        evaluations={skillEvaluations}
        categoryLabel={categoryLabel}
        levelLabel={levelLabel}
        onSave={async (skillId, level, evaluate, note) => {
          const savedId = await updateEmployeeSkill(userId, skillId, level);
          if (savedId && evaluate) await submitEvaluation(userId, savedId, level, note);
        }}
        onRemove={(skillId) => removeEmployeeSkill(userId, skillId)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 w-full min-w-0">
      {/* Matrix card */}
      <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px] min-w-0">
        <div className="flex items-start justify-between gap-3.5 mb-[17px] flex-wrap">
          <div className="min-w-0">
            <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
              {t("skills.title")}
            </div>
            <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px]">
              {t("skills.subtitle")}
            </div>
          </div>
          {canManage && (
            <Button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="h-[38px] rounded-[9px] px-3.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white text-[12px] font-semibold gap-1.5 shrink-0"
            >
              <Plus className="h-[13px] w-[13px]" />
              {t("skills.addSkill")}
            </Button>
          )}
        </div>

        {loadingEmployeeSkills ? (
          <div className="py-10 text-center text-[12px] text-[#8B8B92]">{t("skills.loading")}</div>
        ) : employeeSkills.length === 0 ? (
          <div className="py-10 px-4 text-center border border-dashed border-[#D8D8DD] rounded-xl bg-[#FCFCFD]">
            <div className="text-[11px] font-bold text-[#66666D]">{t("skills.emptyTitle")}</div>
            <div className="text-[10px] text-[#9A9AA0] mt-1">
              {canManage ? t("skills.emptySubtitleManage") : t("skills.emptySubtitleReadOnly")}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {enriched.map(({ es, skillObj, isVerified, category }) => {
              const level = es.proficiency_level;
              return (
                <div
                  key={es.id}
                  className="border border-black/[0.08] rounded-xl p-3.5 bg-white min-w-0"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[#2F2F34] truncate">
                        {skillObj?.name || t("skills.skillFallback")}
                      </div>
                      <div className="text-[10.5px] text-[#929298] mt-0.5">
                        {categoryLabel(category)} · {isVerified ? t("skills.verified") : t("skills.selfAssessed")}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* BEYOND MOCK: remove */}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => removeEmployeeSkill(userId, es.skill_id)}
                          className="w-7 h-7 rounded-lg border border-black/[0.08] flex items-center justify-center text-[#C23A3A] hover:bg-[#FDECEC]"
                          title={t("skills.removeSkill")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <div className="min-w-[30px] h-7 rounded-lg bg-[#FDECE3] text-[#B84A1D] flex items-center justify-center text-[10.5px] font-extrabold px-1.5">
                        L{toArabicDigits(level)}
                      </div>
                    </div>
                  </div>

                  <SkillSegments level={level} />

                  <div className="flex justify-between gap-2 text-[10px] text-[#96969C] mt-2">
                    <span>{t("skills.proficiency", { level: toArabicDigits(level), max: toArabicDigits(5) })}</span>
                    <span>{formatUpdated(es.updated_at)}</span>
                  </div>

                  {/* BEYOND MOCK: inline level adjust */}
                  {canManage && (
                    <div className="pt-2.5 mt-2.5 border-t border-black/[0.06] flex items-center justify-between gap-2">
                      <span className="text-[10px] text-[#96969C]">{t("skills.adjustLevel")}</span>
                      <Select
                        value={String(level)}
                        onValueChange={(val) =>
                          updateEmployeeSkill(userId, es.skill_id, Number(val) as ProficiencyLevel)
                        }
                      >
                        <SelectTrigger className="h-7 w-[148px] text-[11px] rounded-lg border-black/10 bg-[#FBFBFA]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {([1, 2, 3, 4, 5] as ProficiencyLevel[]).map((lvl) => (
                            <SelectItem key={lvl} value={String(lvl)} className="text-[11px]">
                              L{toArabicDigits(lvl)}: {levelLabel(lvl)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* KPI row — derived */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white border border-black/[0.08] rounded-[13px] p-[15px] min-w-0">
          <div className="text-[10.5px] text-[#8B8B92] font-medium truncate">{t("skills.kpis.technical")}</div>
          <div className="text-[22px] font-bold tracking-[-0.45px] text-[#17171A] mt-1">
            {formatNumber(kpis.technicalCount)}
          </div>
          <div className="text-[10px] text-[#A0A0A7] mt-1 leading-snug">
            {kpis.techAvg === "—" ? t("skills.kpis.noTechnical") : t("skills.kpis.averageLevel", { avg: toArabicDigits(kpis.techAvg) })}
          </div>
        </div>
        <div className="bg-white border border-black/[0.08] rounded-[13px] p-[15px] min-w-0">
          <div className="text-[10.5px] text-[#8B8B92] font-medium truncate">{t("skills.kpis.domain")}</div>
          <div className="text-[22px] font-bold tracking-[-0.45px] text-[#17171A] mt-1">
            {formatNumber(kpis.domainCount)}
          </div>
          <div className="text-[10px] text-[#A0A0A7] mt-1 leading-snug truncate">{kpis.domainSub}</div>
        </div>
        <div className="bg-white border border-black/[0.08] rounded-[13px] p-[15px] min-w-0">
          <div className="text-[10.5px] text-[#8B8B92] font-medium truncate">{t("skills.kpis.soft")}</div>
          <div className="text-[22px] font-bold tracking-[-0.45px] text-[#17171A] mt-1">
            {formatNumber(kpis.softCount)}
          </div>
          <div className="text-[10px] text-[#A0A0A7] mt-1 leading-snug truncate">{kpis.softSub}</div>
        </div>
        <div className="bg-white border border-black/[0.08] rounded-[13px] p-[15px] min-w-0">
          <div className="text-[10.5px] text-[#8B8B92] font-medium truncate">{t("skills.kpis.verified")}</div>
          <div className="text-[22px] font-bold tracking-[-0.45px] text-[#17171A] mt-1">
            {toArabicDigits(kpis.verifiedLabel)}
          </div>
          <div className="text-[10px] text-[#A0A0A7] mt-1 leading-snug">
            {t("skills.kpis.verificationCoverage", { pct: formatPercent(kpis.verifiedPct) })}
          </div>
        </div>
      </div>

      {/* BEYOND MOCK: evaluations history */}
      {skillEvaluations.length > 0 && (
        <section className="bg-white border border-black/[0.08] rounded-[14px] p-[18px]">
          <div className="text-[14px] font-bold tracking-[-0.15px] text-[#252529]">
            {t("skills.evaluations.title")}
          </div>
          <div className="text-[11.5px] text-[#8B8B92] leading-normal mt-[3px] mb-3.5">
            {t("skills.evaluations.subtitle")}
          </div>
          <div className="flex flex-col">
            {skillEvaluations.map((ev, idx) => (
              <div
                key={ev.id}
                className={cn(
                  "flex items-start justify-between gap-4 py-3",
                  idx < skillEvaluations.length - 1 && "border-b border-black/[0.055]"
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[12.5px] font-semibold text-[#2F2F34]">
                      {ev.skills?.name || t("skills.skillFallback")}
                    </span>
                    <span className="min-w-[28px] h-6 px-1.5 rounded-md bg-[#FDECE3] text-[#B84A1D] inline-flex items-center justify-center text-[10px] font-extrabold">
                      L{toArabicDigits(ev.score)}
                    </span>
                  </div>
                  {ev.comments && (
                    <p className="text-[10.5px] text-[#8B8B92] mt-1 leading-snug">"{ev.comments}"</p>
                  )}
                </div>
                <span className="text-[10px] text-[#96969C] whitespace-nowrap shrink-0">
                  {t("skills.evaluations.by", { name: ev.evaluator?.full_name || t("skills.evaluations.admin") })}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Add / Update Skill Modal — wired (mock was toast-only) */}
      <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
        <DialogContent className="sm:max-w-md rounded-[13px] border-black/[0.075] p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-5 py-4 border-b border-black/[0.06]">
            <DialogTitle className="text-[15px] font-bold text-[#17171A]">{t("skills.modal.title")}</DialogTitle>
          </DialogHeader>

          <div className="px-5 py-4 space-y-3.5">
            <div>
              <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                {t("skills.modal.selectSkill")}
              </div>
              <Select value={selectedSkillId} onValueChange={setSelectedSkillId}>
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue placeholder={t("skills.modal.chooseSkill")} />
                </SelectTrigger>
                <SelectContent>
                  {allSkills.map((sk) => (
                    <SelectItem key={sk.id} value={sk.id}>
                      {sk.name} ({categoryLabel(sk.category)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                {t("skills.modal.proficiencyLevel")}
              </div>
              <Select
                value={String(selectedLevel)}
                onValueChange={(val) => setSelectedLevel(Number(val) as ProficiencyLevel)}
              >
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {([1, 2, 3, 4, 5] as ProficiencyLevel[]).map((lvl) => (
                    <SelectItem key={lvl} value={String(lvl)}>
                      {t("skills.modal.levelOption", { level: toArabicDigits(lvl), label: levelLabel(lvl) })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isAdmin && (
              <div>
                <div className="text-[9px] font-semibold text-[#A0A0A7] mb-1 uppercase tracking-wide">
                  {t("skills.modal.adminNote")}
                </div>
                <Input
                  placeholder={t("skills.modal.adminNotePlaceholder")}
                  value={evalComment}
                  onChange={(e) => setEvalComment(e.target.value)}
                  className="h-9 text-[12px]"
                />
              </div>
            )}
          </div>

          <DialogFooter className="px-5 py-3.5 border-t border-black/[0.06] sm:justify-end gap-2">
            <Button variant="outline" onClick={() => setAddModalOpen(false)} className="h-9 text-[12px]">
              {t("skills.modal.cancel")}
            </Button>
            <Button
              onClick={handleSaveSkill}
              disabled={!selectedSkillId}
              className="h-9 text-[12px] rounded-[10px] bg-[#EB5A1E] hover:bg-[#C64715] text-white"
            >
              {t("skills.modal.saveSkill")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
