import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Info, Plus, RotateCcw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { settingsApi, type WorkLogCategoryDto } from "@/lib/api/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { translateError } from "@/lib/errorTranslator";

function CategoryFieldLabel({ label, tip, required }: { label: string; tip: string; required?: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <Label className="text-xs">
        {label}
        {required && <span className="text-destructive ml-0.5">*</span>}
      </Label>
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center justify-center text-muted-foreground hover:text-foreground focus:outline-none rounded-full"
            aria-label={`Info: ${label}`}
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="z-[100] max-w-[240px] text-xs leading-relaxed">
          {tip}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

export function WorkLogCategoriesTab() {
  const queryClient = useQueryClient();
  const [newCode, setNewCode] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newSortOrder, setNewSortOrder] = useState("150");
  const [creating, setCreating] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["work-log-categories", "all"],
    queryFn: () => settingsApi.listWorkLogCategories(true),
  });

  const categories = data?.categories ?? [];
  const activeCount = categories.filter((c) => c.is_active).length;

  const handleCreate = async () => {
    const label = newLabel.trim();
    const code = (newCode.trim() || label).toLowerCase().replace(/[^a-z0-9_]+/g, "_");
    if (!label || !code) {
      toast.error("Category label is required.");
      return;
    }
    setCreating(true);
    try {
      await settingsApi.createWorkLogCategory({
        code,
        label,
        sort_order: Number(newSortOrder) || 0,
      });
      toast.success(`Category "${label}" created.`);
      setNewCode("");
      setNewLabel("");
      queryClient.invalidateQueries({ queryKey: ["work-log-categories"] });
    } catch (err: any) {
      toast.error(translateError(err));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleRetire = async (cat: WorkLogCategoryDto) => {
    try {
      if (cat.is_active) {
        await settingsApi.retireWorkLogCategory(cat.id);
        toast.success(`Category "${cat.label}" retired (historical logs remain intact).`);
      } else {
        await settingsApi.restoreWorkLogCategory(cat.id);
        toast.success(`Category "${cat.label}" restored.`);
      }
      queryClient.invalidateQueries({ queryKey: ["work-log-categories"] });
    } catch (err: any) {
      toast.error(translateError(err));
    }
  };

  return (
    <div className="space-y-0">
      <div className="zr-settings-section">
        <h3>Work log governance rules</h3>
        <p>Mandatory work-log rules enforced across this workspace.</p>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900 flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700" />
          <div className="space-y-1">
            <div className="font-semibold">Backdated &amp; ordinary manual employee logging is disabled</div>
            <p className="text-emerald-800/90 leading-relaxed">
              Every stopped timer segment requires an active work category and a meaningful trimmed description (10–2,000 characters).
              Missed logs past the grace deadline are preserved read-only and resolved exclusively through Management Reconciliation.
            </p>
          </div>
        </div>
      </div>

      <div className="zr-settings-section">
        <h3>Active &amp; retired work categories ({activeCount} active)</h3>
        <p>
          Retiring a category hides it from new work logs while preserving all historical work-log records.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_90px_auto] gap-3 items-end mb-4">
          <div className="space-y-1">
            <CategoryFieldLabel
              label="Label"
              required
              tip="Display name shown to employees in the Quick-Log category dropdown (e.g. 'Architecture Review')."
            />
            <Input
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="e.g. Architecture Review"
              className="h-9 text-xs"
            />
          </div>
          <div className="space-y-1">
            <CategoryFieldLabel
              label="Code (optional)"
              tip="Stable machine key stored in the database and exports (e.g. architecture_review). Auto-generated from the label if left blank."
            />
            <Input
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="architecture_review"
              className="h-9 text-xs font-mono"
            />
          </div>
          <div className="space-y-1">
            <CategoryFieldLabel
              label="Order"
              tip="Controls display order in dropdowns. Lower numbers appear first."
            />
            <Input
              type="number"
              value={newSortOrder}
              onChange={(e) => setNewSortOrder(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
          <Button
            type="button"
            size="sm"
            disabled={creating || !newLabel.trim()}
            onClick={handleCreate}
            className="h-9 gap-1.5 bg-[#EB5A1E] hover:bg-[#C64715] text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>

        {isLoading ? (
          <p className="text-xs text-muted-foreground py-3">Loading categories…</p>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs bg-card"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className={cat.is_active ? "font-semibold text-foreground" : "line-through text-muted-foreground"}>
                    {cat.label}
                  </span>
                  <code className="text-[11px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                    {cat.code}
                  </code>
                  {!cat.is_active && (
                    <Badge variant="secondary" className="text-[10px]">
                      Retired
                    </Badge>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleToggleRetire(cat)}
                  className="h-7 px-2.5 text-[11px] gap-1 shrink-0"
                >
                  {cat.is_active ? (
                    <>
                      <Archive className="h-3 w-3" />
                      Retire
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-3 w-3" />
                      Restore
                    </>
                  )}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
