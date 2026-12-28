import {
  Clock,
  DollarSign,
  FileText,
  Target,
  Users,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const DEFINITIONS = [
  {
    icon: Users,
    tone: "orange",
    title: "Utilisation",
    formula: "Allocated / logged hours ÷ available net working capacity",
  },
  {
    icon: Target,
    tone: "green",
    title: "On-time delivery",
    formula: "Tasks completed on or before due date ÷ total completed tasks",
  },
  {
    icon: FileText,
    tone: "purple",
    title: "Log compliance",
    formula: "Submitted work logs meeting expected hours ÷ total logs due",
  },
  {
    icon: DollarSign,
    tone: "blue",
    title: "Budget consumption",
    formula: "Recorded effort cost ÷ configured project budget (N/A if not configured)",
  },
  {
    icon: Clock,
    tone: "orange",
    title: "Punctuality",
    formula: "On-time clock-ins within grace period ÷ total expected attendance sessions",
  },
] as const;

interface MetricDefinitionsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function MetricDefinitionsModal({
  open,
  onOpenChange,
}: MetricDefinitionsModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="zr-page max-w-lg p-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-[#e9e8e5]">
          <DialogTitle className="text-base font-semibold text-[#1a1b1e]">
            Metric definitions
          </DialogTitle>
          <DialogDescription className="text-xs text-[#737579]">
            Standard formulas used across Executive Control Room analytics.
          </DialogDescription>
        </DialogHeader>

        <div className="px-4 py-2">
          {DEFINITIONS.map(({ icon: Icon, tone, title, formula }) => (
            <div key={title} className="zr-list-row">
              <div className={`zr-ico-box ${tone}`}>
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-[12.5px] font-semibold text-[#222225] leading-tight">
                  {title}
                </h4>
                <p className="text-[11.2px] text-[#737579] mt-0.5 leading-snug">
                  {formula}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-3 border-t border-[#e9e8e5] flex justify-end bg-[#fbfaf8]">
          <button
            type="button"
            className="zr-btn"
            onClick={() => onOpenChange(false)}
          >
            Close
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
