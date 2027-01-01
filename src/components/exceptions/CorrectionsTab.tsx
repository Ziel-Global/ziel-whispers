import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CaseList } from "@/components/exceptions/CaseList";
import { MissedLogDetailDrawer } from "@/components/exceptions/MissedLogDetailDrawer";
import { RequestCorrectionDialog } from "@/components/exceptions/RequestCorrectionDialog";
import { reconciliationApi, type ReconciliationCase } from "@/lib/api/reconciliation";

export function useCases(scope: "mine" | "assigned" | "all", state: "open" | "resolved", enabled = true) {
  return useQuery({
    queryKey: ["exception-cases", scope, state],
    queryFn: async () => (await reconciliationApi.listCases(scope, state)).cases,
    enabled,
  });
}

/** Opens a request from the link (?case=... or legacy ?obligation=...) as well as from a click. */
export function useCaseParam(cases?: ReconciliationCase[]) {
  const [params, setParams] = useSearchParams();
  const explicitCase = params.get("case");
  const obligationId = params.get("obligation");
  const resolvedCase =
    explicitCase ||
    (obligationId ? cases?.find((c) => c.obligation_id === obligationId)?.id ?? null : null);

  const set = (id: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("case", id);
        else next.delete("case");
        next.delete("obligation");
        return next;
      },
      { replace: true }
    );
  return [resolvedCase, set] as const;
}

/** The employee's own missed logs and corrections, plus any request they were asked to review. */
export function CorrectionsTab() {
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const open = useCases("mine", "open");
  const resolved = useCases("mine", "resolved");
  const assigned = useCases("assigned", "open");
  const [caseId, setCaseId] = useCaseParam([
    ...(open.data ?? []),
    ...(assigned.data ?? []),
    ...(resolved.data ?? []),
  ]);

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">{t("exceptions.openTitle", { defaultValue: "Open" })}</h2>
          <Button type="button" size="sm" onClick={() => setAsking(true)} className="gap-1.5">
            <Plus className="h-4 w-4" />
            {t("exceptions.askTitle", { defaultValue: "Ask for a correction" })}
          </Button>
        </div>
        <CaseList
          cases={open.data}
          loading={open.isLoading}
          error={open.error}
          empty={t("exceptions.noneOpen", { defaultValue: "No missed logs or corrections." })}
          onOpen={setCaseId}
        />
      </section>

      {Boolean(assigned.data?.length) && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">{t("exceptions.toReview", { defaultValue: "Waiting for your review" })}</h2>
          <CaseList cases={assigned.data} loading={false} empty="" showEmployee onOpen={setCaseId} />
        </section>
      )}

      {Boolean(resolved.data?.length) && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">{t("exceptions.decidedTitle", { defaultValue: "Decided" })}</h2>
          <CaseList cases={resolved.data} loading={false} empty="" onOpen={setCaseId} />
        </section>
      )}

      <MissedLogDetailDrawer caseId={caseId} onClose={() => setCaseId(null)} />
      {asking && (
        <RequestCorrectionDialog
          onClose={() => setAsking(false)}
          onSent={() => void queryClient.invalidateQueries({ queryKey: ["exception-cases"] })}
        />
      )}
    </div>
  );
}
