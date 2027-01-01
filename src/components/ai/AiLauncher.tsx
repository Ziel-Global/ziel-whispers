import { useEffect, useRef } from "react";
import { AiIcon } from "./AiIcon";

interface AiLauncherProps {
  value: string;
  expanded: boolean;
  pendingCount?: number;
  recording?: boolean;
  onChange: (value: string) => void;
  onExpandedChange: (expanded: boolean) => void;
  onOpenChat: () => void;
  onSubmitCommand: (command: string) => void;
  onVoiceToggle: () => void;
}

export function AiLauncher({
  value,
  expanded,
  pendingCount = 0,
  recording = false,
  onChange,
  onExpandedChange,
  onOpenChat,
  onSubmitCommand,
  onVoiceToggle,
}: AiLauncherProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (expanded) {
      inputRef.current?.focus();
    }
  }, [expanded]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        expanded &&
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        onExpandedChange(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [expanded, onExpandedChange]);

  const handleSubmit = () => {
    const trimmed = value.trim();
    if (!trimmed) {
      onOpenChat();
      return;
    }
    onSubmitCommand(trimmed);
  };

  return (
    <div
      ref={containerRef}
      className={`ziel-ai-launcher ${expanded ? "is-expanded" : ""}`}
      data-testid="ziel-ai-launcher"
    >
      <div className="ziel-ai-launcher-shell">
        <button
          type="button"
          className="ziel-ai-launcher-trigger"
          aria-label="Open Ziel AI chat"
          aria-expanded={expanded}
          title="Open Ziel AI chat"
          onClick={onOpenChat}
        >
          <span className="ziel-ai-launcher-mark">
            <AiIcon name="ai-mono" />
          </span>
          <span className="ziel-ai-launcher-word">Ask Ziel AI</span>
          <span className="ziel-ai-launcher-key">Ctrl K</span>
        </button>

        <div className="ziel-ai-launcher-expanded">
          <input
            ref={inputRef}
            type="text"
            value={value}
            autoComplete="off"
            aria-label="Tell Ziel AI what you want to do"
            placeholder={
              pendingCount > 0
                ? "Continue your conversation or enter a command..."
                : "Ask a question or give a command..."
            }
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSubmit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onExpandedChange(false);
                e.currentTarget.blur();
              }
            }}
          />

          <div className="ziel-ai-launcher-controls">
            <button
              type="button"
              className="ziel-ai-open-chat-shortcut"
              title="Open the AI workspace without sending"
              aria-label="Open chat without sending"
              onClick={onOpenChat}
            >
              <AiIcon name="message" size="sm" />
              <span className="ziel-ai-open-chat-label">Open chat</span>
            </button>

            <button
              type="button"
              className={`ziel-ai-launch-icon ${recording ? "recording" : ""}`}
              title={recording ? "Stop listening" : "Use voice input"}
              aria-label={recording ? "Stop listening" : "Use voice input"}
              onClick={onVoiceToggle}
            >
              <AiIcon name="mic" size="sm" />
            </button>

            <button
              type="button"
              className="ziel-ai-launch-send"
              title="Send command"
              aria-label="Send command"
              onClick={handleSubmit}
            >
              <AiIcon name="arrow" size="sm" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
