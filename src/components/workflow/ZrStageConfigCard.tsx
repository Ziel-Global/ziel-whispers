import { useEffect, useState } from "react";
import { Check, Loader2, Trash2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { LocalizedInput } from "@/components/ui/localized-field";
import {
  getFieldTranslation,
  type TranslationsMap,
} from "@/lib/localizedContent";

export interface StageColorOption {
  value: string;
  label: string;
  dot: string;
}

export interface EditableWorkflowStatus {
  id: string;
  workflow_template_id: string;
  name: string;
  category: string;
  color: string;
  sort_order: number;
  is_initial: boolean;
  retired: boolean;
  translations?: TranslationsMap | null;
}

interface ZrStageConfigCardProps {
  status: EditableWorkflowStatus | null;
  statusIndex: number;
  totalStatuses: number;
  language: string;
  colorOptions: StageColorOption[];
  normalizeColor: (color: string) => string;
  statusDotHex: (color: string) => string;
  saving: boolean;
  deleting: boolean;
  onSave: (payload: {
    id: string;
    name: string;
    nameTranslated: string;
    category: string;
    color: string;
    orderPosition: number;
    isInitial: boolean;
    retired: boolean;
    existingTranslations: TranslationsMap | null;
  }) => Promise<void>;
  onRequestDelete: (id: string) => void;
}

export function ZrStageConfigCard({
  status,
  statusIndex,
  totalStatuses,
  language,
  colorOptions,
  normalizeColor,
  statusDotHex,
  saving,
  deleting,
  onSave,
  onRequestDelete,
}: ZrStageConfigCardProps) {
  const [name, setName] = useState("");
  const [nameTranslated, setNameTranslated] = useState("");
  const [category, setCategory] = useState("todo");
  const [color, setColor] = useState(colorOptions[0].value);
  const [orderInput, setOrderInput] = useState("1");
  const [isInitial, setIsInitial] = useState(false);
  const [retired, setRetired] = useState(false);

  useEffect(() => {
    if (!status) return;
    setName(status.name);
    setNameTranslated(getFieldTranslation(status.translations ?? null, "name", language));
    setCategory(status.category || "todo");
    setColor(normalizeColor(status.color));
    setOrderInput(String(statusIndex + 1));
    setIsInitial(Boolean(status.is_initial));
    setRetired(Boolean(status.retired));
  }, [status, statusIndex, language, normalizeColor]);

  if (!status) {
    return (
      <section className="zr-card">
        <div className="zr-card-head">
          <div>
            <h2>Stage configuration</h2>
            <p>Select a stage on the canvas above to edit its properties.</p>
          </div>
        </div>
      </section>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(orderInput, 10);
    const orderPosition = Number.isNaN(parsed)
      ? statusIndex + 1
      : Math.min(totalStatuses, Math.max(1, parsed));

    await onSave({
      id: status.id,
      name,
      nameTranslated,
      category,
      color,
      orderPosition,
      isInitial,
      retired,
      existingTranslations: status.translations ?? null,
    });
  };

  return (
    <section className="zr-card">
      <div className="zr-card-head">
        <div>
          <h2>Stage configuration</h2>
          <p>
            Selected stage · {status.name}
            {status.retired ? " (Retired)" : ""}
          </p>
        </div>
        <span className="zr-pill">
          <span
            className="zr-pill-dot"
            style={{ backgroundColor: statusDotHex(color) }}
          />
          Stage {statusIndex + 1} of {totalStatuses}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="zr-card-body space-y-4">
        <div className="zr-form-grid">
          <div className="zr-field">
            <label>Stage name</label>
            <LocalizedInput
              value={name}
              onChange={setName}
              translatedValue={nameTranslated}
              onTranslatedChange={setNameTranslated}
              placeholder="e.g. QA / Review"
            />
          </div>

          <div className="zr-field">
            <label htmlFor="zr-stage-type">Stage type</label>
            <select
              id="zr-stage-type"
              className="zr-select w-full"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="todo">Entry / To Do</option>
              <option value="in_progress">Active / In Progress</option>
              <option value="done">Completed / Done</option>
            </select>
          </div>

          <div className="zr-field">
            <label htmlFor="zr-stage-color">Color tag</label>
            <select
              id="zr-stage-color"
              className="zr-select w-full"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            >
              {colorOptions.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="zr-field">
            <label htmlFor="zr-stage-order">Stage position</label>
            <input
              id="zr-stage-order"
              type="number"
              min={1}
              max={Math.max(1, totalStatuses)}
              className="zr-input w-full"
              value={orderInput}
              onChange={(e) => setOrderInput(e.target.value)}
            />
          </div>
        </div>

        <div className="divide-y divide-[#f0eeec] border-t border-[#f0eeec]">
          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <div className="text-[12.5px] font-semibold text-[#222225]">
                Initial entry stage
              </div>
              <div className="text-[11.5px] text-[#737579] mt-0.5">
                New tasks created in projects using this workflow start in this stage.
              </div>
            </div>
            <Switch checked={isInitial} onCheckedChange={setIsInitial} />
          </div>

          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <div className="text-[12.5px] font-semibold text-[#222225]">
                Retire stage
              </div>
              <div className="text-[11.5px] text-[#737579] mt-0.5">
                Hide this stage from new transitions while preserving historical task records.
              </div>
            </div>
            <Switch checked={retired} onCheckedChange={setRetired} />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#f0eeec]">
          <button
            type="button"
            className="zr-btn danger sm"
            disabled={deleting || saving}
            onClick={() => onRequestDelete(status.id)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove stage
          </button>

          <button
            type="submit"
            className="zr-btn primary sm"
            disabled={saving}
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            {saving ? "Saving..." : "Save stage"}
          </button>
        </div>
      </form>
    </section>
  );
}
