// Notifications page of the admin portal. The page itself (pages/Notifications) prepares the list.
import { Fragment, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toArabicDigits } from "@/lib/formatters";
import { Btn, Drawer, Empty, Head, I, IconBtn, Pill, Seg, Stats, num, tx } from "./kit";

type Note = { id: string; title: string; message: string; category: string; read: boolean; dateGroupLabel: string; relativeTime: string; tone: string; type: string };
const SIZE = 20, NEEDS = ["Leave", "Tasks"];
const icon = (n: Note) => /blocker/.test(n.type) ? "alert" : /completed|resolved/.test(n.type) ? "check" : /remote|wfh/.test(n.type) ? "home" : ({ Leave: "calendar", Tasks: "briefcase", Projects: "layers", Attendance: "clock", System: "megaphone" } as Record<string, string>)[n.category] || "bell";

export function NotificationsView({ notes, loading, setRead, readAll, target }: { notes: Note[]; loading: boolean; setRead: (id: string, read: boolean) => void; readAll: () => void; target: (n: any) => { label: string; path: string } }) {
  const nav = useNavigate(), [mode, setMode] = useState("All"), [cat, setCat] = useState(""), [q, setQ] = useState(""), [pg, setPg] = useState(1), [open, setOpen] = useState<Note | null>(null);
  const unread = notes.filter((n) => !n.read), k = q.trim().toLowerCase();
  const list = notes.filter((n) => (mode === "All" || (mode === "Unread" ? !n.read : NEEDS.includes(n.category))) && (!cat || n.category === cat) && (!k || `${n.title} ${n.message}`.toLowerCase().includes(k)));
  const pages = Math.max(1, Math.ceil(list.length / SIZE)), p = Math.min(pg, pages), start = (p - 1) * SIZE, shown = list.slice(start, start + SIZE), from = Math.max(1, Math.min(p - 2, pages - 4));
  const first = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPg(1); };
  const page = (n: number, l: string, i: string) => <button type="button" className="page-num" title={tx(l)} aria-label={tx(l)} disabled={n < 1 || n > pages} onClick={() => setPg(n)}><I n={i} sm /></button>;
  const go = open && target(open);
  return (
    <div className="z1">
      <Head t="Notifications" s="Updates, reminders and actions across your workspace."><Btn l="Mark all as read" i="checkcircle" disabled={!unread.length} on={readAll} /><Btn l="Preferences" i="settings" on={() => nav("/settings?section=notifications")} /></Head>
      <Stats items={[{ l: "Total notifications", v: notes.length, s: "All records", i: "bell", t: "blue" }, { l: "Unread", v: unread.length, s: "Requires review", i: "mail", t: "orange" }, { l: "Action required", v: unread.filter((n) => NEEDS.includes(n.category)).length, s: "Unread approval or task alerts", i: "flag", t: "red" }]} />
      <div className="section-gap card">
        <div className="table-toolbar"><Seg nav items={[{ l: "All", i: "layers" }, { l: "Unread", i: "mail" }, { l: "Action required", i: "flag" }]} cur={mode} on={first(setMode)} /><span className="spacer" /><div className="searchbox"><I n="search" /><input type="search" aria-label={tx("Search notifications")} placeholder={tx("Search notifications...")} value={q} onChange={(e) => first(setQ)(e.target.value)} /></div>
          <select className="select" aria-label={tx("Category")} value={cat} onChange={(e) => first(setCat)(e.target.value)}><option value="">{tx("All categories")}</option>{["Tasks", "Leave", "Attendance", "Projects", "System"].map((c) => <option key={c} value={c}>{tx(c)}</option>)}</select></div>
        {shown.map((n, i) => <Fragment key={n.id}>{n.dateGroupLabel !== shown[i - 1]?.dateGroupLabel && <div className="notification-date">{tx(n.dateGroupLabel)}</div>}
          <div className={`notification-row ${n.read ? "" : "unread"}`} onClick={() => { if (!n.read) setRead(n.id, true); setOpen(n); }}><div className={`notification-icon ${n.category === "Leave" ? "green" : n.tone}`}><I n={icon(n)} /></div><div className="grow"><h4><button type="button">{n.title}</button></h4><p>{n.message}</p><small style={{ display: "block", marginTop: 5 }}>{tx(n.category)} · {n.relativeTime}</small></div>{!n.read && <span className="notice-dot" />}<span onClick={(e) => e.stopPropagation()}><IconBtn l={n.read ? "Mark as unread" : "Mark as read"} i={n.read ? "mail" : "check"} on={() => setRead(n.id, !n.read)} /></span></div></Fragment>)}
        {!shown.length && (loading ? <Empty t="Loading..." i="bell" /> : <Empty t="You are all caught up" s="No notifications match these filters." i="bell" />)}
        <div className="table-footer"><span className="page-info">{tx("Showing {{a}}–{{b}} of {{n}} notifications", { a: list.length ? start + 1 : 0, b: Math.min(start + SIZE, list.length), n: list.length })}</span><div className="pager">{page(p - 1, "Previous page", "left")}{Array.from({ length: Math.min(5, pages) }, (_, i) => from + i).map((i) => <button key={i} type="button" className={`page-num ${i === p ? "active" : ""}`} aria-current={i === p ? "page" : undefined} onClick={() => setPg(i)}>{num(i)}</button>)}{page(p + 1, "Next page", "right")}</div></div>
      </div>
      {open && go && <Drawer center t={toArabicDigits(open.title)} onClose={() => setOpen(null)} foot={<><Btn l="Close" on={() => setOpen(null)} /><Btn l={go.label} i="arrowright" c="primary" on={() => nav(go.path)} /></>}><div className="flex"><Pill l={open.category} t="" dot={false} /><small>{open.relativeTime}</small></div><p style={{ margin: "18px 0" }}>{open.message}</p></Drawer>}
    </div>
  );
}
