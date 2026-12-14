import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TruncatedTitle } from "@/components/ui/truncated-title";
import { toSlug } from "@/lib/utils";
import { formatDate, formatNumber } from "@/lib/formatters";

export interface EmployeeProjectsTableViewProps {
  projects: any[];
  isLoading: boolean;
  memberCounts: Record<string, number>;
}

export function EmployeeProjectsTableView({
  projects,
  isLoading,
  memberCounts,
}: EmployeeProjectsTableViewProps) {
  const { t } = useTranslation(["projects", "common"]);
  const navigate = useNavigate();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState("all");

  const tProjectStatus = (status: string) =>
    t(`common:statuses.${status}`, {
      defaultValue: status === "on_hold" ? "on hold" : status,
    });

  const clientOptions = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((p: any) => {
      const clientName = (p.clients as any)?.name;
      if (p.client_id && clientName) {
        map.set(p.client_id, clientName);
      }
    });
    return Array.from(map.entries()).sort(([, a], [, b]) => a.localeCompare(b));
  }, [projects]);

  const filtered = useMemo(() => {
    return projects.filter((p: any) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (clientFilter !== "all" && p.client_id !== clientFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const nameMatch = (p.name || "").toLowerCase().includes(q);
        const clientMatch = ((p.clients as any)?.name || "").toLowerCase().includes(q);
        if (!nameMatch && !clientMatch) return false;
      }
      return true;
    });
  }, [projects, search, statusFilter, clientFilter]);

  return (
    <div className="space-y-5">
      {/* Page Title */}
      <div>
        <h1 className="text-[clamp(24px,2.4vw,30px)] font-semibold tracking-[-0.03em] leading-[1.18]">
          {t("projects:list.myProjectsTitle")}
        </h1>
      </div>

      {/* Filter Toolbar (Search + All Status + All Clients) */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex-1 min-w-[220px] flex items-center gap-2 bg-white dark:bg-card border border-[#ebebeb] dark:border-border rounded-[10px] px-3.5 h-[42px] focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 transition-all">
          <Search className="h-[15px] w-[15px] text-[#8B8B92] shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("projects:list.searchPlaceholder")}
            className="w-full bg-transparent text-[13px] text-[#17171A] dark:text-foreground placeholder:text-[#B0B0B6] outline-none"
          />
        </div>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-auto min-w-[132px] h-[42px] bg-white dark:bg-card border border-[#ebebeb] dark:border-border rounded-[10px] px-3.5 text-[13px] font-semibold text-[#4B4B52] dark:text-foreground gap-2 shadow-none hover:bg-[#F6F5F3] dark:hover:bg-muted">
            <SelectValue placeholder={t("projects:list.allStatus")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("projects:list.allStatus")}</SelectItem>
            <SelectItem value="active">{t("common:statuses.active")}</SelectItem>
            <SelectItem value="on_hold">{t("common:statuses.on_hold")}</SelectItem>
            <SelectItem value="completed">{t("common:statuses.completed")}</SelectItem>
          </SelectContent>
        </Select>

        <Select value={clientFilter} onValueChange={setClientFilter}>
          <SelectTrigger className="w-auto min-w-[140px] h-[42px] bg-white dark:bg-card border border-[#ebebeb] dark:border-border rounded-[10px] px-3.5 text-[13px] font-semibold text-[#4B4B52] dark:text-foreground gap-2 shadow-none hover:bg-[#F6F5F3] dark:hover:bg-muted">
            <SelectValue placeholder="All Clients" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Clients</SelectItem>
            {clientOptions.map(([id, name]) => (
              <SelectItem key={id} value={id}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Table Card */}
      {isLoading ? (
        <div className="rounded-[14px] border border-[#ebebeb] dark:border-border bg-white dark:bg-card py-12 text-center text-[13px] text-[#66666d]">
          {t("projects:list.loading")}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-[#d9d9dd] dark:border-border bg-white dark:bg-card py-12 px-4 text-center">
          <p className="text-[13.5px] font-semibold text-[#17171A] dark:text-foreground">
            {t("projects:list.emptyTitle")}
          </p>
          <p className="text-[12px] text-[#66666d] dark:text-muted-foreground mt-1 max-w-[360px] mx-auto">
            {t("projects:list.emptyDesc")}
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-card border border-[#ebebeb] dark:border-border rounded-[14px] overflow-hidden">
          <div className="overflow-x-auto">
            <div className="min-w-[680px]">
              {/* Header */}
              <div className="grid grid-cols-[2fr_0.8fr_0.8fr_0.9fr_1fr] gap-3 px-[22px] py-[13px] border-b border-black/[0.06] dark:border-border text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em] uppercase">
                <span>{t("projects:list.columns.project")}</span>
                <span>{t("projects:list.columns.status")}</span>
                <span>{t("projects:list.columns.members")}</span>
                <span>{t("projects:list.columns.deadline")}</span>
                <span>{t("projects:list.columns.created")}</span>
              </div>

              {/* Rows */}
              {filtered.map((p: any) => (
                <div
                  key={p.id}
                  onClick={() => navigate(`/projects/${toSlug(p.name)}`)}
                  className="grid grid-cols-[2fr_0.8fr_0.8fr_0.9fr_1fr] gap-3 items-center px-[22px] py-3.5 border-b border-black/[0.05] dark:border-border last:border-b-0 cursor-pointer hover:bg-[#F6F5F3] dark:hover:bg-muted/40 transition-colors"
                >
                  <div className="min-w-0">
                    <TruncatedTitle
                      as="div"
                      text={p.name}
                      className="text-[13.5px] font-bold text-[#17171A] dark:text-foreground truncate whitespace-nowrap"
                    />
                    <TruncatedTitle
                      as="div"
                      text={(p.clients as any)?.name || "—"}
                      className="text-[12px] text-[#8B8B92] truncate whitespace-nowrap"
                    />
                  </div>

                  <div>
                    <span
                      className={
                        p.status === "active"
                          ? "inline-block bg-[#DFF6E4] text-[#1B8A46] text-[11.5px] font-bold px-[11px] py-1 rounded-full capitalize"
                          : p.status === "on_hold"
                          ? "inline-block bg-[#FDF3E3] text-[#A9720B] text-[11.5px] font-bold px-[11px] py-1 rounded-full capitalize"
                          : p.status === "completed"
                          ? "inline-block bg-[#EAF3FF] text-[#1C6FC9] text-[11.5px] font-bold px-[11px] py-1 rounded-full capitalize"
                          : "inline-block bg-[#F6F5F3] text-[#8B8B92] text-[11.5px] font-semibold px-[11px] py-1 rounded-full capitalize"
                      }
                    >
                      {tProjectStatus(p.status)}
                    </span>
                  </div>

                  <div className="text-[13px] text-[#4B4B52] dark:text-foreground tabular-nums">
                    {formatNumber(memberCounts[p.id] ?? 0)}
                  </div>

                  <div
                    className={`text-[13px] tabular-nums ${
                      p.end_date ? "text-[#4B4B52] dark:text-foreground" : "text-[#B0B0B6]"
                    }`}
                  >
                    {p.end_date
                      ? formatDate(new Date(p.end_date + "T00:00:00"), "MMM d, yyyy")
                      : "—"}
                  </div>

                  <div className="text-[13px] text-[#4B4B52] dark:text-foreground tabular-nums">
                    {p.created_at ? formatDate(new Date(p.created_at), "MMM d, yyyy") : "—"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
