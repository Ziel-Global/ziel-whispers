// Skills tab of a user profile in the Ziel One admin design. Data and saving come from EmployeeSkillsTab.
import { useState, type FormEvent } from "react";
import type { ProficiencyLevel } from "@/types/skills";
import { formatPercent, toArabicDigits } from "@/lib/formatters";
import { Btn, Card, Drawer, Empty, IconBtn, PBar, Pill, Stats, num, tx } from "./kit";

type Skill = { id: string; name: string; category: string; level: ProficiencyLevel; verified: boolean; updated: string };
type Props = {
  skills: Skill[]; loading: boolean; canVerify: boolean;
  dictionary: { id: string; name: string; category: string }[];
  kpis: { technicalCount: number; techAvg: string; domainCount: number; domainSub: string; softCount: number; softSub: string; verifiedLabel: string; verifiedPct: number };
  evaluations: { id: string; score: number; comments?: string; skills?: { name: string }; evaluator?: { full_name?: string } }[];
  categoryLabel: (c?: string) => string; levelLabel: (l: ProficiencyLevel) => string;
  onSave: (skillId: string, level: ProficiencyLevel, evaluate: boolean, note: string) => Promise<void>;
  onRemove: (skillId: string) => Promise<void>;
};

export function SkillsView({ skills, loading, canVerify, dictionary, kpis: k, evaluations, categoryLabel, levelLabel, onSave, onRemove }: Props) {
  // null = closed; without `skill` the popup adds a new one
  const [form, setForm] = useState<{ skill?: Skill } | null>(null);
  return (
    <div className="z1"><div className="stack">
      <Card t="Skills inventory" s="Skills and verified proficiency levels" a={<Btn l="Add skill" i="plus" c="primary sm" on={() => setForm({})} />}>
        {skills.map((s) => (
          <div key={s.id} className="list-row">
            <div className="grow"><h4>{s.name}</h4><small>{categoryLabel(s.category)} · {s.updated}</small></div>
            <div style={{ width: 130 }}><div className="between" style={{ marginBottom: 5 }}><small>{tx("Proficiency")}</small><strong>{toArabicDigits(`${s.level}/5`)}</strong></div><PBar v={s.level * 20} /></div>
            <Pill l={s.verified ? "Verified" : "Pending"} t={s.verified ? "green" : "amber"} />
            <IconBtn l="Edit skill" i="edit" on={() => setForm({ skill: s })} />
          </div>
        ))}
        {!skills.length && <Empty t={loading ? "Loading..." : "No skills yet"} i="star" />}
      </Card>
      <Stats items={[
        { l: "Technical skills", v: k.technicalCount, s: tx("Average level {{n}}", { n: toArabicDigits(k.techAvg) }), i: "star", t: "orange" },
        { l: "Domain skills", v: k.domainCount, s: k.domainSub, i: "briefcase", t: "purple" },
        { l: "Soft skills", v: k.softCount, s: k.softSub, i: "users", t: "blue" },
        { l: "Verified skills", v: toArabicDigits(k.verifiedLabel), s: tx("{{n}} verified", { n: formatPercent(k.verifiedPct) }), i: "check", t: "green" },
      ]} />
      {evaluations.length > 0 && (
        <Card t="Skill evaluations" s="Verified by an administrator">
          {evaluations.map((e) => <div key={e.id} className="list-row"><div className="grow"><h4>{e.skills?.name || "—"}</h4><small>{[e.comments, e.evaluator?.full_name].filter(Boolean).join(" · ") || "—"}</small></div><strong>{num(`${e.score}/5`)}</strong></div>)}
        </Card>
      )}
      {form && <SkillForm skill={form.skill} {...{ canVerify, dictionary, categoryLabel, levelLabel, onSave, onRemove }} onClose={() => setForm(null)} />}
    </div>
    </div>
  );
}

function SkillForm({ skill, canVerify, dictionary, categoryLabel, levelLabel, onSave, onRemove, onClose }: { skill?: Skill; onClose: () => void } & Pick<Props, "canVerify" | "dictionary" | "categoryLabel" | "levelLabel" | "onSave" | "onRemove">) {
  const [id, setId] = useState(skill?.id || ""), [cat, setCat] = useState(skill?.category || ""), [level, setLevel] = useState<ProficiencyLevel>(skill?.level || 3);
  const [verified, setVerified] = useState(!!skill?.verified), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<void>) => { setBusy(true); await job(); onClose(); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // an already verified skill gets another evaluation only when a note is written
    run(() => onSave(id, level, verified && (!skill?.verified || !!note.trim()), note));
  };
  return (
    <Drawer center t={skill ? "Edit skill" : "Add skill"} onClose={onClose} foot={<>
      {skill && <><Btn l="Remove skill" i="trash" c="danger" disabled={busy} on={() => run(() => onRemove(skill.id))} /><span className="spacer" /></>}
      <Btn l="Cancel" on={onClose} /><button type="submit" form="skill-form" className="btn primary" disabled={busy}>{tx("Save skill")}</button>
    </>}>
      <form id="skill-form" onSubmit={submit}><div className="form-grid">
        <div className="field"><label htmlFor="sk-name">{tx("Skill name")} <span className="required">*</span></label>
          <select id="sk-name" className="select" required disabled={!!skill} value={id} onChange={(e) => { setId(e.target.value); setCat(dictionary.find((x) => x.id === e.target.value)?.category || cat); }}>
            <option value="">{tx("Select a skill")}</option>
            {skill && <option value={skill.id}>{skill.name}</option>}
            {!skill && dictionary.filter((x) => !cat || x.category === cat).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select></div>
        <div className="field"><label htmlFor="sk-cat">{tx("Category")}</label>
          <select id="sk-cat" className="select" disabled={!!skill} value={cat} onChange={(e) => { setCat(e.target.value); setId(""); }}>
            <option value="">{tx("All categories")}</option>
            {[...new Set([...dictionary.map((x) => x.category), cat])].filter(Boolean).map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
          </select></div>
        <div className="field"><label htmlFor="sk-level">{tx("Proficiency")}</label>
          <select id="sk-level" className="select" value={level} onChange={(e) => setLevel(+e.target.value as ProficiencyLevel)}>{([1, 2, 3, 4, 5] as ProficiencyLevel[]).map((l) => <option key={l} value={l}>{toArabicDigits(l)} – {levelLabel(l)}</option>)}</select></div>
        {canVerify && <div className="field"><label htmlFor="sk-status">{tx("Verification")}</label>
          <select id="sk-status" className="select" disabled={skill?.verified} value={verified ? "Verified" : "Pending"} onChange={(e) => setVerified(e.target.value === "Verified")}><option value="Pending">{tx("Pending")}</option><option value="Verified">{tx("Verified")}</option></select></div>}
        {canVerify && verified && <div className="field full"><label htmlFor="sk-note">{tx("Verification note")}</label><input id="sk-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} /></div>}
      </div></form>
    </Drawer>
  );
}
