import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getLocalizedText } from "@/lib/localizedContent";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DataRow, RowPrimary, RowSecondary, RowDataItem, RowBadgeItem, RowActions, TableHeader } from "@/components/ui/data-row";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Lock, MessageSquare, Eye } from "lucide-react";
import { useWorkSettings, isLogSubmissionLate } from "@/hooks/useWorkSettings";
import { MISC_PROJECT_ID, getProjectName } from "@/lib/utils";
import { formatDate, formatHours, formatNumber } from "@/lib/formatters";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { EmployeeLogHistoryView } from "@/components/employee/logs/EmployeeLogHistoryView";

const PAGE_SIZE = 20;

export default function MyLogsPage() {
  const { t } = useTranslation(["logs", "common"]);
  const { user, profile } = useAuth();
  const { language } = useLanguage();
  const isEmployeePortal = profile?.role === "employee";
  const { shiftEnd } = useWorkSettings();
  const [selectedDate, setSelectedDate] = useState("");
  const [projectFilter, setProjectFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [selectedLog, setSelectedLog] = useState<any>(null);

  useEffect(() => { setPage(0); }, [selectedDate, projectFilter]);

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ["my-logs", user?.id, selectedDate, projectFilter, page],
    queryFn: async () => {
      let query = supabase
        .from("daily_logs")
        .select("*, projects(name, translations)")
        .eq("user_id", user!.id)
        .eq("status", "submitted")
        .order("log_date", { ascending: false });

      if (selectedDate) query = query.eq("log_date", selectedDate);
      if (projectFilter === MISC_PROJECT_ID) query = query.is("project_id", null);
      else if (projectFilter !== "all") query = query.eq("project_id", projectFilter);

      query = query.range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
      const { data } = await query;
      return data || [];
    },
    enabled: !!user?.id,
  });

  const { data: totalCount = 0 } = useQuery({
    queryKey: ["my-logs-count", user?.id, selectedDate, projectFilter],
    queryFn: async () => {
      let query = supabase
        .from("daily_logs")
        .select("*", { count: "exact", head: true })
        .eq("user_id", user!.id)
        .eq("status", "submitted");
      if (selectedDate) query = query.eq("log_date", selectedDate);
      if (projectFilter === MISC_PROJECT_ID) query = query.is("project_id", null);
      else if (projectFilter !== "all") query = query.eq("project_id", projectFilter);
      const { count } = await query;
      return count || 0;
    },
    enabled: !!user?.id,
  });

  const { data: projects = [] } = useQuery({
    queryKey: ["my-logged-projects", user?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("daily_logs")
        .select("project_id, projects(id, name, translations)")
        .eq("user_id", user!.id)
        .eq("status", "submitted")
        .not("project_id", "is", null);
      const uniqueProjects = Array.from(new Set((data || []).map(d => d.project_id)))
        .map(id => (data || []).find(d => d.project_id === id)?.projects)
        .filter(Boolean);
      return uniqueProjects.sort((a: any, b: any) => a.name.localeCompare(b.name));
    },
    enabled: !!user?.id,
  });

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const tCategory = (c?: string | null) =>
    c ? t(`logs:categories.${c}`, { defaultValue: c.replace(/_/g, " ") }) : "—";
  const tStatus = (s?: string | null) =>
    s ? t(`common:statuses.${s}`, { defaultValue: s }) : "—";

  if (isEmployeePortal) {
    return (
      <EmployeeLogHistoryView
        logs={logs}
        isLoading={isLoading}
        projects={projects}
        selectedDate={selectedDate}
        setSelectedDate={setSelectedDate}
        projectFilter={projectFilter}
        setProjectFilter={setProjectFilter}
        page={page}
        setPage={setPage}
        totalPages={totalPages}
        totalCount={totalCount}
        selectedLog={selectedLog}
        setSelectedLog={setSelectedLog}
        shiftEnd={shiftEnd}
      />
    );
  }

  return (
    <div data-fixed-header className="flex flex-col flex-1 h-full min-h-0 gap-6 overflow-hidden">
      <h1 className="text-2xl font-bold tracking-tight">{t("logs:myLogs.title")}</h1>

      <div className="flex flex-wrap gap-3 items-end">
        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase text-muted-foreground ms-1">
            {t("logs:myLogs.filterByDate")}
          </p>
          <Input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="w-[180px]" />
        </div>
        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase text-muted-foreground ms-1">
            {t("logs:myLogs.filterByProject")}
          </p>
          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder={t("logs:myLogs.projectPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("logs:myLogs.allProjects")}</SelectItem>
              {projects.map((p: any) => (
                <SelectItem key={p.id} value={p.id}>
                  {getLocalizedText(p.name, p.translations, "name", language)}
                </SelectItem>
              ))}
              <SelectItem value={MISC_PROJECT_ID}>{t("logs:miscellaneous")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {(selectedDate || projectFilter !== "all") && (
          <Button variant="ghost" onClick={() => { setSelectedDate(""); setProjectFilter("all"); }} className="text-muted-foreground hover:text-foreground">
            {t("logs:myLogs.clearFilters")}
          </Button>
        )}
      </div>

      <div className="min-h-0 overflow-y-auto border border-border rounded-card bg-card">
        {isLoading ? (
          <div className="px-4 py-8 text-center text-muted-foreground">{t("common:loading")}</div>
        ) : logs.length === 0 ? (
          <div className="px-4 py-8 text-center text-muted-foreground">{t("logs:myLogs.empty")}</div>
        ) : (
          <div>
            <TableHeader gridCols="1fr 112px 80px 96px 80px 80px" className="sticky top-0 z-10 bg-card">
              <span>{t("logs:myLogs.columns.project")}</span>
              <span>{t("logs:myLogs.columns.date")}</span>
              <span>{t("logs:myLogs.columns.hours")}</span>
              <span>{t("logs:myLogs.columns.status")}</span>
              <span>{t("logs:myLogs.columns.late")}</span>
              <span className="text-end">{t("logs:myLogs.columns.actions")}</span>
            </TableHeader>
            {logs.map((log: any) => {
              const isLate = log.submitted_at && isLogSubmissionLate(log.submitted_at, shiftEnd, log.log_date);
              return (
                <DataRow key={log.id} gridCols="1fr 112px 80px 96px 80px 80px">
                  <div>
                    <RowPrimary>
                      {log.projects
                        ? getLocalizedText(log.projects.name, log.projects.translations, "name", language)
                        : getProjectName(log)}
                    </RowPrimary>
                    <RowSecondary>{tCategory(log.category)}</RowSecondary>
                  </div>
                  <RowDataItem label={t("logs:myLogs.columns.date")}>
                    {formatDate(new Date(log.log_date + "T00:00:00"), "MMM d, yyyy")}
                  </RowDataItem>
                  <RowDataItem label={t("logs:myLogs.columns.hours")}>{formatHours(log.hours)}</RowDataItem>
                  <RowBadgeItem label={t("logs:myLogs.columns.status")}>
                    <Badge variant="secondary" className="text-[10px]">{tStatus(log.status)}</Badge>
                  </RowBadgeItem>
                  <RowBadgeItem label={t("logs:myLogs.columns.late")}>
                    {isLate ? (
                      <Badge className="bg-yellow-100 text-yellow-800 text-[10px]">{t("logs:myLogs.late")}</Badge>
                    ) : (
                      <span className="text-[13px] text-[#374151]">—</span>
                    )}
                  </RowBadgeItem>
                  <RowActions className="justify-self-end">
                    <Popover open={selectedLog?.id === log.id} onOpenChange={(open) => setSelectedLog(open ? log : null)}>
                      <PopoverTrigger asChild>
                        <Button variant="ghost" size="icon">
                          <Eye className="h-4 w-4" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-80" align="end">
                        <div className="space-y-3">
                          <h4 className="text-sm font-semibold">{t("logs:myLogs.details.title")}</h4>
                          <div className="grid grid-cols-2 gap-2 text-sm">
                            <div>
                              <span className="text-muted-foreground">{t("logs:myLogs.details.date")}</span>
                              <p className="font-medium">{formatDate(new Date(log.log_date + "T00:00:00"), "MMM d, yyyy")}</p>
                            </div>
                            <div>
                              <span className="text-muted-foreground">{t("logs:myLogs.details.hours")}</span>
                              <p className="font-medium">{formatHours(log.hours)}</p>
                            </div>
                            <div>
                              <span className="text-muted-foreground">{t("logs:myLogs.details.project")}</span>
                              <p className="font-medium">
                                {log.projects
                                  ? getLocalizedText(log.projects.name, log.projects.translations, "name", language)
                                  : getProjectName(log)}
                              </p>
                            </div>
                            <div>
                              <span className="text-muted-foreground">{t("logs:myLogs.details.category")}</span>
                              <p className="font-medium">{tCategory(log.category)}</p>
                            </div>
                            <div>
                              <span className="text-muted-foreground">{t("logs:myLogs.details.status")}</span>
                              <p className="font-medium capitalize">{tStatus(log.status)}</p>
                            </div>
                            <div>
                              <span className="text-muted-foreground">{t("logs:myLogs.details.late")}</span>
                              <p className="font-medium">{isLate ? t("common:yes") : t("common:no")}</p>
                            </div>
                          </div>
                          {log.submitted_at && (
                            <div className="text-sm">
                              <span className="text-muted-foreground">{t("logs:myLogs.details.submitted")}</span>
                              <p className="font-medium">{formatDate(new Date(log.submitted_at), "MMM d, yyyy h:mm a")}</p>
                            </div>
                          )}
                          {log.description && (
                            <div className="text-sm">
                              <span className="text-muted-foreground">{t("logs:myLogs.details.description")}</span>
                              <RichTextDisplay
                                content={getLocalizedText(log.description, log.translations, "description", language)}
                                className="mt-1 text-sm"
                              />
                            </div>
                          )}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </RowActions>
                  {log.admin_comment && (
                    <div style={{ gridColumn: "1 / -1" }} className="flex items-start gap-2 bg-accent/50 border border-border rounded-md p-2.5 mt-1">
                      <MessageSquare className="h-4 w-4 text-black mt-0.5 shrink-0" />
                      <div>
                        <span className="text-xs font-semibold text-black">{t("logs:myLogs.adminFeedback")}</span>
                        <p className="text-sm text-foreground">
                          {getLocalizedText(log.admin_comment, log.translations, "admin_comment", language)}
                        </p>
                      </div>
                    </div>
                  )}
                </DataRow>
              );
            })}
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex justify-center items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>
            {t("common:previous")}
          </Button>
          <span className="text-sm text-muted-foreground">
            {t("logs:myLogs.pageOf", { page: formatNumber(page + 1), total: formatNumber(totalPages) })}
          </span>
          <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}>
            {t("common:next")}
          </Button>
        </div>
      )}
    </div>
  );
}
