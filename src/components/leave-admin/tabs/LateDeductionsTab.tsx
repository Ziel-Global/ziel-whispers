import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { format } from "date-fns";
import { Download } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/ui/empty-state";
import { useAuth } from "@/contexts/AuthContext";
import { getCurrentLeaveYear, getLeaveYearOptions } from "@/lib/utils";
import {
  getLateDeductionReport, getLateDeductionSummary, reverseLateDeduction, fmtMinutes,
  LateReportRow, LateDeductionRow,
} from "@/lib/lateDeductions";

const ctl = "bg-white border border-black/[0.08] rounded-[10px] px-3 py-2 text-[13px] font-semibold text-[#4B4B52] h-[38px] shadow-sm focus:outline-none";
const GRID = "1.6fr 1fr 0.9fr 0.9fr 0.8fr 0.8fr 0.8fr";

export function LateDeductionsTab() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const queryClient = useQueryClient();
  const [year, setYear] = useState(getCurrentLeaveYear().startYear);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [department, setDepartment] = useState("all");
  const [selected, setSelected] = useState<LateReportRow | null>(null);
  const [reverseRow, setReverseRow] = useState<LateDeductionRow | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["late-deduction-report", year, from, to, department],
    queryFn: () => getLateDeductionReport(year, from, to, department),
  });

  const departments = useMemo(
    () => Array.from(new Set(rows.map((r) => r.department).filter(Boolean))).sort(),
    [rows]
  );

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
    if (!reverseRow || !reason.trim()) return;
    setSaving(true);
    try {
      await reverseLateDeduction(reverseRow.id, reason);
      toast.success("Deduction reversed");
      setReverseRow(null);
      setReason("");
      queryClient.invalidateQueries({ queryKey: ["late-deduction-report"] });
      queryClient.invalidateQueries({ queryKey: ["late-deduction-summary"] });
      queryClient.invalidateQueries({ queryKey: ["admin-employee-usage"] });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return <EmptyState variant="inline" message="Late deductions are not available on this database yet." />;
  }

  return (
    <div className="flex flex-col gap-4 h-full min-h-0">
      <div className="flex gap-2.5 items-center flex-wrap shrink-0">
        <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
          <SelectTrigger className={`w-[210px] ${ctl}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {getLeaveYearOptions().map((y) => (
              <SelectItem key={y.startYear} value={String(y.startYear)}>{y.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`w-[150px] ${ctl}`} title="From" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`w-[150px] ${ctl}`} title="To" />
        <Select value={department} onValueChange={setDepartment}>
          <SelectTrigger className={`w-[170px] ${ctl}`}><SelectValue placeholder="Department" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Departments</SelectItem>
            {departments.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
          </SelectContent>
        </Select>
        <button type="button" onClick={exportCSV} className={`flex items-center gap-2 ${ctl} hover:bg-[#F6F5F3]`}>
          <Download className="h-3.5 w-3.5" /> Export CSV
        </button>
      </div>

      <div className="flex-1 min-h-0 bg-white border border-black/[0.08] rounded-[14px] overflow-hidden shadow-sm flex flex-col">
        {isLoading ? (
          <EmptyState variant="inline" isLoading message="Loading…" />
        ) : rows.length === 0 ? (
          <EmptyState variant="inline" message="No employees found" />
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="grid sticky top-0 z-10 bg-white px-5 py-3 border-b border-black/[0.06] text-[11px] font-bold text-[#B0B0B6] tracking-[0.05em]" style={{ gridTemplateColumns: GRID }}>
              <span>EMPLOYEE</span><span>DEPARTMENT</span><span>COUNTED</span><span>WAIVED</span>
              <span>DEDUCTED</span><span>RESTORED</span><span>UNCOVERED</span>
            </div>
            {rows.map((r) => (
              <button
                key={r.user_id}
                type="button"
                onClick={() => setSelected(r)}
                className="grid w-full text-left px-5 py-3 border-b border-black/[0.05] hover:bg-[#F6F5F3]/60 text-[13px] text-[#4B4B52]"
                style={{ gridTemplateColumns: GRID }}
              >
                <span className="font-bold text-[#17171A] truncate">{r.full_name}</span>
                <span className="truncate">{r.department || "—"}</span>
                <span>{fmtMinutes(r.counted_minutes)}</span>
                <span>{fmtMinutes(r.waived_minutes)}</span>
                <span className={r.days_deducted ? "font-bold text-[#C2410C]" : ""}>{r.days_deducted}</span>
                <span>{r.days_restored}</span>
                <span className={r.days_uncovered ? "font-bold text-[#E5484D]" : ""}>{r.days_uncovered}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Employee deductions */}
      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{selected?.full_name}</DialogTitle>
            {detail && (
              <DialogDescription>
                {detail.carry_minutes} / {detail.day_length_minutes} min toward next day · {detail.days_deducted} deducted
              </DialogDescription>
            )}
          </DialogHeader>
          <div className="max-h-[55vh] overflow-y-auto divide-y">
            {!detail ? (
              <p className="py-4 text-sm text-muted-foreground">Loading…</p>
            ) : detail.deductions.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">No deductions this leave year.</p>
            ) : (
              detail.deductions.map((d) => (
                <div key={d.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium">
                      {d.is_uncovered ? "Uncovered day" : "1 day deducted"} · {format(new Date(d.deducted_at), "d MMM yyyy")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {d.day_length_minutes} min
                      {d.status === "reversed" && ` · ${d.reversal_kind === "manual" ? "Reversed" : "Auto-restored"}: ${d.reversal_reason || ""}`}
                    </p>
                  </div>
                  {d.status === "active" && canReverse(selected) && (
                    <Button size="sm" variant="outline" onClick={() => { setReason(""); setReverseRow(d); }}>
                      Reverse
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
            <DialogTitle>Reverse Deduction</DialogTitle>
            <DialogDescription>The day goes back to {selected?.full_name}'s leave balance. These minutes won't be deducted again.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label>Reason *</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseRow(null)} disabled={saving}>Cancel</Button>
            <Button onClick={doReverse} disabled={!reason.trim() || saving}>{saving ? "Saving…" : "Reverse"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
