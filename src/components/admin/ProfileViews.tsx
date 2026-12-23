// User profile page of the admin portal: header, tabs and the cards above the existing forms.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useLanguage } from "@/contexts/LanguageContext";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useDepartments } from "@/hooks/useDepartments";
import { getPKTDateString, useWorkSettings } from "@/hooks/useWorkSettings";
import type { useEmployeeProfileData } from "@/hooks/useEmployeeProfileData";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { toArabicDigits } from "@/lib/formatters";
import { Avt, Btn, Card, Empty, I, Menu, Pill, RecordHead, RecordTop, Row, Stats, Tabs, cap, hrs, loc, modeLabel, num, pc, tx, type Stat } from "./kit";
import { usePeople } from "./useAdminData";

export function ProfileTop({ d, onBack, onEdit }: { d: ReturnType<typeof useEmployeeProfileData>; onBack: () => void; onEdit: () => void }) {
  const e: any = d.employee, { t } = useTranslation(["employees", "common"]), { getDepartmentLabel } = useDepartments(), { language } = useLanguage(), [ask, setAsk] = useState<"oversight" | "deactivate" | null>(null), over = e.is_oversight, off = e.status !== "active" && e.status !== "pending";
  return (
    <div className="z1">
      <RecordTop back="Back to users" label={d.isClientMember ? "Client member profile" : "Employee profile"} onBack={onBack} />
      <RecordHead t={loc(e)} sub={[loc(e, "designation"), getDepartmentLabel(e.department, language)].filter(Boolean).join(" · ")} id={<Avt n={loc(e)} src={e.avatar_url} s="xl" />} badges={<Pill l={cap(e.status)} />} meta={[["mail", e.email], ...(e.phone ? [["phone", <bdi key="p" dir="ltr">{num(e.phone)}</bdi>] as [string, any]] : [])]}>
        <Btn l="Edit profile" i="edit" on={onEdit} />
        {d.isAdmin && !d.isOwnProfile && <Menu cls="btn" items={[...(!d.isClientMember ? [{ i: "eye", l: over ? "Remove oversight" : "Mark as Oversight", on: () => setAsk("oversight") }, null] : []), off ? { i: "shield", l: "Activate", on: d.handleReactivate } : { i: "shield", l: "Deactivate", on: () => setAsk("deactivate"), danger: true }]}><I n="more" />{tx("More")}</Menu>}
      </RecordHead>
      <ConfirmDialog open={ask === "oversight"} onOpenChange={(o) => !o && setAsk(null)} variant="default" title={t(over ? "employees:detail.removeOversightTitle" : "employees:detail.markOversightTitle")} description={t(over ? "employees:detail.removeOversightDesc" : "employees:detail.markOversightDesc")} confirmLabel={t(over ? "employees:detail.removeOversight" : "employees:detail.markAsOversight")} loading={d.togglingOversight} onConfirm={async () => { await d.handleOversightToggle(); setAsk(null); }} />
      <ConfirmDialog open={ask === "deactivate"} onOpenChange={(o) => !o && setAsk(null)} title={t(d.isClientMember ? "employees:detail.deactivateClientTitle" : "employees:detail.deactivateEmployeeTitle")} description={t("employees:detail.deactivateDesc")} confirmLabel={t("employees:detail.deactivate")} loading={d.deactivating} onConfirm={async () => { await d.handleDeactivate(); setAsk(null); }} />
    </div>
  );
}

const TABS = [{ k: "profile", l: "Profile", i: "user" }, { k: "skills", l: "Skills", i: "star" }, { k: "projects", l: "Projects", i: "briefcase" }, { k: "logs", l: "Work Logs", i: "file" }, { k: "logged-hours", l: "Logged Hours", i: "clock" }, { k: "log-edit-days", l: "Log Edit Days", i: "edit" }, { k: "access-controls", l: "Access Controls", i: "shield" }];
export const isProfileTab = (k: string | null) => TABS.some((t) => t.k === k);
export const ProfileTabs = ({ cur, on }: { cur: string; on: (k: string) => void }) => <div className="z1"><Tabs cur={cur} on={on} items={TABS} /></div>;

