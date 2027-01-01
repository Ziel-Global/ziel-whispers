// Building blocks of the Ziel One admin design. Styles live in admin.css, scoped under .z1.
import { Fragment, useMemo, useState, type ReactNode } from "react";
import * as Dlg from "@radix-ui/react-dialog";
import * as Drop from "@radix-ui/react-dropdown-menu";
import { useSearchParams } from "react-router-dom";
import i18n from "@/i18n";
import { useAuth } from "@/contexts/AuthContext";
import { toArabicDigits } from "@/lib/formatters";
import { getLocalizedText } from "@/lib/localizedContent";
import { getAvatarUrl } from "@/lib/utils";
import { paths } from "./art";

/** The new admin look is for company admins only. Every other role keeps its own screens. */
export const useAdminUi = () => { const { profile, isSSA } = useAuth(); return profile?.role === "admin" && !isSSA; };

// ---- text
/** The English text is the key; Arabic and French live in locales/{ar,fr}/admin.json. */
export const tx = (s = "", v: Record<string, string | number> = {}): string =>
  s && String(i18n.t(s, { ns: "admin", keySeparator: false, nsSeparator: false, defaultValue: s, ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "number" ? toArabicDigits(x) : x])) } as any));
export const num = (v: ReactNode): ReactNode => {
  if (typeof v !== "number" && typeof v !== "string") return v;
  const s = toArabicDigits(v);
  // dates and phone numbers keep their left-to-right order inside Arabic text
  return s !== String(v) && /^\+?\d[\d\s:–-]+$/.test(String(v)) ? `\u202d${s}\u202c` : s;
};
/** Digits and hour units inside the generated chart markup, in the current language. */
export const chartText = (html: string) => html.replace(/>(\d+)(h?)</g, (_, n, h) => `>${h ? tx("{{n}}h", { n: +n }) : toArabicDigits(n)}<`).replace("Breakdown chart", tx("Breakdown chart"));
export const loc = (o: any, field = "full_name"): string => getLocalizedText(o?.[field], o?.translations, field);
export const cap = (s?: string | null) => (s || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
/** Short name of a task, made from its id. */
export const taskRef = (id: string) => "TASK-" + id.replace(/-/g, "").slice(0, 6).toUpperCase();
export const pc = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
export const hrs = (n: number) => tx("{{n}}h", { n: Math.round(n * 10) / 10 });
export const hm = (t?: string | null, timeZone?: string | null) => {
  if (!t) return "—";
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  try {
    return toArabicDigits(
      new Date(t).toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: tz,
      })
    );
  } catch {
    return toArabicDigits(
      new Date(t).toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })
    );
  }
};
export const modeLabel = (m?: string | null) => (m === "remote" || m === "wfh" ? "Remote" : m ? "On-site" : "—");

export function csv(name: string, rows: unknown[][]) {
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" }));
  a.href = url; a.download = name + ".csv"; a.click(); URL.revokeObjectURL(url);
}

// ---- small pieces
const FLIP = ["left", "right", "arrowright", "logout"];
export const I = ({ n, sm, lg }: { n: string; sm?: boolean; lg?: boolean }) => <svg className={`ico ${sm ? "sm" : lg ? "lg" : ""} ${FLIP.includes(n) ? "flip" : ""}`} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: (paths as any)[n] || paths.info }} />;
const tone = (label: string) => {
  const s = label.toLowerCase();
  if (/inactive|due later|not assessed|backlog|archived|low/.test(s)) return "";
  if (/completed|approved|present|on track|active|complete/.test(s)) return "green";
  if (/missed|at risk|delayed|rejected|absent|high/.test(s)) return "red";
  if (/pending|partial|medium|late|review|planned|on hold|flagged/.test(s)) return "amber";
  return /in progress/.test(s) ? "blue" : "";
};
export const Pill = ({ l, t, dot = true }: { l: string; t?: string; dot?: boolean }) => <span className={`pill ${t ?? tone(l)}`}>{dot && <i className="status-dot" />}{num(tx(l))}</span>;
const initials = (n: string) => n.split(" ").filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
export const Avt = ({ n, s = "", k = 0, src }: { n?: string | null; s?: string; k?: number; src?: string | null }) => {
  const name = n || "?", [bad, setBad] = useState(false);
  return <span className={`avatar ${s} t${(name.charCodeAt(0) + k) % 5}`} title={name}>{src && !bad ? <img src={getAvatarUrl(src)} alt="" onError={() => setBad(true)} /> : initials(name)}</span>;
};
export const PBar = ({ v, t = "" }: { v: number; t?: string }) => <div className={`progress ${t}`} title={toArabicDigits(`${Math.round(v)}%`)}><span style={{ width: `${Math.max(0, Math.min(100, v))}%` }} /></div>;
export const HEALTH: Record<string, string> = { on_track: "On track", at_risk: "At risk", delayed: "Delayed", completed: "Completed" };
export const HealthPill = ({ k }: { k?: string | null }) => <Pill l={HEALTH[k || ""] || "Not assessed"} />;
const ICON_TONES = ["orange", "purple", "blue", "green", "blue", "amber"];
export const PIcon = ({ n, i = 0 }: { n: string; i?: number }) => <div className={`project-icon ${ICON_TONES[Math.max(0, i) % 6]}`}>{initials(n || "?")}</div>;
export const Person = ({ n, sub, src }: { n?: string; sub?: ReactNode; src?: string | null }) => <div className="flex"><Avt n={n} src={src} /><div className="grow"><div className="main-cell">{n || "—"}</div><div className="cell-sub">{sub}</div></div></div>;

