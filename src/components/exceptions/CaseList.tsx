import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { PortalStatusBadge } from "@/components/portal/PortalStatusBadge";
import { CASE_STATE, CASE_TYPE_LABEL } from "@/components/exceptions/exceptionUtils";
import type { ReconciliationCase } from "@/lib/api/reconciliation";
import { formatExactSecondsHuman } from "@/lib/api/sessionContracts";
import { formatDate } from "@/lib/formatters";

export function CaseList({
  cases,
  loading,
  error,
  empty,
  showEmployee = false,
  onOpen,
}: {
  cases: ReconciliationCase[] | undefined;
  loading: boolean;
  error?: unknown;
  empty: string;
  showEmployee?: boolean;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation("common");
  const message = error
    ? (error as Error).message || t("exceptions.loadError", { defaultValue: "Could not load. Please refresh." })
    : loading
    ? t("loading", { defaultValue: "Loading…" })
    : !cases?.length
    ? empty
    : null;
  if (message) {
    return (
      <div role={error ? "alert" : undefined} className="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        {message}
      </div>
    );
  }
  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {cases!.map((c) => {
        const state = CASE_STATE[c.review_state];
        const needsText = !showEmployee && !c.employee_explanation && c.review_state === "OPEN";
        return (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onOpen(c.id)}
              className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-start sm:flex-nowrap transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
            >
              <span className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                <span className="block truncate text-sm font-semibold">
                  {showEmployee
                    ? c.employee?.full_name
                    : t(`exceptions.type.${c.exception_type}`, { defaultValue: CASE_TYPE_LABEL[c.exception_type] })}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[
                    showEmployee && t(`exceptions.type.${c.exception_type}`, { defaultValue: CASE_TYPE_LABEL[c.exception_type] }),
                    c.tasks?.title || c.projects?.name,
                    formatDate(new Date(`${c.original_work_date}T00:00:00`), "d MMM yyyy"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {c.captured_seconds > 0 && (
                <span className="shrink-0 text-sm font-semibold tabular-nums">
                  {formatExactSecondsHuman(c.accepted_seconds ?? c.captured_seconds)}
                </span>
              )}
              <PortalStatusBadge tone={state.tone}>
                {needsText
                  ? t("exceptions.needsExplanation", { defaultValue: "Needs your explanation" })
                  : t(`exceptions.state.${c.review_state}`, { defaultValue: state.label })}
              </PortalStatusBadge>
              <ChevronRight className="ms-auto h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
