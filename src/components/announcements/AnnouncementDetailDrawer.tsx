import { Pencil, Trash2, Users } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { RichTextDisplay } from "@/components/ui/rich-text-display";

export interface AnnouncementDrawerRecord {
  id: string;
  title: string;
  body: string;
  priorityLabel: string;
  priorityRaw: string;
  audienceLabel: string;
  publishDateLabel: string;
  status: "Published" | "Scheduled";
  readsCount: number;
  audienceTotal: number;
  readPct: number;
  raw: any;
}

interface AnnouncementDetailDrawerProps {
  record: AnnouncementDrawerRecord | null;
  canManage: boolean;
  onClose: () => void;
  onEdit: (raw: any) => void;
  onDelete: (id: string) => void;
}

export function AnnouncementDetailDrawer({
  record,
  canManage,
  onClose,
  onEdit,
  onDelete,
}: AnnouncementDetailDrawerProps) {
  if (!record) return null;

  return (
    <Sheet open={!!record} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        overlayClassName="zr-dialog-overlay"
        className="zr-page w-full sm:max-w-[520px] flex flex-col p-0 overflow-hidden"
      >
        <SheetHeader className="px-5 py-4 border-b border-[#e9e8e5]">
          <SheetTitle className="text-base font-semibold text-[#1a1b1e] pr-6">
            {record.title}
          </SheetTitle>
          <SheetDescription className="text-xs text-[#737579]">
            Company communication details
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="flex items-center flex-wrap gap-2">
            <span
              className={`zr-pill ${
                record.priorityRaw === "urgent"
                  ? "red"
                  : record.priorityRaw === "high"
                  ? "amber"
                  : ""
              }`}
            >
              {record.priorityLabel}
            </span>
            <span
              className={`zr-pill ${
                record.status === "Published" ? "green" : "amber"
              }`}
            >
              {record.status}
            </span>
            <span className="text-[11.5px] text-[#737579]">
              {record.publishDateLabel}
            </span>
          </div>

          <div className="text-[13px] text-[#2c2d31] leading-relaxed">
            <RichTextDisplay content={record.body} />
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[#e9e8e5] bg-[#f8f7f5] px-3 py-2.5 text-[11.8px] text-[#5c5f66]">
            <Users className="h-3.5 w-3.5 text-[#ec581f] shrink-0" />
            <span>
              {record.audienceLabel} · {record.audienceTotal} intended{" "}
              {record.audienceTotal === 1 ? "recipient" : "recipients"}
            </span>
          </div>

          {record.status === "Published" && record.audienceTotal > 0 && (
            <div className="pt-1">
              <div className="flex items-center justify-between text-[12px] font-semibold text-[#222225] mb-1.5">
                <span>
                  {record.readsCount} of {record.audienceTotal} read
                </span>
                <span className="tabular-nums">{record.readPct}%</span>
              </div>
              <div className="zr-progress green">
                <span style={{ width: `${Math.min(100, record.readPct)}%` }} />
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#e9e8e5] flex items-center justify-between gap-2 bg-[#fbfaf8]">
          {canManage ? (
            <button
              type="button"
              className="zr-btn danger-outline sm"
              onClick={() => {
                onClose();
                onDelete(record.id);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button type="button" className="zr-btn" onClick={onClose}>
              Close
            </button>
            {canManage && (
              <button
                type="button"
                className="zr-btn primary"
                onClick={() => {
                  onClose();
                  onEdit(record.raw);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
