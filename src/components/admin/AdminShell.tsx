// Side menu and top bar of the admin portal (Ziel One design). Other roles use AppSidebar and TopBar.
import { Fragment, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSidebar } from "@/components/ui/sidebar";
import { ActiveTimersPopover } from "@/components/task-timer/ActiveTimersPopover";
import { useNotifications } from "@/lib/notifications";
import { useTenantFeatures, type TenantFeatures } from "@/lib/tenantFeatures";
import { toSlug } from "@/lib/utils";
import { LOGO } from "./art";
import { Avt, I, IconBtn, Menu, loc, num, taskRef, tx, useForms, type Item } from "./kit";

type Nav = { l: string; i: string; u: string; need?: keyof TenantFeatures };
const NAV: [string, Nav[]][] = [
  ["Workspace", [{ l: "Dashboard", i: "dashboard", u: "/" }]],
  ["People & operations", [{ l: "Users", i: "users", u: "/employees" }, { l: "Attendance", i: "clock", u: "/attendance" }, { l: "Daily Logs", i: "file", u: "/logs/all", need: "logs" }, { l: "Team Activity", i: "team", u: "/team-activity", need: "logs" }, { l: "Leave Management", i: "calendar", u: "/leave/requests", need: "leave" }]],
  ["Delivery", [{ l: "Projects", i: "briefcase", u: "/projects", need: "projects" }, { l: "Clients", i: "building", u: "/clients", need: "clients" }]],
  ["Analytics & BI", [{ l: "Executive Control Room", i: "chart", u: "/analytics", need: "analytics" }, { l: "Department Hub", i: "layers", u: "/analytics/department", need: "analytics" }, { l: "Team Operations Deck", i: "team", u: "/analytics/team", need: "analytics" }]],
  ["Tools", [{ l: "Reports", i: "report", u: "/reports" }, { l: "Announcements", i: "megaphone", u: "/announcements", need: "announcements" }, { l: "Notifications", i: "bell", u: "/notifications", need: "notifications" }]],
  ["System", [{ l: "Settings", i: "settings", u: "/settings" }, { l: "Workflow", i: "workflow", u: "/workflow-templates", need: "workflow" }, { l: "Audit Log", i: "shield", u: "/audit", need: "audit" }]],
];
const isOn = (path: string, u: string) => (u === "/" ? path === "/" || path === "/dashboard" : u === "/analytics" ? path === u : path === u || path.startsWith(u + "/"));
const useNav = () => { const f = useTenantFeatures(); return NAV.map(([g, l]) => [g, l.filter((x) => !x.need || f[x.need])] as [string, Nav[]]).filter(([, l]) => l.length); };
const useShell = () => { const { state, toggleSidebar, openMobile, setOpenMobile } = useSidebar(); return { toggleSidebar, openMobile, setOpenMobile, cls: `z1 shell ${state === "collapsed" ? "collapsed" : ""} ${openMobile ? "mobile-open" : ""}` }; };
const useSignOut = () => { const { signOut } = useAuth(), nav = useNavigate(); return async () => { await signOut(); nav("/login", { replace: true }); }; };

/** Pages that use the new design from top to bottom, dialogs included (see .ziel-admin in admin.css). */
export const isNewLook = (path: string) => path === "/" || /^\/(dashboard|employees|projects|clients|notifications)(\/|$)|^\/(attendance|logs\/all|leave\/requests)\/?$/.test(path);

