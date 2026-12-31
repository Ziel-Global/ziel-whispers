import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { CaseDecisionForm } from "@/components/exceptions/CaseDecisionForm";
import { CASE_STATE, CASE_TYPE_LABEL, isOpenCase } from "@/components/exceptions/exceptionUtils";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkSession } from "@/contexts/WorkSessionContext";
import { reconciliationApi, type ReconciliationCase } from "@/lib/api/reconciliation";
import { formatExactSecondsHuman, getErrorGuidance } from "@/lib/api/sessionContracts";
import { formatDate } from "@/lib/formatters";
import { stripHtml } from "@/lib/utils";

const time = (iso: string | null | undefined) => (iso ? formatDate(new Date(iso), "d MMM, h:mm a") : "—");

/** One request in full. The employee adds an explanation here; the reviewer decides here. */
export function MissedLogDetailDrawer({ caseId, onClose }: { caseId: string | null; onClose: () => void }) {
  const { t } = useTranslation("common");
  const { user, profile } = useAuth();
  const { refreshState } = useWorkSession();
  const queryClient = useQueryClient();
  const { data, error, isLoading } = useQuery({
    queryKey: ["exception-case", caseId],
    queryFn: () => reconciliationApi.getCase(caseId!),
    enabled: Boolean(caseId),
  });

  const reload = () => {
    for (const key of ["exception-case", "exception-cases", "exception-pending"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
    void refreshState();
  };

  const c = data?.case;
  const open = c ? isOpenCase(c.review_state) : false;
  const isMine = c?.user_id === user?.id;
  const isAdmin = profile?.role === "admin";
  const canDecide = open && !isMine && (isAdmin || c?.assigned_reviewer_id === user?.id);

  const rows: Array<[string, string | null | undefined]> = c
    ? [
        [t("exceptions.employee", { defaultValue: "Employee" }), isMine ? null : c.employee?.full_name],
        [t("exceptions.date", { defaultValue: "Work date" }), formatDate(new Date(`${c.original_work_date}T00:00:00`), "d MMM yyyy")],
        [t("exceptions.task", { defaultValue: "Task" }), c.tasks?.title],
        [t("exceptions.project", { defaultValue: "Project" }), c.projects?.name],
        [
          data?.timer
            ? t("exceptions.recordedTime", { defaultValue: "Recorded time" })
            : t("exceptions.requestedTime", { defaultValue: "Requested time" }),
          c.captured_seconds > 0 ? formatExactSecondsHuman(c.captured_seconds) : null,
        ],
        [
          t("exceptions.timerRan", { defaultValue: "Timer" }),
          data?.timer && `${time(data.timer.started_at)} – ${time(data.timer.effective_end_at || data.timer.ended_at)}`,
        ],
        [
          t("exceptions.attendance", { defaultValue: "Attendance" }),
          data?.attendance && `${time(data.attendance.clock_in)} – ${time(data.attendance.clock_out)}`,
        ],
        [
          t("exceptions.log", { defaultValue: "Log" }),
          data?.log && `${formatExactSecondsHuman(data.log.exact_seconds ?? data.log.hours * 3600)} · ${stripHtml(data.log.description)}`,
        ],
        [t("exceptions.reviewer", { defaultValue: "Reviewer" }), c.reviewer?.full_name],
      ]
    : [];

  return (
    <Sheet open={Boolean(caseId)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full space-y-5 overflow-y-auto sm:max-w-lg">
        <SheetHeader className="text-start">
          <SheetTitle>
            {c
              ? t(`exceptions.type.${c.exception_type}`, { defaultValue: CASE_TYPE_LABEL[c.exception_type] })
              : t("exceptions.request", { defaultValue: "Request" })}
          </SheetTitle>
          <SheetDescription asChild>
            <div>
              {c ? (
                <PortalStatusBadge tone={CASE_STATE[c.review_state].tone}>
                  {t(`exceptions.state.${c.review_state}`, { defaultValue: CASE_STATE[c.review_state].label })}
                </PortalStatusBadge>
              ) : isLoading ? (
                t("loading", { defaultValue: "Loading…" })
              ) : (
                (error as Error | null)?.message
              )}
            </div>
          </SheetDescription>
        </SheetHeader>

        {c && data && (
          <>
            <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-sm">
              {rows
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="font-medium break-words">{v}</dd>
                  </div>
                ))}
            </dl>

            {isMine && open ? (
              <ExplanationForm key={c.version} item={c} onSaved={reload} />
            ) : (
              <div className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
                <p className="text-xs text-muted-foreground">
                  {t("exceptions.explanation", { defaultValue: "Employee explanation" })}
                </p>
                <p className="whitespace-pre-wrap break-words">
                  {c.employee_explanation || t("exceptions.noExplanation", { defaultValue: "No explanation yet." })}
                </p>
                {c.employee_evidence && <p className="break-words text-xs text-muted-foreground">{c.employee_evidence}</p>}
              </div>
            )}

            {c.decision && (
              <div className="space-y-1 rounded-lg border p-3 text-sm">
                <p className="text-xs text-muted-foreground">
                  {[c.decider?.full_name, c.decided_at && time(c.decided_at)].filter(Boolean).join(" · ") ||
                    t("exceptions.lastDecision", { defaultValue: "Last decision" })}
                </p>
                {c.accepted_seconds ? (
                  <p className="font-medium">
                    {t("exceptions.accepted", {
                      time: formatExactSecondsHuman(c.accepted_seconds),
                      defaultValue: `Accepted: ${formatExactSecondsHuman(c.accepted_seconds)}`,
                    })}
                  </p>
                ) : null}
                {c.decision_reason && <p className="whitespace-pre-wrap break-words">{c.decision_reason}</p>}
                {c.decision_evidence && <p className="break-words text-xs text-muted-foreground">{c.decision_evidence}</p>}
              </div>
            )}

            {canDecide && (
              <CaseDecisionForm
                key={`${c.version}:${data.attendance?.version}`}
                detail={data}
                isAdmin={isAdmin}
                onStale={reload}
                onDone={() => {
                  reload();
                  onClose();
                }}
              />
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function ExplanationForm({ item, onSaved }: { item: ReconciliationCase; onSaved: () => void }) {
  const { t } = useTranslation("common");
  const [text, setText] = useState(item.employee_explanation ?? "");
  const [evidence, setEvidence] = useState(item.employee_evidence ?? "");
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="space-y-3 border-t pt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          await reconciliationApi.explain(item.id, { explanation: text.trim(), evidence: evidence.trim(), version: item.version });
          toast.success(t("exceptions.explanationSent", { defaultValue: "Sent to your reviewer" }));
          onSaved();
        } catch (err: any) {
          toast.error(getErrorGuidance(err?.code, err?.message).message);
          if (err?.code === "STALE_STATE") onSaved();
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="case-explanation">{t("exceptions.yourExplanation", { defaultValue: "What did you work on?" })}</Label>
        <Textarea id="case-explanation" rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="case-evidence">{t("exceptions.evidence", { defaultValue: "Link or proof (optional)" })}</Label>
        <Input id="case-evidence" maxLength={2000} value={evidence} onChange={(e) => setEvidence(e.target.value)} />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={saving || text.trim().length < 10} className="gap-2">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("exceptions.send", { defaultValue: "Send to reviewer" })}
        </Button>
      </div>
    </form>
  );
}