const Prop = ({ l, v }: { l: string; v: any }) => <div className="property"><span className="property-label">{tx(l)}</span><span className="property-value">{num(v || "—")}</span></div>;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function ProfileCards({ employee: e, projects, monthly, shift, onEdit }: { employee: any; projects: any[]; monthly?: { loggedHours: number; expectedHours: number }; /** Default shift, for people without their own. */ shift: [string, string]; onEdit: () => void }) {
  const people = usePeople(), f = useTenantFeatures(), { getDepartmentLabel } = useDepartments(), { language } = useLanguage(), { expectedDailyHours } = useWorkSettings(), today = getPKTDateString(), start = today.slice(0, 8) + "01";
  const { data } = useQuery({
    queryKey: ["admin-profile-cards", e.id, today],
    queryFn: async () => {
      const [att, logs, last] = await Promise.all([
        supabase.from("attendance").select("date, work_mode").eq("user_id", e.id).gte("date", start).not("clock_in", "is", null),
        supabase.from("daily_logs").select("log_date, hours").eq("user_id", e.id).gte("log_date", start).in("status", ["submitted", "approved"]),
        supabase.from("daily_logs").select("log_date, hours").eq("user_id", e.id).in("status", ["submitted", "approved"]).order("log_date", { ascending: false }).limit(1),
      ]);
      for (const r of [att, logs, last]) if (r.error) throw r.error;
      return { att: att.data || [], logs: logs.data || [], last: last.data?.[0] };
    },
  });
  const present = [...new Set((data?.att || []).map((a) => a.date))], logged = new Set((data?.logs || []).map((l) => l.log_date)), todays = (data?.logs || []).filter((l) => l.log_date === today).reduce((s, l) => s + Number(l.hours), 0), days: number[] = e.working_days_of_week || [], [a, b] = e.has_custom_shift ? [e.shift_start, e.shift_end] : [shift[0] || e.shift_start, shift[1] || e.shift_end];
  const active = projects.filter((p) => p.status === "active" || !p.status).length, last = data?.last, recent = [...projects].sort((x, y) => ((x.assigned_at || "") < (y.assigned_at || "") ? 1 : -1))[0];
  const stats: (Stat | false)[] = [f.logs && { l: "Utilisation", v: `${pc(monthly?.loggedHours ?? 0, monthly?.expectedHours ?? 0)}%`, s: "This month", i: "chart", t: "orange" }, f.projects && { l: "Projects", v: projects.length, s: "Assigned projects", i: "briefcase", t: "blue" }, f.logs && { l: "Hours logged", v: hrs(todays), s: "Today", i: "clock", t: "green" }, f.logs && { l: "Log compliance", v: `${pc(present.filter((d) => logged.has(d)).length, present.length)}%`, s: "This month", i: "checkcircle", t: "purple" }];
  const shown = stats.filter(Boolean) as Stat[];
  return (
    <div className="z1">
      {shown.length > 0 && <Stats items={shown} />}
      <div className={`grid2 ${shown.length ? "section-gap" : ""}`}>
        <Card t="Employment details" a={<Btn l="Edit" i="edit" c="sm" on={onEdit} />}><div className="task-details-card"><Prop l="Employee ID" v={String(e.id).slice(0, 8).toUpperCase()} /><Prop l="Department" v={getDepartmentLabel(e.department, language)} /><Prop l="Designation" v={loc(e, "designation")} /><Prop l="Employment type" v={e.employment_type && tx(e.employment_type[0].toUpperCase() + e.employment_type.slice(1))} /><Prop l="Reporting manager" v={loc(people.by.get(e.reports_to))} /><Prop l="Date joined" v={e.join_date} /><Prop l="Role" v={tx(e.role === "hr_manager" ? "HR Manager" : cap(e.role))} /></div></Card>
        <Card t="Working arrangements"><div className="task-details-card"><Prop l="Work mode" v={tx(modeLabel(data?.att.find((x) => x.date === today)?.work_mode))} /><Prop l="Schedule" v={days.join() === "1,2,3,4,5" ? tx("Monday – Friday") : days.map((x) => tx(DAYS[x % 7])).join(", ")} /><Prop l="Working hours" v={a && b ? `${a.slice(0, 5)}–${b.slice(0, 5)}` : ""} /><Prop l="Reminder" v={e.reminder_offset_minutes != null && tx("{{n}} min", { n: e.reminder_offset_minutes })} /><Prop l="Night shift" v={tx(e.is_night_shift ? "Yes" : "No")} />{f.logs && <Prop l="Overtime" v={tx(e.overtime_enabled ? "Yes" : "No")} />}<Prop l="Expected hours" v={tx("{{n}} hours / day", { n: expectedDailyHours })} /><Prop l="Time zone" v="Asia/Karachi" />{f.projects && <Prop l="Active projects" v={String(active)} />}{f.logs && <Prop l="Logged this month" v={tx("{{a}} of {{b}}", { a: hrs(Math.round(monthly?.loggedHours ?? 0)), b: hrs(Math.round(monthly?.expectedHours ?? 0)) })} />}</div></Card>
      </div>
      {(f.logs || f.projects) && <div className="section-gap"><Card t="Recent activity" s="Employment and work record updates">
        {last && <Row i="file" c="green" t={tx("Daily log submitted")} s={`${last.log_date === today ? tx("Today") : toArabicDigits(last.log_date)} · ${hrs(Number(last.hours))}`} r={<Pill l="Complete" />} />}
        {recent && <Row i="briefcase" c="blue" t={tx("Assigned to project")} s={`${toArabicDigits((recent.assigned_at || "").slice(0, 10))} · ${loc(recent, "name")}`} />}
        {!last && !recent && <Empty t="No activity yet" s="Updates will appear here as work progresses." i="message" />}</Card></div>}
    </div>
  );
}