// ---- buttons and menus. Labels are the English text and are translated here.
export type Item = { i: string; l: string; on?: () => void; danger?: boolean } | null;
export function Menu({ items, children, cls, label }: { items: Item[]; children: ReactNode; cls: string; label?: string }) {
  return (
    <Drop.Root modal={false} dir={document.documentElement.dir === "rtl" ? "rtl" : "ltr"}>
      <Drop.Trigger asChild><button type="button" className={cls} title={label && tx(label)} aria-label={label && tx(label)} onClick={(e) => e.stopPropagation()}>{children}</button></Drop.Trigger>
      <Drop.Portal><div className="z1">
        <Drop.Content className="pop" align="start" sideOffset={5} collisionPadding={8} onClick={(e) => e.stopPropagation()}>
          {items.length ? items.map((x, k) => x ? <Drop.Item key={k} asChild onSelect={x.on}><button type="button" className={x.danger ? "danger" : ""}><I n={x.i} sm />{tx(x.l)}</button></Drop.Item> : <div key={k} className="divider" />) : <div className="muted" style={{ padding: 10 }}>{tx("Nothing to show")}</div>}
        </Drop.Content></div></Drop.Portal>
    </Drop.Root>
  );
}
export const Dots = ({ items, l = "Actions" }: { items: Item[]; l?: string }) => <Menu items={items} cls="icon-btn" label={l}><I n="more" /></Menu>;
export const Btn = ({ l, i, on, c = "", disabled }: { l: string; i?: string; on?: () => void; c?: string; disabled?: boolean }) => <button type="button" className={`btn ${c}`} onClick={on} disabled={disabled}>{i && <I n={i} />}{tx(l)}</button>;
export const IconBtn = ({ l, i, on, sm, c = "" }: { l: string; i: string; on?: () => void; sm?: boolean; c?: string }) => <button type="button" className={`icon-btn ${c}`} title={tx(l)} aria-label={tx(l)} onClick={on}><I n={i} sm={sm} /></button>;
export const Switch = ({ l, v, on }: { l: string; v: boolean; on: (v: boolean) => void }) => <button type="button" role="switch" aria-checked={v} aria-label={tx(l)} className={`switch ${v ? "on" : ""}`} onClick={() => on(!v)} />;
export const Legend = ({ items }: { items: [string, string][] }) => <div className="legend">{items.map(([l, c]) => <span key={l}><i className="legend-dot" style={{ background: c }} />{tx(l)}</span>)}</div>;
export const GhostBtn = ({ l, on }: { l: string; on: () => void }) => <button type="button" className="btn sm ghost" onClick={on}><I n="arrowright" />{tx(l)}</button>;

