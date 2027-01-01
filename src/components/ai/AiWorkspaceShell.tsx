import type { ReactNode } from "react";
import { AiIcon } from "./AiIcon";
import type { AiUserContext, AiWorkspaceTab } from "./types";

interface AiWorkspaceShellProps {
  user: AiUserContext;
  activeTab: AiWorkspaceTab;
  historyCount: number;
  chatsOpen: boolean;
  inspectorOpen: boolean;
  hasPendingDrafts: boolean;
  onCloseWorkspace: () => void;
  onSelectTab: (tab: AiWorkspaceTab) => void;
  onToggleChats: () => void;
  onOpenPromptHelper: () => void;
  onOpenInspector: () => void;
  onNewChat: () => void;
  leftPane?: ReactNode;
  centerPane: ReactNode;
  rightPane?: ReactNode;
}

export function AiWorkspaceShell({
  user,
  activeTab,
  historyCount,
  chatsOpen,
  inspectorOpen,
  hasPendingDrafts,
  onCloseWorkspace,
  onSelectTab,
  onToggleChats,
  onOpenPromptHelper,
  onOpenInspector,
  onNewChat,
  leftPane,
  centerPane,
  rightPane,
}: AiWorkspaceShellProps) {
  const layoutClasses = [
    "ziel-ai-layout",
    !chatsOpen ? "chats-hidden" : "",
    !inspectorOpen ? "inspector-collapsed" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className="ziel-ai-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Ziel AI Command Centre"
      data-testid="ziel-ai-workspace"
    >
      <header className="ziel-ai-top">
        <div className="ziel-ai-breadcrumb">
          <button
            type="button"
            className="ziel-ai-top-back"
            onClick={onCloseWorkspace}
          >
            <AiIcon name="chevron" size="sm" />
            <span>Workspace</span>
          </button>
          <AiIcon name="chevron" size="sm" />
          <span className="ziel-ai-top-brand">
            <span className="ziel-ai-top-logo">
              <AiIcon name="ai-mono" size="sm" />
            </span>
            <span>Ziel AI</span>
          </span>
        </div>

        <nav className="ziel-ai-header-nav" aria-label="AI workspace navigation">
          <button
            type="button"
            className={activeTab === "chat" ? "active" : ""}
            onClick={() => onSelectTab("chat")}
          >
            <AiIcon name="message" size="sm" />
            <span>Conversation</span>
          </button>
          <button
            type="button"
            className={activeTab === "activity" ? "active" : ""}
            onClick={() => onSelectTab("activity")}
          >
            <AiIcon name="history" size="sm" />
            <span>Action history</span>
            <span className="ziel-ai-history-count">({historyCount})</span>
          </button>
        </nav>

        <div className="ziel-ai-header-actions">
          <button
            type="button"
            className={`ziel-ai-outline-btn ${chatsOpen ? "is-active-toggle" : ""}`}
            title="Show or hide previous chats"
            aria-label="Chat history"
            aria-expanded={chatsOpen}
            onClick={onToggleChats}
          >
            <AiIcon name="panel" size="sm" />
            <span className="ziel-ai-history-btn-label">Chats</span>
          </button>

          <button
            type="button"
            className="ziel-ai-outline-btn is-helper"
            title="Prompt Helper"
            aria-label="Open prompt helper"
            onClick={onOpenPromptHelper}
          >
            <AiIcon name="ai-mono" size="sm" />
            <span className="ziel-ai-helper-btn-label">Prompt Helper</span>
          </button>

          {hasPendingDrafts && !inspectorOpen && (
            <button
              type="button"
              className="ziel-ai-outline-btn"
              onClick={onOpenInspector}
            >
              <AiIcon name="panel" size="sm" />
              <span>Review plan</span>
            </button>
          )}

          <button
            type="button"
            className="ziel-ai-outline-btn is-primary"
            title="New chat"
            aria-label="New chat"
            onClick={onNewChat}
          >
            <AiIcon name="plus" size="sm" />
            <span className="ziel-ai-new-chat-label">New chat</span>
          </button>

          <div className="ziel-ai-user-chip" title={`${user.name} (${user.role})`}>
            <span className="ziel-ai-avatar">{user.initials}</span>
            <span className="ziel-ai-user-chip-copy">
              <strong>{user.name}</strong>
              <small>{user.role}</small>
            </span>
          </div>
        </div>
      </header>

      <div className={layoutClasses}>
        {chatsOpen && (
          <div
            className="ziel-ai-chats-scrim"
            aria-hidden="true"
            onClick={onToggleChats}
          />
        )}

        {leftPane ?? (
          <aside className="ziel-ai-chats-panel" aria-label="Previous chats">
            <div className="ziel-ai-chats-title">
              <div className="ziel-ai-chats-icon">
                <AiIcon name="message" size="sm" />
              </div>
              <h2>Chats</h2>
              <button
                type="button"
                className="ziel-ai-icon-btn"
                aria-label="Hide chat history"
                title="Hide chat history"
                onClick={onToggleChats}
              >
                <AiIcon name="close" size="sm" />
              </button>
            </div>
            <div className="ziel-ai-chats-list">
              <div className="ziel-ai-chats-empty">
                Previous chats and search will be wired in Phase 4.
              </div>
            </div>
            <div className="ziel-ai-chats-footer">
              <AiIcon name="shield" size="sm" />
              <span>Conversations scoped to {user.role}</span>
            </div>
          </aside>
        )}

        <main className="ziel-ai-main">{centerPane}</main>

        {inspectorOpen && rightPane}
      </div>
    </div>
  );
}
