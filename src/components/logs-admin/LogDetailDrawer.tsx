import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RichTextDisplay } from "@/components/ui/rich-text-display";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { LogBadges } from "@/components/employee/logs/LogBadges";
import { logsApi, type AdminLogView } from "@/lib/api/logs";
import { formatExactSecondsHuman } from "@/lib/api/sessionContracts";
import { translateError } from "@/lib/errorTranslator";
import { formatDate, formatHours } from "@/lib/formatters";
import { stripHtml } from "@/lib/utils";

export const LOG_VIEWS: Array<{ k: AdminLogView; l: string }> = [
  { k: "submitted", l: "Submitted" },
  { k: "draft", l: "Drafts" },
  { k: "reconciled", l: "Added after review" },
  { k: "voided", l: "Removed" },
];

const ACTION: Record<string, string> = {
  "log.revised": "Changed",
  "log.voided": "Removed",
  "log.approved": "Approved",
  "log.rejected": "Rejected",
};
const FIELDS: Array<[string, string]> = [
  ["hours", "Hours"],
  ["category", "Category"],
  ["description", "Description"],
  ["admin_comment", "Comment"],
];

const time = (iso: string) => formatDate(new Date(iso), "d MMM yyyy, h:mm a");
const show = (field: string, value: any) =>
  value == null || value === "" ? "—" : field === "hours" ? formatHours(Number(value)) : stripHtml(String(value));

export function LogViewSelect({ value, onChange }: { value: AdminLogView; onChange: (v: AdminLogView) => void }) {
  const { t } = useTranslation("logs");
  return (
    <select
      className="select h-9 rounded-lg border border-black/[0.08] bg-white px-3 text-[13px]"
      aria-label={t("admin.view.label", { defaultValue: "Show logs" })}
      value={value}
      onChange={(e) => onChange(e.target.value as AdminLogView)}
    >
      {LOG_VIEWS.map((v) => (
        <option key={v.k} value={v.k}>
          {t(`admin.view.${v.k}`, { defaultValue: v.l })}
        </option>
      ))}
    </select>
  );
}

/** Drafts, removed logs and logs added after review: a plain list, because attendance status does not apply. */
export function LogViewList({ logs, loading, onOpen }: { logs: any[]; loading: boolean; onOpen: (log: any) => void }) {
  const { t } = useTranslation(["logs", "common"]);
  if (loading || logs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-black/[0.15] bg-white px-4 py-10 text-center text-sm text-muted-foreground">
        {loading ? t("common:loading") : t("logs:admin.view.empty", { defaultValue: "No logs of this kind on this day." })}
      </div>
    );
  }
  return (
    <ul className="divide-y divide-black/[0.08] overflow-hidden rounded-xl border border-black/[0.08] bg-white">
      {logs.map((l) => (
        <li key={l.id}>
          <button type="button" onClick={() => onOpen(l)} className="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-muted/50">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{l.users?.full_name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {[l.projects?.name, stripHtml(l.description)].filter(Boolean).join(" · ")}
              </span>
            </span>
            <LogBadges log={l} />
            <span className="shrink-0 text-sm font-semibold tabular-nums">
              {l.exact_seconds != null ? formatExactSecondsHuman(l.exact_seconds) : formatHours(l.hours)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Read-only log with its history. Approve and reject show only when approval is waiting. */
export function LogDetailDrawer({ log, employeeName, onClose }: { log: any | null; employeeName?: string; onClose: () => void }) {
  const { t } = useTranslation(["logs", "common"]);
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const { data: history, isLoading } = useQuery({
    queryKey: ["admin-log-history", log?.id],
    queryFn: async () => (await logsApi.getAdminLogHistory(log.id)).history,
    enabled: Boolean(log),
  });

  const review = async (approve: boolean) => {
    setSaving(true);
    try {
      await logsApi.reviewAdminLog(log.id, approve, reason.trim() || undefined);
      toast.success(
        approve
          ? t("logs:admin.detail.approvedToast", { defaultValue: "Log approved" })
          : t("logs:admin.detail.rejectedToast", { defaultValue: "Log rejected" })
      );
      onClose();
    } catch (err) {
      toast.error(translateError(err));
    } finally {
      setSaving(false);
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["admin-logs"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-log-history"] });
    }
  };

  return (
    <Sheet open={Boolean(log)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full space-y-5 overflow-y-auto sm:max-w-lg">
        {log && (
          <>
            <SheetHeader className="text-start">
              <SheetTitle>{employeeName || log.users?.full_name}</SheetTitle>
              <SheetDescription asChild>
                <div className="space-y-2">
                  <p>
                    {[
                      log.projects?.name,
                      t(`logs:categories.${log.category}`, { defaultValue: log.category }),
                      formatDate(new Date(`${log.log_date}T00:00:00`), "d MMM yyyy"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <LogBadges log={log} />
                  </div>
                </div>
              </SheetDescription>
            </SheetHeader>

            <p className="text-2xl font-bold tabular-nums">
              {log.exact_seconds != null ? formatExactSecondsHuman(log.exact_seconds) : formatHours(log.hours)}
            </p>
            {log.description && <RichTextDisplay content={log.description} className="text-sm" />}
            {log.void_reason && <p className="text-sm text-muted-foreground">{log.void_reason}</p>}

            {log.approval_status === "PENDING" && log.status === "submitted" && (
              <div className="space-y-3 rounded-lg border p-3">
                <Textarea
                  rows={2}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t("logs:admin.detail.reason", { defaultValue: "Reason (needed to reject)" })}
                  aria-label={t("logs:admin.detail.reason", { defaultValue: "Reason (needed to reject)" })}
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" disabled={saving || !reason.trim()} onClick={() => void review(false)}>
                    {t("logs:admin.detail.reject", { defaultValue: "Reject" })}
                  </Button>
                  <Button type="button" disabled={saving} onClick={() => void review(true)}>
                    {t("logs:admin.detail.approve", { defaultValue: "Approve" })}
                  </Button>
                </div>
              </div>
            )}

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">{t("logs:admin.detail.history", { defaultValue: "History" })}</h3>
              {isLoading ? (
                <p className="text-sm text-muted-foreground">{t("common:loading")}</p>
              ) : !history?.length ? (
                <p className="text-sm text-muted-foreground">
                  {t("logs:admin.detail.noHistory", { defaultValue: "No changes since it was submitted." })}
                </p>
              ) : (
                <ol className="space-y-3 border-s ps-4">
                  {history.map((h: any) => (
                    <li key={h.id} className="text-sm">
                      <p className="font-medium">
                        {t(`logs:admin.detail.action.${h.action}`, { keySeparator: "|", defaultValue: ACTION[h.action] || h.action })}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[h.users?.full_name, time(h.created_at), h.reason].filter(Boolean).join(" · ")}
                      </p>
                      {h.action === "log.revised" &&
                        FIELDS.filter(([f]) => f in (h.after_state ?? {}) && f in (h.before_state ?? {}) && h.before_state[f] !== h.after_state[f]).map(
                          ([f, label]) => (
                            <p key={f} className="mt-1 break-words text-xs">
                              {t(`logs:admin.detail.field.${f}`, { defaultValue: label })}:{" "}
                              <s className="text-muted-foreground">{show(f, h.before_state[f])}</s> {show(f, h.after_state[f])}
                            </p>
                          )
                        )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
