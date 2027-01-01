import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { CaseList } from "@/components/exceptions/CaseList";
import { useCaseParam, useCases } from "@/components/exceptions/CorrectionsTab";
import { MissedLogDetailDrawer } from "@/components/exceptions/MissedLogDetailDrawer";
import { useAuth } from "@/contexts/AuthContext";
import { reconciliationApi } from "@/lib/api/reconciliation";
import { formatExactSecondsHuman, getErrorGuidance } from "@/lib/api/sessionContracts";
import { formatDate, formatNumber } from "@/lib/formatters";

const time = (iso: string | null) => (iso ? formatDate(new Date(iso), "d MMM, h:mm a") : "—");
const row = "flex flex-wrap items-center gap-3 px-4 py-3 text-sm";
const emptyBox = "rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground";

export default function ExceptionsAdminPage() {
  const { t } = useTranslation("common");
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const [onlyMine, setOnlyMine] = useState(profile?.role !== "admin");
  const [search, setSearch] = useState("");
  const [ending, setEnding] = useState<{ id: string; name: string } | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const open = useCases("all", "open");
  const resolved = useCases("all", "resolved");
  const [caseId, setCaseId] = useCaseParam([...(open.data ?? []), ...(resolved.data ?? [])]);
  const monitor = useQuery({
    queryKey: ["exception-pending"],
    queryFn: () => reconciliationApi.getPending(),
    refetchInterval: 30_000,
  });

  const q = search.trim().toLowerCase();
  const matches = (name?: string | null, task?: string | null) => !q || `${name ?? ""} ${task ?? ""}`.toLowerCase().includes(q);
  // Your own requests are on Leave & Requests; here you only see what others need reviewed
  const visible = (list: typeof open.data) =>
    list?.filter(
      (c) =>
        c.user_id !== user?.id &&
        (!onlyMine || c.assigned_reviewer_id === user?.id) &&
        matches(c.employee?.full_name, c.tasks?.title)
    );
  const queue = visible(open.data);
  const pending = monitor.data?.pending.filter((p) => matches(p.employee?.full_name, p.tasks?.title));
  const sessions = monitor.data?.sessions.filter((s) => matches(s.employee?.full_name));
  const canEnd = profile?.role === "admin" || profile?.role === "hr_manager";

  const endSession = async () => {
    if (!ending) return;
    setSaving(true);
    try {
      await reconciliationApi.endSession(ending.id, reason.trim());
      toast.success(t("exceptions.sessionEnded", { defaultValue: "Session ended" }));
      setEnding(null);
    } catch (err: any) {
      toast.error(getErrorGuidance(err?.code, err?.message).message);
    } finally {
      setSaving(false);
      void queryClient.invalidateQueries({ queryKey: ["exception-pending"] });
      void queryClient.invalidateQueries({ queryKey: ["exception-cases"] });
    }
  };

  const monitorMessage = monitor.error
    ? (monitor.error as Error).message
    : monitor.isLoading
    ? t("loading", { defaultValue: "Loading…" })
    : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("exceptions.pageTitle", { defaultValue: "Exceptions" })}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("exceptions.pageDesc", { defaultValue: "Missed logs, corrections and open sessions that need a decision." })}
        </p>
      </div>

      <Tabs defaultValue="queue" className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <TabsList>
            <TabsTrigger value="queue">
              {t("exceptions.tabQueue", { defaultValue: "To review" })}
              {queue?.length ? ` (${formatNumber(queue.length)})` : ""}
            </TabsTrigger>
            <TabsTrigger value="live">
              {t("exceptions.tabLive", { defaultValue: "Live" })}
              {pending?.length ? ` (${formatNumber(pending.length)})` : ""}
            </TabsTrigger>
            <TabsTrigger value="resolved">{t("exceptions.tabResolved", { defaultValue: "Decided" })}</TabsTrigger>
          </TabsList>
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("exceptions.search", { defaultValue: "Search person or task" })}
            aria-label={t("exceptions.search", { defaultValue: "Search person or task" })}
            className="w-full sm:w-60"
          />
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
            {t("exceptions.onlyMine", { defaultValue: "Assigned to me" })}
          </label>
        </div>

        <TabsContent value="queue" className="mt-0">
          <CaseList
            cases={queue}
            loading={open.isLoading}
            error={open.error}
            empty={t("exceptions.queueEmpty", { defaultValue: "Nothing to review." })}
            showEmployee
            onOpen={setCaseId}
          />
        </TabsContent>

        <TabsContent value="live" className="mt-0 space-y-6">
          {monitorMessage ? (
            <div className={emptyBox}>{monitorMessage}</div>
          ) : (
            <>
              <section className="space-y-3">
                <h2 className="text-base font-semibold">{t("exceptions.pendingLogs", { defaultValue: "Time without a log" })}</h2>
                {pending?.length ? (
                  <ul className="divide-y rounded-xl border bg-card">
                    {pending.map((p) => (
                      <li key={p.id} className={row}>
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate">{p.employee?.full_name}</strong>
                          <span className="block truncate text-xs text-muted-foreground">
                            {[p.tasks?.title, p.projects?.name].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="font-semibold tabular-nums">{formatExactSecondsHuman(p.captured_seconds)}</span>
                        <span className="text-xs text-muted-foreground">
                          {p.deadline_at
                            ? t("exceptions.due", { time: time(p.deadline_at), defaultValue: `Due ${time(p.deadline_at)}` })
                            : t("exceptions.since", { time: time(p.created_at), defaultValue: `Since ${time(p.created_at)}` })}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className={emptyBox}>{t("exceptions.noPending", { defaultValue: "Everyone has logged their time." })}</div>
                )}
              </section>
              <section className="space-y-3">
                <h2 className="text-base font-semibold">{t("exceptions.openSessions", { defaultValue: "Open sessions" })}</h2>
                {sessions?.length ? (
                  <ul className="divide-y rounded-xl border bg-card">
                    {sessions.map((s) => (
                      <li key={s.id} className={row}>
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate">{s.employee?.full_name}</strong>
                          <span className="block text-xs text-muted-foreground">
                            {time(s.clock_in)}
                            {s.confirmed_end_at && ` – ${time(s.confirmed_end_at)}`}
                          </span>
                        </span>
                        <PortalStatusBadge tone={s.status === "CLOSING" ? "pending" : "positive"}>
                          {s.status === "CLOSING"
                            ? t("exceptions.closing", { defaultValue: "Closing" })
                            : t("exceptions.working", { defaultValue: "Working" })}
                        </PortalStatusBadge>
                        {canEnd && s.status === "ACTIVE" && s.user_id !== user?.id && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReason("");
                              setEnding({ id: s.id, name: s.employee?.full_name ?? "" });
                            }}
                          >
                            {t("exceptions.endSession", { defaultValue: "End session" })}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className={emptyBox}>{t("exceptions.noSessions", { defaultValue: "Nobody is clocked in." })}</div>
                )}
              </section>
            </>
          )}
        </TabsContent>

        <TabsContent value="resolved" className="mt-0">
          <CaseList
            cases={visible(resolved.data)}
            loading={resolved.isLoading}
            error={resolved.error}
            empty={t("exceptions.noResolved", { defaultValue: "No decisions yet." })}
            showEmployee
            onOpen={setCaseId}
          />
        </TabsContent>
      </Tabs>

      <MissedLogDetailDrawer caseId={caseId} onClose={() => setCaseId(null)} />

      <AlertDialog open={Boolean(ending)} onOpenChange={(o) => !o && !saving && setEnding(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("exceptions.endTitle", { name: ending?.name, defaultValue: `End the session of ${ending?.name}?` })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("exceptions.endDesc", {
                defaultValue: "The timer stops now. They get a few minutes to add the last log, then they are clocked out.",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("exceptions.endReason", { defaultValue: "Reason" })}
            aria-label={t("exceptions.endReason", { defaultValue: "Reason" })}
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>{t("cancel", { defaultValue: "Cancel" })}</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving || !reason.trim()}
              onClick={(e) => {
                e.preventDefault();
                void endSession();
              }}
            >
              {t("exceptions.endSession", { defaultValue: "End session" })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