export function AdminSidebar() {
  const s = useShell(), nav = useNavigate(), { pathname } = useLocation(), { user, profile, tenant, branding } = useAuth(), signOut = useSignOut(), groups = useNav(), features = useTenantFeatures(), { unreadCount } = useNotifications();
  const name = loc(profile) || "Admin", org = tenant?.name || branding?.appName || tx("Organisation");
  const { data: pending = 0 } = useQuery({
    queryKey: ["pending-leave-count"],
    queryFn: async () => {
      const r = await Promise.all((["leave_requests", "remote_work_requests"] as const).map((x) => supabase.from(x).select("id", { count: "exact", head: true }).eq("status", "pending")));
      r.forEach((x) => { if (x.error) throw x.error; });
      return r.reduce((n, x) => n + (x.count || 0), 0);
    },
    enabled: features.leave,
    refetchInterval: 30000,
  });
  const { data: news = 0 } = useQuery({
    queryKey: ["unread-announcements", user?.id],
    queryFn: async () => {
      const [{ data: all }, { data: read }] = await Promise.all([supabase.from("announcements").select("id").lte("publish_at", new Date().toISOString()), supabase.from("announcement_reads").select("announcement_id").eq("user_id", user!.id)]);
      const seen = new Set((read || []).map((r) => r.announcement_id));
      return (all || []).filter((a) => !seen.has(a.id)).length;
    },
    enabled: !!user?.id && features.announcements,
    refetchInterval: 60000,
  });
  const badge: Record<string, number> = { "/leave/requests": pending, "/announcements": news, "/notifications": unreadCount };
  const go = (u: string) => { nav(u); s.setOpenMobile(false); };
  return (
    <div className={s.cls} style={{ display: "contents" }}>
      {s.openMobile && <div className="side-shade" onClick={() => s.setOpenMobile(false)} />}
      <aside className="sidebar">
        <div className="logo" dangerouslySetInnerHTML={{ __html: LOGO }} />
        <Menu cls="workspace-select" items={[{ i: "building", l: tx("{{name}} – Admin", { name: org }), on: () => go("/") }, { i: "settings", l: "Organisation settings", on: () => go("/settings") }]}>
          {branding?.logoUrl ? <img className="ws-icon" src={branding.logoUrl} alt="" style={{ objectFit: "contain", background: "#fff" }} /> : <span className="ws-icon">{org.split(" ").map((x) => x[0]).join("").slice(0, 2)}</span>}
          <div className="grow truncate"><strong style={{ fontSize: 12 }}>{org}</strong><small style={{ display: "block", marginTop: 3 }}>{tx("Organisation")}</small></div><I n="down" sm />
        </Menu>
        <nav className="nav-scroll">{groups.map(([g, l]) => <Fragment key={g}><div className="nav-group">{tx(g)}</div>{l.map((x) => <button key={x.u} type="button" title={tx(x.l)} className={`nav-btn ${isOn(pathname, x.u) ? "active" : ""}`} aria-current={isOn(pathname, x.u) ? "page" : undefined} onClick={() => go(x.u)}><I n={x.i} /><span>{tx(x.l)}</span>{badge[x.u] > 0 && <span className="nav-count nav-accent-count">{num(badge[x.u])}</span>}</button>)}</Fragment>)}</nav>
        <div className="side-footer"><Avt n={name} src={(profile as any)?.avatar_url} /><div className="grow truncate"><strong style={{ fontSize: 12 }}>{name}</strong><small style={{ display: "block", marginTop: 2 }}>{tx("Administrator")}</small></div>
          <Menu cls="icon-btn" label="Account" items={[{ i: "user", l: "Account settings", on: () => go("/profile") }, null, { i: "logout", l: "Sign out", on: signOut }]}><I n="more" /></Menu></div>
      </aside>
    </div>
  );
}

/** Names for the search box and the page path. */
function useDirectory() {
  const { profile } = useAuth(), f = useTenantFeatures();
  const { data } = useQuery({
    queryKey: ["admin-directory", profile?.tenant_id],
    queryFn: async () => {
      const read = async (table: "users" | "projects" | "clients", name: string) => { const { data, error } = await supabase.from(table).select(`id, ${name}, translations` as any).order(name); if (error) throw error; return (data || []) as any[]; };
      const [users, projects, clients] = await Promise.all([read("users", "full_name"), f.projects ? read("projects", "name") : [], f.clients ? read("clients", "name") : []]);
      return { users, projects, clients };
    },
    staleTime: 60000,
  });
  return data || { users: [], projects: [], clients: [] };
}

