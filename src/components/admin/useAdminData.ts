// Read-only data shared by the admin screens.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { getPKTDateString } from "@/hooks/useWorkSettings";

/** Reads every row, past the API's 1000-row cap. `q` must build a fresh query each time. */
export async function fetchAll<T = any>(q: () => any): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().order("id").range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

/** Everyone in the company, by id: names, departments and pictures for tables and cards. */
export function usePeople() {
  const { profile } = useAuth();
  const { data } = useQuery({
    queryKey: ["admin-people", profile?.tenant_id],
    queryFn: () => fetchAll(() => supabase.from("users").select("id, full_name, translations, department, designation, role, status, join_date, avatar_url" as any)),
    enabled: profile?.role === "admin",
    staleTime: 60000,
  });
  return useMemo(() => ({ list: data || [], by: new Map((data || []).map((u: any) => [u.id, u])) as Map<string, any> }), [data]);
}

export type ProjectMetric = { total: number; done: number; pct: number; health: string | null; manager: any; all: any[] };
const NONE: ProjectMetric = { total: 0, done: 0, pct: 0, health: null, manager: null, all: [] };

/** Same rule as scheduleHealth() on the project page: more than half of open tasks overdue = delayed. */
export function projectHealth(p: { status?: string | null }, tasks: { due_date?: string | null }[], open: { due_date?: string | null }[], today: string) {
  if (p.status === "completed") return "completed";
  if (!tasks.some((t) => t.due_date)) return null;
  const over = open.filter((t) => t.due_date && t.due_date < today).length;
  return over * 2 > open.length ? "delayed" : over ? "at_risk" : "on_track";
}

/** Progress, health, manager and team of every project. */
// ponytail: dependency conflicts need each task's status history, so only the project page counts them.
export function useProjectMetrics(enabled = true) {
  const people = usePeople();
  const { profile } = useAuth();
  const { data } = useQuery({
    queryKey: ["admin-project-metrics", profile?.tenant_id],
    queryFn: async () => {
      const [projects, members, tasks, statuses] = await Promise.all([
        fetchAll(() => supabase.from("projects").select("id, name, status, client_id, translations, end_date, created_at" as any)),
        fetchAll(() => supabase.from("project_members").select("id, project_id, user_id, project_roles(name)").is("removed_at", null)),
        fetchAll(() => supabase.from("tasks").select("id, project_id, status_id, completed_at, due_date")),
        fetchAll(() => supabase.from("workflow_statuses").select("id, category")),
      ]);
      return { projects, members, tasks, statuses };
    },
    enabled: enabled && profile?.role === "admin",
    staleTime: 30000,
  });
  return useMemo(() => {
    const today = getPKTDateString(), by = new Map<string, ProjectMetric>();
    const doneIds = new Set((data?.statuses || []).filter((s: any) => s.category === "done").map((s: any) => s.id));
    const group = (rows: any[] = []) => { const m = new Map<string, any[]>(); rows.forEach((r) => { const l = m.get(r.project_id); if (l) l.push(r); else m.set(r.project_id, [r]); }); return m; };
    const tasks = group(data?.tasks), members = group(data?.members);
    for (const p of data?.projects || []) {
      const ts = tasks.get(p.id) || [], open = ts.filter((t: any) => !t.completed_at && !doneIds.has(t.status_id)), ms = members.get(p.id) || [];
      const lead = ms.find((m: any) => m.project_roles?.name === "Project Manager" || people.by.get(m.user_id)?.role === "project_manager");
      const done = ts.length - open.length;
      by.set(p.id, { total: ts.length, done, pct: ts.length ? Math.round((done / ts.length) * 100) : 0, health: projectHealth(p, ts, open, today), manager: people.by.get(lead?.user_id) || null, all: ms.map((m: any) => people.by.get(m.user_id)).filter((u: any) => u && !String(u.role).startsWith("client")) });
    }
    const projects = data?.projects || [], active = projects.filter((p: any) => p.status === "active");
    const risky = (id: string) => ["at_risk", "delayed"].includes(by.get(id)?.health || "");
    return { projects, active, members: data?.members || [], get: (id: string) => by.get(id) || NONE, risky, atRisk: active.filter((p: any) => risky(p.id)).length };
  }, [data, people]);
}