// ---- right-hand slider and centred popup
/** Forms that open over any page (see AdminForms). `fid` is the user or project the form is about. */
export function useForms() {
  const [q, set] = useSearchParams();
  const go = (next: Record<string, string>) => set((old) => { const n = new URLSearchParams(old); ["form", "fid", "fdate"].forEach((k) => n.delete(k)); Object.entries(next).forEach(([k, v]) => v && n.set(k, v)); return n; }, { replace: true });
  return { form: q.get("form"), id: q.get("fid") || "", date: q.get("fdate") || "", open: (form: "user" | "project" | "task" | "log", fid = "", fdate = "") => go({ form, fid, fdate }), close: () => go({}) };
}
export const Drawer = ({ t, s, foot, children, onClose, center }: { t: string; s?: string; foot: ReactNode; children: ReactNode; onClose: () => void; center?: boolean }) => (
  <Dlg.Root open onOpenChange={(o) => !o && onClose()}><Dlg.Portal><div className="z1"><Dlg.Overlay className={center ? "overlay" : "overlay drawer-overlay"}>
    <Dlg.Content className={center ? "modal" : "drawer"} aria-describedby={undefined}>
      <div className="modal-head"><div><Dlg.Title asChild><h2>{tx(t)}</h2></Dlg.Title>{s && <small style={{ display: "block", marginTop: 4 }}>{tx(s)}</small>}</div><IconBtn l="Close" i="close" on={onClose} /></div>
      <div className="modal-body">{children}</div><div className="modal-foot">{foot}</div>
    </Dlg.Content></Dlg.Overlay></div></Dlg.Portal></Dlg.Root>
);

// ---- page parts
export const Head = ({ t, s, children }: { t: string; s: string; children?: ReactNode }) => <div className="page-head"><div><div className="page-title"><h1>{tx(t)}</h1></div><p>{tx(s)}</p></div><div className="page-actions">{children}</div></div>;
export type Stat = { l: string; v: ReactNode; s: string; i: string; t: string; on?: () => void; d?: string };
export const Stats = ({ items, mini, link }: { items: Stat[]; mini?: boolean; link?: boolean }) => (
  <div className={`grid${items.length}`}>{items.map((x) => <StatCard key={x.l} x={x} mini={mini} link={link} />)}</div>
);
export const StatCard = ({ x, mini, link }: { x: Stat; mini?: boolean; link?: boolean }) => (
    <div className={`card stat stat-${x.t} ${mini ? "stat-mini" : ""} ${x.on ? "click" : ""}`} role={x.on ? "button" : undefined} tabIndex={x.on ? 0 : undefined} onClick={x.on} onKeyDown={(e) => e.key === "Enter" && x.on?.()}>
      <div className="between"><div className="stat-label">{tx(x.l)}</div><div className={`stat-icon ${x.t}`}><I n={x.i} /></div></div>
      <div className="stat-value">{num(x.v)}</div>
      <div className="stat-bottom">{x.d && <span className="delta"><I n="arrowup" sm />{x.d}</span>}<span className="stat-sub">{tx(x.s)}</span>{link && <span className="stat-link-icon"><I n="right" sm /></span>}</div>
    </div>
);
export type Tab = { k: string; l: string; i: string; n?: number; /** Orange number: something is waiting. */ hot?: boolean };
export const Tabs = ({ items, cur, on }: { items: Tab[]; cur: string; on: (k: string) => void }) => <div className="tabs" role="tablist">{items.map((x) => <button key={x.k} type="button" role="tab" aria-selected={cur === x.k} className={`tab ${cur === x.k ? "active" : ""}`} onClick={() => on(x.k)}><I n={x.i} sm /><span className="tab-label">{tx(x.l)}</span>{x.n != null && <span className={`count ${x.hot ? "hot" : ""}`}>{num(x.n)}</span>}</button>)}</div>;
export const Seg = ({ items, cur, on, nav }: { items: { l: string; i: string }[]; cur: string; on: (l: string) => void; /** Dark rail, for a second row of tabs. */ nav?: boolean }) => <div className={nav ? "seg nav-seg" : "seg"} role="group">{items.map((x) => <button key={x.l} type="button" aria-pressed={cur === x.l} className={cur === x.l ? "active" : ""} onClick={() => on(x.l)}><I n={x.i} sm /><span>{tx(x.l)}</span></button>)}</div>;
export const Card = ({ t, s, a, children }: { t: string; s?: string; a?: ReactNode; children: ReactNode }) => <section className="card"><div className="card-head"><div><h2>{tx(t)}</h2>{s && <p>{tx(s)}</p>}</div>{a}</div><div className="card-body">{children}</div></section>;
export const Row = ({ i, t, s, r, c = "", on }: { i: string; t: string; s: string; r?: ReactNode; c?: string; on?: () => void }) => <div className={`list-row ${on ? "clickable" : ""}`} role={on ? "button" : undefined} tabIndex={on ? 0 : undefined} onClick={on} onKeyDown={(e) => e.key === "Enter" && on?.()}><div className={`ico-box ${c}`}><I n={i} /></div><div className="grow"><h4 className="truncate">{t}</h4><small>{s}</small></div>{r}</div>;
export const Empty = ({ t = "No records found", s, i = "folder", a }: { t?: string; s?: string; i?: string; a?: ReactNode }) => <div className="empty"><div className="empty-icon"><I n={i} lg /></div><h3>{tx(t)}</h3>{s && <p>{tx(s)}</p>}{a}</div>;

