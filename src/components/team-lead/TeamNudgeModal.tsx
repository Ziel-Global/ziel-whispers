import { useEffect, useState } from "react";
import { Info, Send } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { TeamMemberLiveStatus } from "@/hooks/useTeamLeadData";

const DEFAULT_MESSAGE =
  "Please review your outstanding work logs and current project priorities.";

interface TeamNudgeModalProps {
  open: boolean;
  teamName: string;
  members: TeamMemberLiveStatus[];
  initialRecipientId: string;
  isSending: boolean;
  onOpenChange: (open: boolean) => void;
  onSend: (recipientId: string, message: string) => Promise<boolean>;
}

export function TeamNudgeModal({
  open,
  teamName,
  members,
  initialRecipientId,
  isSending,
  onOpenChange,
  onSend,
}: TeamNudgeModalProps) {
  const [recipientId, setRecipientId] = useState(initialRecipientId || "team");
  const [message, setMessage] = useState(DEFAULT_MESSAGE);

  useEffect(() => {
    if (open) {
      setRecipientId(initialRecipientId || "team");
      setMessage(DEFAULT_MESSAGE);
    }
  }, [open, initialRecipientId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onSend(recipientId, message);
    if (ok) {
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="zr-page max-w-lg p-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-[#e9e8e5]">
          <DialogTitle className="text-base font-semibold text-[#1a1b1e]">
            Send team reminder
          </DialogTitle>
          <DialogDescription className="text-xs text-[#737579]">
            Deliver an in-app reminder to an individual team member or the entire squad.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <div className="px-5 py-4 space-y-3.5">
            <div className="zr-field">
              <label htmlFor="zr-nudge-recipient">Recipient</label>
              <select
                id="zr-nudge-recipient"
                className="zr-select w-full"
                value={recipientId}
                onChange={(e) => setRecipientId(e.target.value)}
                disabled={isSending}
              >
                <option value="team">
                  Selected team ({teamName || "All members"} · {members.length})
                </option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="zr-field">
              <label htmlFor="zr-nudge-message">Message</label>
              <textarea
                id="zr-nudge-message"
                rows={4}
                className="zr-input w-full py-2"
                style={{ height: "auto", minHeight: 88, resize: "vertical" }}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={isSending}
                required
              />
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-[#e9e8e5] bg-[#f8f7f5] px-3 py-2 text-[11.5px] text-[#67676d]">
              <Info className="h-3.5 w-3.5 shrink-0 text-[#ec581f]" />
              <span>
                This will dispatch an in-app notification immediately to the chosen
                recipient(s).
              </span>
            </div>
          </div>

          <div className="px-5 py-3 border-t border-[#e9e8e5] flex items-center justify-end gap-2 bg-[#fbfaf8]">
            <button
              type="button"
              className="zr-btn"
              onClick={() => onOpenChange(false)}
              disabled={isSending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="zr-btn primary"
              disabled={isSending || !message.trim()}
            >
              <Send className="h-3.5 w-3.5" />
              {isSending ? "Sending..." : "Send reminder"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
