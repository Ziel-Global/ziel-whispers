import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { formatDate, toArabicDigits } from "@/lib/formatters";

export function AutoClockoutAlert() {
  const { user, profile, isSSA } = useAuth();
  const queryClient = useQueryClient();
  const { t } = useTranslation("shell");

  // Fetch admin-configured display label for auto clock-out time
  const { data: autoClockoutLabel } = useQuery({
    queryKey: ["auto-clockout-display-label"],
    queryFn: async () => {
      const { data } = await supabase
        .from("system_settings")
        .select("value")
        .eq("key", "auto_clockout_display_time")
        .maybeSingle();
      return (data?.value as string) || "12:00 AM";
    },
    enabled: !isSSA,
  });

  const { data: unackedAutoClockouts = [] } = useQuery({
    queryKey: ["auto-clockout-unacked", user?.id],
    queryFn: async () => {
      const { data: autoRecords } = await supabase
        .from("attendance")
        .select("id, date, clock_in")
        .eq("user_id", user!.id)
        .eq("auto_clocked_out", true)
        .order("date", { ascending: false });

      if (!autoRecords || autoRecords.length === 0) return [];

      const { data: acks } = await supabase
        .from("auto_clockout_acks")
        .select("attendance_id")
        .eq("user_id", user!.id);

      const ackedIds = new Set((acks || []).map(a => a.attendance_id));
      return autoRecords.filter(r => !ackedIds.has(r.id));
    },
    enabled: !!user?.id && !isSSA,
    refetchInterval: 60000,
  });

  if (isSSA) return null;

  const unackedKey = ["auto-clockout-unacked", user?.id];

  // Optimistic: close instantly, persist in background, roll back on failure.
  const handleAcknowledge = (attendanceId: string) => {
    const previous = queryClient.getQueryData<{ id: string }[]>(unackedKey);
    queryClient.setQueryData<{ id: string }[]>(unackedKey, (old = []) =>
      old.filter((r) => r.id !== attendanceId)
    );

    supabase
      .from("auto_clockout_acks")
      .upsert(
        {
          user_id: user!.id,
          attendance_id: attendanceId,
          tenant_id: profile?.tenant_id,
        } as any,
        { onConflict: "user_id,attendance_id", ignoreDuplicates: true }
      )
      .then(({ error }) => {
        if (error) {
          console.error("Failed to acknowledge auto clock-out:", error);
          queryClient.setQueryData(unackedKey, previous);
          toast.error(t("alerts.autoClockout.ackError"));
        }
      });
  };

  if (unackedAutoClockouts.length === 0) return null;

  const current = unackedAutoClockouts[0];
  const displayTime = toArabicDigits(autoClockoutLabel || "12:00 AM");
  const formattedDate = formatDate(new Date(current.date + "T00:00:00"), "EEEE, MMMM d, yyyy");
  const remainingCount = unackedAutoClockouts.length - 1;

  return (
    <Dialog open={true} onOpenChange={(open) => { if (!open) handleAcknowledge(current.id); }}>
      <DialogContent className="sm:max-w-md" onPointerDownOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-yellow-600" />
            {t("alerts.autoClockout.title")}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            <strong>{t("alerts.autoClockout.headsUp")}</strong> —{" "}
            {t("alerts.autoClockout.body", { date: formattedDate, time: displayTime })}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("alerts.autoClockout.reminder")}
          </p>
          <p className="text-sm text-muted-foreground">{t("alerts.autoClockout.thanks")}</p>
          {remainingCount > 0 && (
            <p className="text-xs text-muted-foreground bg-muted p-2 rounded">
              {t(remainingCount === 1 ? "alerts.autoClockout.more" : "alerts.autoClockout.morePlural", {
                count: toArabicDigits(remainingCount) as any,
              })}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={() => handleAcknowledge(current.id)} className="rounded-button w-full">
            {t("alerts.autoClockout.acknowledge")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
