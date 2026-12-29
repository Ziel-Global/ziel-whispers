import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { attendanceApi } from "@/lib/api/attendance";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { formatDate, toArabicDigits } from "@/lib/formatters";

export function AutoClockoutAlert() {
  const { user, isSSA } = useAuth();
  const queryClient = useQueryClient();
  const { t } = useTranslation("shell");

  const unackedKey = ["auto-clockout-unacked", user?.id];

  const { data } = useQuery({
    queryKey: unackedKey,
    queryFn: async () => attendanceApi.getUnackedAutoClockouts(),
    enabled: !!user?.id && !isSSA,
    refetchInterval: 60000,
  });

  if (isSSA) return null;

  const autoClockoutLabel = data?.displayLabel || "12:00 AM";
  const unackedAutoClockouts = data?.unackedRecords ?? [];

  // Optimistic: close instantly, persist in background, roll back on failure.
  const handleAcknowledge = (attendanceId: string) => {
    const previous = queryClient.getQueryData<typeof data>(unackedKey);
    queryClient.setQueryData<typeof data>(unackedKey, (old) =>
      old
        ? { ...old, unackedRecords: old.unackedRecords.filter((r) => r.id !== attendanceId) }
        : old
    );

    attendanceApi.ackAutoClockout(attendanceId).catch((error) => {
      console.error("Failed to acknowledge auto clock-out:", error);
      queryClient.setQueryData(unackedKey, previous);
      toast.error(t("alerts.autoClockout.ackError"));
    });
  };

  if (unackedAutoClockouts.length === 0) return null;

  const current = unackedAutoClockouts[0];
  const displayTime = toArabicDigits(autoClockoutLabel);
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
