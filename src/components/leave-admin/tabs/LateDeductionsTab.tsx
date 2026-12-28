import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { LocalizedTextarea } from "@/components/ui/localized-field";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/ui/empty-state";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { validateLocalizedField } from "@/lib/localizedContent";
import { getCurrentLeaveYear, getLeaveYearOptions } from "@/lib/utils";
import { formatDate, formatNumber, toArabicDigits } from "@/lib/formatters";
import { translateError } from "@/lib/errorTranslator";
import {
  getLateDeductionReport, getLateDeductionSummary, reverseLateDeduction, fmtMinutes,
  LateReportRow, LateDeductionRow,
} from "@/lib/lateDeductions";
import { LateDeductionsView, YearSelect } from "@/components/admin/LeaveViews";
import { useAdminUi } from "@/components/admin/kit";

const ctl = "bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] h-[38px] shadow-sm focus:outline-none";
const GRID = "1.6fr 1fr 0.9fr 0.9fr 0.8fr 0.8fr 0.8fr";

export function LateDeductionsTab() {
  const { t } = useTranslation(["leave", "common"]);
  const { user, profile } = useAuth();
  const adminUi = useAdminUi();
  const { language } = useLanguage();
  const isAdmin = profile?.role === "admin";
  const queryClient = useQueryClient();
  const [year, setYear] = useState(getCurrentLeaveYear().startYear);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState<LateReportRow | null>(null);
  const [reverseRow, setReverseRow] = useState<LateDeductionRow | null>(null);
  const [reason, setReason] = useState("");
  const [reasonTranslated, setReasonTranslated] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["late-deduction-report", year, from, to],
    queryFn: () => getLateDeductionReport(year, from, to),
  });

  const { data: detail } = useQuery({
    queryKey: ["late-deduction-summary", year, selected?.user_id],
    queryFn: () => getLateDeductionSummary(selected!.user_id, year),
    enabled: !!selected,
  });

  // Same rule as the DB: HR can't reverse own or another HR manager's deduction.
  const canReverse = (r: LateReportRow | null) => !!r && (isAdmin || r.user_id !== user?.id);

  const exportCSV = () => {
    const header = "Employee,Department,Counted Minutes,Waived Minutes,Days Deducted,Days Restored,Uncovered Days\n";
    const body = rows
      .map((r) => `"${r.full_name}","${r.department || ""}",${r.counted_minutes},${r.waived_minutes},${r.days_deducted},${r.days_restored},${r.days_uncovered}`)
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([header + body], { type: "text/csv" }));
    a.download = `late_deductions_${year}.csv`;
    a.click();
  };

  const doReverse = async () => {
    if (!reverseRow) return;
    const check = validateLocalizedField(reason, reasonTranslated, language, { required: true });
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    setSaving(true);
    try {
      await reverseLateDeduction(reverseRow.id, reason);
      toast.success(t("leave:admin.late.reversedToast"));
      setReverseRow(null);
      setReason("");
      setReasonTranslated("");
      queryClient.invalidateQueries({ queryKey: ["late-deduction-report"] });
      queryClient.invalidateQueries({ queryKey: ["late-deduction-summary"] });
      queryClient.invalidateQueries({ queryKey: ["admin-employee-usage"] });
    } catch (e: any) {
      toast.error(translateError(e));
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return <EmptyState variant="inline" message={t("leave:admin.late.notAvailable")} />;
  }

  return (
    <div className="flex flex-col gap-4 h-full min-h-0">
      {adminUi ? (
        <LateDeductionsView
          rows={rows}
          loading={isLoading}
          year={year}
          from={from}
          to={to}
          fmt={(m) => toArabicDigits(fmtMinutes(m))}
          onExport={exportCSV}
          onRow={setSelected}
          tools={
            <>
              <YearSelect value={year} on={setYear} />
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} title={t("leave:admin.requests.columns.from")} aria-label={t("leave:admin.requests.columns.from")} />
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} title={t("leave:admin.requests.columns.to")} aria-label={t("leave:admin.requests.columns.to")} />
            </>
          }
        />
      ) : (<>
      <div className="flex gap-2.5 items-center flex-wrap shrink-0">
        <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
          <SelectTrigger className={`w-[210px] ${ctl}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {getLeaveYearOptions().map((y) => (
              <SelectItem key={y.startYear} value={String(y.startYear)}>{toArabicDigits(y.label)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`w-[150px] ${ctl}`} title={t("leave:admin.requests.columns.from")} />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`w-[150px] ${ctl}`} title={t("leave:admin.requests.columns.to")} />
        <button type="button" onClick={exportCSV} className={`flex items-center gap-2 ${ctl} hover:bg-[#F6F5F3]`}>
          <Download className="h-3.5 w-3.5" /> {t("leave:admin.late.exportCsv")}
        </button>
      </div>

      <div className="flex-1 min-h-0 bg-white border border-black/[0.08] rounded-[14px] overflow-hidden shadow-sm flex flex-col">
        {isLoading ? (
          <EmptyState variant="inline" isLoading message={t("common:loading")} />
        ) : rows.length === 0 ? (
          <EmptyState variant="inline" message={t("leave:admin.late.noEmployees")} />
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="grid sticky top-0 z-10 bg-white px-5 py-3 border-b border-black/[0.06] text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em]" style={{ gridTemplateColumns: GRID }}>
              <span>{t("leave:admin.late.columns.employee")}</span>
              <span>{t("leave:admin.late.columns.department")}</span>
              <span>{t("leave:admin.late.columns.counted")}</span>
              <span>{t("leave:admin.late.columns.waived")}</span>
              <span>{t("leave:admin.late.columns.deducted")}</span>
              <span>{t("leave:admin.late.columns.restored")}</span>
              <span>{t("leave:admin.late.columns.uncovered")}</span>
            </div>
            {rows.map((r) => (
              <button
                key={r.user_id}
                type="button"
                onClick={() => setSelected(r)}
                className="grid w-full text-start px-5 py-3 border-b border-black/[0.05] hover:bg-[#F6F5F3]/60 text-[13px] text-[#4B4B52]"
                style={{ gridTemplateColumns: GRID }}
              >
                <span className="font-bold text-[#17171A] truncate">{r.full_name}</span>
                <span className="truncate">{r.department || "—"}</span>
                <span>{toArabicDigits(fmtMinutes(r.counted_minutes))}</span>
                <span>{toArabicDigits(fmtMinutes(r.waived_minutes))}</span>
                <span className={r.days_deducted ? "font-bold text-[#C2410C]" : ""}>{formatNumber(r.days_deducted)}</span>
                <span>{formatNumber(r.days_restored)}</span>
                <span className={r.days_uncovered ? "font-bold text-[#E5484D]" : ""}>{formatNumber(r.days_uncovered)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      </>)}

      {/* Employee deductions */}
      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{selected?.full_name}</DialogTitle>
            {detail && (
              <DialogDescription>
                {t("leave:admin.late.detailSummary", {
                  carry: formatNumber(detail.carry_minutes),
                  day: formatNumber(detail.day_length_minutes),
                  deducted: formatNumber(detail.days_deducted),
                })}
              </DialogDescription>
            )}
          </DialogHeader>
          <div className="max-h-[55vh] overflow-y-auto divide-y">
            {!detail ? (
              <p className="py-4 text-sm text-muted-foreground">{t("common:loading")}</p>
            ) : detail.deductions.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">{t("leave:admin.late.noDeductionsYear")}</p>
            ) : (
              detail.deductions.map((d) => (
                <div key={d.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium">
                      {d.is_uncovered ? t("leave:admin.late.uncoveredDay") : t("leave:admin.late.oneDayDeducted")} ·{" "}
                      {formatDate(new Date(d.deducted_at), "d MMM yyyy")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("leave:lateCard.minUnit", { count: formatNumber(d.day_length_minutes) })}
                      {d.status === "reversed" &&
                        ` · ${d.reversal_kind === "manual" ? t("leave:admin.late.reversed") : t("leave:admin.late.autoRestored")}: ${d.reversal_reason || ""}`}
                    </p>
                  </div>
                  {d.status === "active" && canReverse(selected) && (
                    <Button size="sm" variant="outline" onClick={() => { setReason(""); setReasonTranslated(""); setReverseRow(d); }}>
                      {t("leave:admin.late.reverse")}
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Reverse with reason */}
      <Dialog open={!!reverseRow} onOpenChange={(o) => !o && setReverseRow(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("leave:admin.late.reverseTitle")}</DialogTitle>
            <DialogDescription>
              {t("leave:admin.late.reverseDesc", { name: selected?.full_name })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label>{t("leave:admin.late.reasonRequired")}</Label>
            <LocalizedTextarea
              value={reason}
              onChange={setReason}
              translatedValue={reasonTranslated}
              onTranslatedChange={setReasonTranslated}
              maxLength={500}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseRow(null)} disabled={saving}>{t("common:cancel")}</Button>
            <Button
              onClick={doReverse}
              disabled={!reason.trim() || (language !== "en" && !reasonTranslated.trim()) || saving}
            >
              {saving ? t("common:saving") : t("leave:admin.late.reverse")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
