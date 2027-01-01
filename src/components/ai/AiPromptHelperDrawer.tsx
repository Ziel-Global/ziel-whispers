import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AiIcon } from "./AiIcon";
import { useAiState } from "./AiStateContext";
import { canUseTemplate, PROMPT_TEMPLATES } from "./mockData";
import { canAccessPlanning, isClientRoleAi } from "./roleMapping";
import type { AiPromptCategory } from "./types";

interface AiPromptHelperDrawerProps {
  open: boolean;
  onClose: () => void;
  onInsertPrompt: (text: string) => void;
}

export function AiPromptHelperDrawer({
  open,
  onClose,
  onInsertPrompt,
}: AiPromptHelperDrawerProps) {
  const { user } = useAiState();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<AiPromptCategory>("all");
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const [draftText, setDraftText] = useState("");

  const searchInputRef = useRef<HTMLInputElement>(null);

  const allowedTemplates = useMemo(
    () =>
      PROMPT_TEMPLATES.map((tpl, index) => ({ ...tpl, index })).filter((tpl) =>
        canUseTemplate(tpl.index, user.role)
      ),
    [user.role]
  );

  // Reset search/category and select first permitted prompt whenever drawer opens
  useEffect(() => {
    if (!open) return;
    setSearch("");
    setCategory("all");
    const first = allowedTemplates[0];
    setSelectedIndex(first ? first.index : -1);
    setDraftText(first ? first.text : "");
    requestAnimationFrame(() => searchInputRef.current?.focus());
  }, [open, allowedTemplates]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  const categories = useMemo(() => {
    const list: Array<{ id: AiPromptCategory; label: string }> = [
      { id: "all", label: "All prompts" },
      { id: "question", label: "Questions" },
    ];
    if (!isClientRoleAi(user.role)) {
      list.push({ id: "action", label: "Actions" });
    }
    if (canAccessPlanning(user.role)) {
      list.push({ id: "planning", label: "Planning" });
    }
    return list;
  }, [user.role]);

  const visibleTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allowedTemplates.filter((p) => {
      if (category !== "all" && p.type !== category) return false;
      if (!q) return true;
      return [p.label, p.text, p.topic].join(" ").toLowerCase().includes(q);
    });
  }, [allowedTemplates, category, search]);

  if (!open) return null;

  const handleSelectTemplate = (index: number, text: string) => {
    setSelectedIndex(index);
    setDraftText(text);
  };

  const handleInsert = () => {
    const value = draftText.trim();
    if (!value) return;
    onInsertPrompt(value);
    onClose();
    toast.success("Prompt inserted. Review and send when ready.");
  };

  return (
    <div
      className="ziel-ai-helper-overlay"
      data-testid="ziel-ai-prompt-helper"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="ziel-ai-helper-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ziel-ai-helper-title"
      >
        <div className="ziel-ai-helper-header">
          <div className="ziel-ai-helper-mark">
            <AiIcon name="ai-mono" />
          </div>
          <div className="ziel-ai-helper-text">
            <h2 id="ziel-ai-helper-title">Prompt Helper</h2>
            <p>Find an example and customise it for your conversation.</p>
          </div>
          <button
            type="button"
            className="ziel-ai-icon-btn"
            style={{ border: "1px solid #e5e5e9" }}
            title="Close prompt helper"
            aria-label="Close prompt helper"
            onClick={onClose}
          >
            <AiIcon name="close" size="sm" />
          </button>
        </div>

        <div className="ziel-ai-helper-filters">
          <label className="ziel-ai-helper-search">
            <AiIcon name="search" size="sm" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search prompt examples"
              placeholder="Search prompts, e.g. leave, tasks, projects..."
              autoComplete="off"
            />
          </label>

          <div className="ziel-ai-helper-categories" aria-label="Filter prompts">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`ziel-ai-helper-category ${category === cat.id ? "active" : ""}`}
                onClick={() => setCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="ziel-ai-helper-result-label">
            <b>Prompt library</b>
            <span>
              {visibleTemplates.length} example{visibleTemplates.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        <div className="ziel-ai-helper-list">
          {visibleTemplates.length === 0 ? (
            <div className="ziel-ai-empty-state">
              No matching prompts.
              <br />
              Try another search or choose All prompts.
            </div>
          ) : (
            visibleTemplates.map((tpl) => {
              const isSelected = selectedIndex === tpl.index;
              const typeLabel =
                tpl.type === "question"
                  ? "Question"
                  : tpl.type === "planning"
                  ? "Planning"
                  : "Action";

              return (
                <button
                  key={tpl.index}
                  type="button"
                  className={`ziel-ai-helper-template ${isSelected ? "selected" : ""}`}
                  onClick={() => handleSelectTemplate(tpl.index, tpl.text)}
                >
                  <span className="ziel-ai-helper-template-icon">
                    <AiIcon name={tpl.icon} size="sm" />
                  </span>
                  <div className="ziel-ai-helper-template-info">
                    <b>{tpl.label}</b>
                    <p>{tpl.text}</p>
                    <small>
                      {tpl.topic} · {typeLabel}
                    </small>
                  </div>
                  <span
                    style={{
                      alignSelf: "center",
                      flex: "none",
                      color: isSelected ? "var(--ai-brand)" : "#a0a0a7",
                    }}
                  >
                    <AiIcon
                      name={isSelected ? "circle-check" : "chevron"}
                      size="sm"
                    />
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="ziel-ai-helper-preview">
          <div className="ziel-ai-helper-preview-heading">
            <b>Customise your prompt</b>
            <span>Editable</span>
          </div>
          <textarea
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            aria-label="Customise selected prompt"
            placeholder="Choose an example or write your own prompt..."
          />
          <div className="ziel-ai-helper-preview-actions">
            <button
              type="button"
              className="ziel-ai-helper-clear"
              onClick={() => {
                setSelectedIndex(-1);
                setDraftText("");
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className="ziel-ai-helper-insert"
              disabled={!draftText.trim()}
              onClick={handleInsert}
            >
              <AiIcon name="arrow" size="sm" />
              <span>Insert into chat</span>
            </button>
          </div>
          <div className="ziel-ai-helper-note">
            Inserts the text only. You decide when to send it.
          </div>
        </div>
      </aside>
    </div>
  );
}