// ---- table
export type Col = { h: string; v: (r: any) => any; c?: (r: any) => ReactNode; flat?: boolean };
type Opt = string | [string, string];
export type Filter = { all: string; opts: Opt[]; f: (r: any) => any };
export function Table({ name, ph, cols, rows, loading, filters = [], tools, end, onRow, rowCls, act, check, expand, foot, onExport }: {
  name: string; ph?: string; cols: Col[]; rows: any[]; loading?: boolean; filters?: Filter[]; tools?: ReactNode; end?: ReactNode; onRow?: (r: any) => void; rowCls?: (r: any) => string; act?: (r: any) => ReactNode;
  check?: { ids: Set<string>; set: (s: Set<string>) => void; del?: () => void }; expand?: (r: any) => ReactNode; foot?: ReactNode; /** Gets the rows left after search and filters. */ onExport?: (rows: any[]) => void;
}) {
  const [q, setQ] = useState(""), [f, setF] = useState<string[]>(filters.map(() => "")), [sort, setSort] = useState<[number, number] | null>(null), [pg, setPg] = useState(0), [size, setSize] = useState(10), [tight, setTight] = useState(false);
  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    const l = rows.filter((r) => filters.every((x, i) => !f[i] || String(x.f(r)) === f[i]) && (!k || cols.some((c) => String(c.v(r) ?? "").toLowerCase().includes(k))));
    if (!sort) return l;
    const v = cols[sort[0]].v;
    return [...l].sort((a, b) => { const x = v(a) ?? "", y = v(b) ?? ""; return (x > y ? 1 : x < y ? -1 : 0) * sort[1]; });
  }, [rows, f, q, sort, cols, filters]);
  const pages = Math.max(1, Math.ceil(list.length / size)), p = Math.min(pg, pages - 1), shown = list.slice(p * size, (p + 1) * size), span = cols.length + (check ? 1 : 0) + (act ? 1 : 0);
  const first = Math.max(0, Math.min(p - 2, pages - 5));
  return (
    <section className="card table-card">
      <div className="table-toolbar">
        {ph && <div className="searchbox"><I n="search" /><input type="search" aria-label={tx(ph)} placeholder={tx(ph)} value={q} onChange={(e) => { setPg(0); setQ(e.target.value); }} /></div>}
        {filters.map((x, i) => <select key={x.all} className="select" aria-label={tx(x.all)} value={f[i]} onChange={(e) => { setPg(0); setF(f.map((v, k) => (k === i ? e.target.value : v))); }}><option value="">{tx(x.all)}</option>{x.opts.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{tx(l)}</option>; })}</select>)}
        {tools}<span className="spacer" />{end}
        <button type="button" className="btn sm" onClick={() => (onExport ? onExport(list) : csv(name, [cols.map((c) => c.h), ...list.map((r) => cols.map((c) => c.v(r)))]))}><I n="download" />{tx("Export")}</button>
        <IconBtn l="Toggle row density" i="table" on={() => setTight(!tight)} />
      </div>
      {check && check.ids.size > 0 && <div className="notice" style={{ margin: "10px 15px" }}><strong>{tx("{{n}} selected", { n: check.ids.size })}</strong><span className="spacer" /><Btn l="Clear" c="sm" on={() => check.set(new Set())} />{check.del && <Btn l="Delete selected" i="trash" c="sm danger" on={check.del} />}</div>}
      <div className="table-scroll"><table className={`data-table ${tight ? "compact" : ""}`}>
        <thead><tr>
          {check && <th style={{ width: 36 }}><input type="checkbox" aria-label={tx("Select visible rows")} checked={shown.length > 0 && shown.every((r) => check.ids.has(r.id))} onChange={(e) => { const s = new Set(check.ids); shown.forEach((r) => (e.target.checked ? s.add(r.id) : s.delete(r.id))); check.set(s); }} /></th>}
          {cols.map((c, i) => <th key={c.h} className={c.flat ? "" : "sortable"} aria-sort={sort?.[0] === i ? (sort[1] > 0 ? "ascending" : "descending") : undefined} onClick={c.flat ? undefined : () => setSort([i, sort?.[0] === i ? -sort[1] : 1])}>{tx(c.h)}{!c.flat && <span style={{ marginInlineStart: 4, opacity: 0.5 }}><I n="sort" sm /></span>}</th>)}
          {act && <th className="action-col" />}
        </tr></thead>
        <tbody>
          {shown.map((r) => { const more = expand?.(r); return <Fragment key={r.id}>
            <tr className={`${onRow ? "clickable" : ""} ${rowCls?.(r) || ""}`} onClick={onRow && (() => onRow(r))}>
              {check && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={tx("Select row")} checked={check.ids.has(r.id)} onChange={(e) => { const s = new Set(check.ids); if (e.target.checked) s.add(r.id); else s.delete(r.id); check.set(s); }} /></td>}
              {cols.map((c) => <td key={c.h}>{c.c ? c.c(r) : num(c.v(r) || "—")}</td>)}
              {act && <td className="action-col" onClick={(e) => e.stopPropagation()}>{act(r)}</td>}
            </tr>
            {more && <tr><td colSpan={span} style={{ whiteSpace: "normal", background: "#fafafb" }}>{more}</td></tr>}
          </Fragment>; })}
          {!shown.length && <tr><td colSpan={span}>{loading ? <Empty t="Loading..." /> : <Empty t="No matching records" s="Try changing your search or filters." i="search" />}</td></tr>}
        </tbody>
      </table></div>
      <div className="table-footer">
        <div className="flex wrap"><span className="page-info">{tx("Showing {{a}}–{{b}} of {{n}} records", { a: list.length ? p * size + 1 : 0, b: Math.min(list.length, (p + 1) * size), n: list.length })}</span>
          <select className="select" aria-label={tx("Rows per page")} value={size} onChange={(e) => { setSize(+e.target.value); setPg(0); }}>{[10, 20, 50].map((x) => <option key={x} value={x}>{num(x)}</option>)}</select>{foot}</div>
        <div className="pager">
          <button type="button" className="page-num" title={tx("Previous page")} aria-label={tx("Previous page")} disabled={!p} onClick={() => setPg(p - 1)}><I n="left" sm /></button>
          {Array.from({ length: Math.min(5, pages) }, (_, i) => first + i).map((i) => <button key={i} type="button" className={`page-num ${i === p ? "active" : ""}`} aria-label={tx("Page {{n}}", { n: i + 1 })} aria-current={i === p ? "page" : undefined} onClick={() => setPg(i)}>{num(i + 1)}</button>)}
          <button type="button" className="page-num" title={tx("Next page")} aria-label={tx("Next page")} disabled={p >= pages - 1} onClick={() => setPg(p + 1)}><I n="right" sm /></button>
        </div>
      </div>
    </section>
  );
}

// ---- record pages (user profile, project)
export const RecordTop = ({ back, label, onBack }: { back: string; label: string; onBack: () => void }) => <div className="record-context"><div className="record-context-left"><button type="button" className="back-control" aria-label={tx(back)} onClick={onBack}><I n="left" sm /><span>{tx(back)}</span></button><span className="record-context-divider" /><span className="record-context-label">{tx(label)}</span></div></div>;
export const RecordHead = ({ t, sub, id, badges, meta, children }: { t: string; sub: string; id: ReactNode; badges: ReactNode; meta: [string, ReactNode][]; children?: ReactNode }) => <header className="record-header project-banner"><div className="record-header-main"><div className="record-header-identity">{id}</div><div className="record-header-copy"><div className="record-header-title"><h1>{t}</h1><div className="record-header-badges">{badges}</div></div><div className="record-header-subtitle">{sub}</div>{meta.length > 0 && <div className="record-header-meta">{meta.map(([i, l]) => <span key={i}><I n={i} sm /> {l}</span>)}</div>}</div></div><div className="record-header-actions">{children}</div></header>;
