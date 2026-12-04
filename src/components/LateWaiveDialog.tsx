import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WAIVE_REASONS, WaiveReason, waiveLateAttendance, unwaiveLateAttendance } from "@/lib/lateDeductions";

export interface LateWaiveTarget {
  attendanceId: string;
  employeeName: string;
  date: string;
  minutesLate: number;
  mode: "waive" | "unwaive";
}

/** Waive / unwaive one late arrival. Role and tenant checks happen in the DB. */
export function LateWaiveDialog({
  target,
  onClose,
  onDone,
}: {
  target: LateWaiveTarget | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState<WaiveReason | "">("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setReason("");
    setNote("");
  }, [target]);

  const isWaive = target?.mode === "waive";
  const noteRequired = isWaive ? reason === "other" : true;
  const canSubmit = isWaive ? !!reason && (!noteRequired || !!note.trim()) : !!note.trim();

  const submit = async () => {
    if (!target || !canSubmit) return;
    setSaving(true);
    try {
      if (isWaive) await waiveLateAttendance(target.attendanceId, reason as WaiveReason, note);
      else await unwaiveLateAttendance(target.attendanceId, note);
      toast.success(isWaive ? "Late arrival waived" : "Waiver removed");
      onDone();
      onClose();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isWaive ? "Waive Late Arrival" : "Remove Waiver"}</DialogTitle>
          {target && (
            <DialogDescription>
              {target.employeeName} · {target.date} · {target.minutesLate} min late
            </DialogDescription>
          )}
        </DialogHeader>
        <div className="space-y-3">
          {isWaive && (
            <div className="space-y-1">
              <Label>Reason *</Label>
              <Select value={reason} onValueChange={(v) => setReason(v as WaiveReason)}>
                <SelectTrigger><SelectValue placeholder="Select a reason" /></SelectTrigger>
                <SelectContent>
                  {WAIVE_REASONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label>{isWaive ? `Note${noteRequired ? " *" : " (optional)"}` : "Reason for removing *"}</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </div>
          {!isWaive && (
            <p className="text-xs text-muted-foreground">These minutes will count toward a leave deduction again.</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={!canSubmit || saving}>
            {saving ? "Saving…" : isWaive ? "Waive" : "Remove Waiver"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
