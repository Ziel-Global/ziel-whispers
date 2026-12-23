import { Clock, Globe, Layers, Shield, Target, User } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export interface AuditEventRecord {
  id: string;
  shortId: string;
  timeLabel: string;
  actorName: string;
  actorRole: string;
  actionLabel: string;
  actionRaw: string;
  targetLabel: string;
  category: string;
  result: "Success" | "Failed";
  metadataSummary: string;
  rawMetadata: any;
}

interface AuditEventDrawerProps {
  event: AuditEventRecord | null;
  onClose: () => void;
}

export function AuditEventDrawer({ event, onClose }: AuditEventDrawerProps) {
  if (!event) return null;

  const propsList = [
    { icon: User, label: "Actor", value: event.actorName },
    { icon: Target, label: "Target", value: event.targetLabel },
    { icon: Layers, label: "Category", value: event.category, isPill: true },
    { icon: Clock, label: "Date and time", value: event.timeLabel },
    { icon: Globe, label: "Time zone", value: "PKT (UTC+05:00)" },
  ];

  return (
    <Sheet open={!!event} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        overlayClassName="zr-dialog-overlay"
        className="zr-page w-full sm:max-w-[500px] flex flex-col p-0 overflow-hidden"
      >
        <SheetHeader className="px-5 py-4 border-b border-[#e9e8e5]">
          <SheetTitle className="text-base font-semibold text-[#1a1b1e]">
            Audit event
          </SheetTitle>
          <SheetDescription className="text-xs text-[#737579]">
            Compliance and governance record
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Overview Card */}
          <div className="flex items-center gap-3 rounded-[10px] border border-[#e9e8e5] bg-[#fbfaf8] p-3">
            <span
              className={`zr-ico-box ${
                event.result === "Success" ? "green" : "red"
              }`}
            >
              <Shield className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-semibold text-[#212225] leading-snug">
                {event.actionLabel}
              </h3>
              <p className="text-[11px] text-[#737579] mt-0.5 tabular-nums">
                {event.shortId} · {event.timeLabel}
              </p>
            </div>
            <span
              className={`zr-pill ${
                event.result === "Success" ? "green" : "red"
              }`}
            >
              {event.result}
            </span>
          </div>

          {/* Properties Card */}
          <div className="zr-card px-4 py-1">
            {propsList.map(({ icon: Icon, label, value, isPill }) => (
              <div
                key={label}
                className="flex items-center justify-between gap-3 py-2.5 border-b border-[#efeeec] last:border-b-0 text-[12px]"
              >
                <span className="flex items-center gap-2 text-[#737579]">
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </span>
                {isPill ? (
                  <span className="zr-pill">{value}</span>
                ) : (
                  <strong className="font-medium text-[#222225] text-right truncate max-w-[260px]">
                    {value}
                  </strong>
                )}
              </div>
            ))}
          </div>

          {/* Metadata Details */}
          {event.metadataSummary && event.metadataSummary !== "—" && (
            <div className="zr-card p-3.5">
              <div className="text-[11.5px] font-semibold text-[#222225] mb-1.5">
                Event details
              </div>
              <p className="text-[11.5px] text-[#5c5f66] leading-relaxed break-words">
                {event.metadataSummary}
              </p>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#e9e8e5] flex justify-end bg-[#fbfaf8]">
          <button type="button" className="zr-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