const LANGS: Record<string, string> = { en: "English", ar: "العربية", fr: "Français" };
export function AdminTopBar() {
  const s = useShell(), nav = useNavigate(), { pathname, search } = useLocation(), { profile } = useAuth(), signOut = useSignOut(), f = useTenantFeatures(), { unreadCount } = useNotifications(), pages = useNav().flatMap(([, l]) => l), dir = useDirectory(), forms = useForms();
  const { language, availableLanguages, canSwitchLanguage, setLanguage } = useLanguage();
  const [open, setOpen] = useState(false), [q, setQ] = useState("");
  const name = loc(profile) || "Admin", [area, id] = pathname.split("/").filter(Boolean), page = pages.find((x) => isOn(pathname, x.u));
  const leaf = area === "clients" ? loc(dir.clients.find((c) => c.id === new URLSearchParams(search).get("client")), "name") : !id || (area !== "projects" && area !== "employees") ? "" : id === "new" ? tx(area === "projects" ? "New project" : "New user") : area === "projects" ? loc(dir.projects.find((p) => toSlug(p.name) === id || p.id === id), "name") : loc(dir.users.find((u) => u.id === id));
  const task = area === "projects" && new URLSearchParams(search).get("view");
  const title = page ? tx(page.l) : area === "profile" ? tx("Account settings") : "";
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); } if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, []);
  const found = !open ? [] : [
    ...pages.map((x) => [tx(x.l), x.i, x.u, "Page"]), ...dir.users.map((u) => [loc(u), "user", `/employees/${u.id}`, "User"]),
    ...dir.projects.map((p) => [loc(p, "name"), "briefcase", `/projects/${toSlug(p.name)}`, "Project"]), ...dir.clients.map((c) => [loc(c, "name"), "building", `/clients?client=${c.id}`, "Client"]),
  ].filter((r) => r[0].toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  const pick = (u?: string) => { if (!u) return; setOpen(false); setQ(""); nav(u); };
  const create: (Item | false)[] = [
    f.projects && { i: "plus", l: "New task", on: () => forms.open("task") }, f.projects && { i: "briefcase", l: "New project", on: () => forms.open("project") }, { i: "users", l: "New user", on: () => forms.open("user") },
    f.announcements && { i: "megaphone", l: "Announcement", on: () => nav("/announcements") }, f.logs && { i: "clock", l: "Log time", on: () => forms.open("log") },
  ];
  return (
    <div className={s.cls} style={{ display: "contents" }}>
      <header className="topbar">
        <IconBtn c="mobile-nav" l="Open navigation" i="menu" on={() => s.setOpenMobile(!s.openMobile)} /><IconBtn c="desktop-toggle" l="Collapse sidebar" i="sidebar" on={s.toggleSidebar} />
        <div className="crumb">{leaf ? <button type="button" className="muted truncate" onClick={() => nav(`/${area}`)}>{title}</button> : <span className="truncate">{tx("Workspace")}</span>}<I n="right" sm />{task ? <><button type="button" className="muted truncate" onClick={() => nav(pathname)}>{leaf}</button><I n="right" sm /><span className="truncate">{taskRef(task)}</span></> : <span className="truncate">{leaf || title}</span>}</div><span className="spacer" />
        <button type="button" className="global-search" onClick={() => setOpen(true)}><I n="search" /><span className="grow">{tx("Search anything...")}</span><span className="kbd">Ctrl K</span></button>
        <Menu cls="icon-btn primary" label="Quick create" items={create.filter(Boolean) as Item[]}><I n="plus" /></Menu>
        {canSwitchLanguage && <Menu cls="btn sm" label="Language" items={availableLanguages.map((l) => ({ i: l === language ? "check" : "globe", l: LANGS[l], on: () => setLanguage(l) }))}><I n="globe" />{LANGS[language]}</Menu>}
        <ActiveTimersPopover />{f.notifications && <button type="button" className="icon-btn" title={tx("Notifications")} aria-label={tx("Notifications")} onClick={() => nav("/notifications")}><I n="bell" />{unreadCount > 0 && <span className="dot" />}</button>}
        <span style={{ height: 27, width: 1, background: "var(--line)", marginInlineStart: 2 }} />
        <Menu cls="top-user" items={[{ i: "user", l: "Account settings", on: () => nav("/profile") }, ...(f.notifications ? [{ i: "bell", l: "Notifications", on: () => nav("/notifications") }] : []), null, { i: "logout", l: "Sign out", on: signOut }]}><Avt n={name} src={(profile as any)?.avatar_url} /><span className="user-name" style={{ textAlign: "start" }}><strong style={{ fontSize: 12 }}>{name}</strong><small style={{ display: "block", marginTop: 2 }}>{tx("Workspace")}</small></span><I n="down" sm /></Menu>
        {open && createPortal(<div className="z1"><div className="overlay" onClick={() => setOpen(false)}><section className="modal command" role="dialog" aria-modal="true" aria-label={tx("Search")} onClick={(e) => e.stopPropagation()}>
          <form className="command-search" onSubmit={(e) => { e.preventDefault(); pick(found[0]?.[2]); }}><I n="search" /><input type="text" autoFocus aria-label={tx("Search anything...")} placeholder={tx("Search anything...")} value={q} onChange={(e) => setQ(e.target.value)} /></form>
          <div className="command-list">{found.map((r) => <button key={r[2] + r[0]} type="button" className="command-result" onClick={() => pick(r[2])}><I n={r[1]} />{r[0]}<small>{tx(r[3])}</small></button>)}{!found.length && <div className="muted" style={{ padding: 14 }}>{tx("No records found")}</div>}</div>
        </section></div></div>, document.body)}
      </header>
    </div>
  );
}

/** Shell of the admin portal: marks the page body so dialogs opened from new screens match them. */
export function useAdminSkin(on: boolean) {
  const { pathname, search } = useLocation(), active = on && (isNewLook(pathname) || new URLSearchParams(search).has("form"));
  useEffect(() => { document.body.classList.toggle("ziel-admin", active); return () => document.body.classList.remove("ziel-admin"); }, [active]);
}
