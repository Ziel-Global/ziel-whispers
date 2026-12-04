import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { format } from "date-fns";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { getLateDeductionSettings, setLateDeductionEnabled, fmtMinutes } from "@/lib/lateDeductions";

export function LateDeductionSettingsCard() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<null | boolean>(null);
  const [saving, setSaving] = useState(false);

  const { data: settings, isLoading, error } = useQuery({
    queryKey: ["late-deduction-settings"],
    queryFn: getLateDeductionSettings,
  });

  const apply = async (enabled: boolean) => {
    setSaving(true);
    try {
      await setLateDeductionEnabled(enabled);
      toast.success(enabled ? "Late deductions turned on" : "Late deductions turned off");
      queryClient.invalidateQueries({ queryKey: ["late-deduction-settings"] });
      queryClient.invalidateQueries({ queryKey: ["late-deduction-summary"] });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
      setConfirm(null);
    }
  };

  if (error) return null; // feature not installed on this database yet

  return (
    <div className="bg-white border border-black/[0.08] rounded-[14px] p-6 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-bold text-[#17171A]">Late Arrival Deductions</h3>
          <p className="text-[12px] text-[#8B8B92] mt-0.5 max-w-[560px] leading-relaxed">
            Late minutes (counted from shift start) add up. Each time they reach one working day, one day is
            deducted from the employee's leave. Unused minutes reset every June 1.
          </p>
        </div>
        <Switch
          checked={!!settings?.enabled}
          disabled={!isAdmin || isLoading || saving}
          onCheckedChange={(v) => setConfirm(v)}
          aria-label="Late arrival deductions"
        />
      </div>

      <div className="flex flex-wrap gap-6 text-[12.5px] text-[#4B4B52]">
        <span>
          Status:{" "}
          <strong className={settings?.enabled ? "text-[#1B8A46]" : "text-[#8B8B92]"}>
            {settings?.enabled ? "On" : "Off"}
          </strong>
        </span>
        {settings?.enabled && settings.enabled_on && (
          <span>Counting since: <strong>{format(new Date(settings.enabled_on + "T00:00:00"), "d MMM yyyy")}</strong></span>
        )}
        {settings && (
          <span>
            1 working day = <strong>{settings.day_length_minutes} min</strong> ({fmtMinutes(settings.day_length_minutes)}, default shift, no break)
          </span>
        )}
      </div>
      {!isAdmin && <p className="text-[12px] text-[#8B8B92]">Only an admin can change this setting.</p>}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm ? "Turn on late deductions?" : "Turn off late deductions?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm
                ? "Counting starts today. Lateness before today is never counted. Once an employee's late minutes reach one working day, one leave day is deducted."
                : "New lateness will stop counting from today. Days already deducted stay as they are."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={(e) => { e.preventDefault(); apply(!!confirm); }}>
              {saving ? "Saving…" : confirm ? "Turn on" : "Turn off"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
