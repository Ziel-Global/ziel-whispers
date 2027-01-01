import { useMemo, useState } from "react";
import { AiIcon } from "./AiIcon";
import { useAiState } from "./AiStateContext";
import type { AiChatSession } from "./types";

interface AiChatHistoryPanelProps {
  onClose: () => void;
  onSelectChat?: () => void;
}

function getAgeGroup(ts: number): "Today" | "Yesterday" | "Earlier" {
  const d = new Date(ts);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return "Earlier";
}

function formatShortDate(ts: number): string {
  return new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function AiChatHistoryPanel({
  onClose,
  onSelectChat,
}: AiChatHistoryPanelProps) {
  const { sessions, activeChat, switchChat } = useAiState();
  const [search, setSearch] = useState("");

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const visible = sessions
      .filter((c) => c.messages.length > 0 || c.composer.trim().length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .filter((c) => {
        if (!q) return true;
        const haystack = [
          c.title,
          c.composer,
          ...c.messages.map((m) => m.text),
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      });

    const buckets: Array<[string, AiChatSession[]]> = [
      ["Today", visible.filter((c) => !c.example && getAgeGroup(c.updatedAt) === "Today")],
      [
        "Yesterday",
        visible.filter((c) => !c.example && getAgeGroup(c.updatedAt) === "Yesterday"),
      ],
      [
        "Earlier",
        visible.filter((c) => !c.example && getAgeGroup(c.updatedAt) === "Earlier"),
      ],
      ["Example chats", visible.filter((c) => c.example)],
    ];

    return buckets.filter(([, items]) => items.length > 0);
  }, [search, sessions]);

  const handleSelect = (chatId: string) => {
    switchChat(chatId);
    onSelectChat?.();
  };

  return (
    <aside
      id="ziel-ai-chats-panel"
      className="ziel-ai-chats-panel"
      aria-label="Previous chats"
      data-testid="ziel-ai-chats-panel"
    >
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
          onClick={onClose}
        >
          <AiIcon name="close" size="sm" />
        </button>
      </div>

      <label className="ziel-ai-chats-search">
        <AiIcon name="search" size="sm" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search conversations..."
          aria-label="Search previous chats"
          autoComplete="off"
        />
      </label>

      <div className="ziel-ai-chats-list">
        {groups.length === 0 ? (
          <div className="ziel-ai-chats-empty">
            {search.trim()
              ? "No matching conversations."
              : "Your conversations will appear here."}
          </div>
        ) : (
          groups.map(([label, items]) => (
            <div key={label}>
              <div className="ziel-ai-chats-group">{label}</div>
              {items.map((chat) => {
                const isActive = chat.id === activeChat.id;
                const draftCount = chat.queue.filter((a) => a.status === "draft").length;
                const promptCount = chat.messages.filter((m) => m.type === "user").length;
                const subtitle = chat.example
                  ? `Example · ${formatShortDate(chat.updatedAt)}`
                  : `${formatShortDate(chat.updatedAt)}${
                      promptCount > 0
                        ? ` · ${promptCount} prompt${promptCount === 1 ? "" : "s"}`
                        : " · Unsent draft"
                    }`;

                return (
                  <button
                    key={chat.id}
                    type="button"
                    className={`ziel-ai-chat-item ${isActive ? "active" : ""}`}
                    aria-current={isActive ? "true" : "false"}
                    title={chat.title}
                    onClick={() => handleSelect(chat.id)}
                  >
                    <span className="ziel-ai-chat-thread-icon">
                      <AiIcon name="message" size="sm" />
                    </span>
                    <span className="ziel-ai-chat-text">
                      <b>{chat.title}</b>
                      <span className="ziel-ai-chat-meta">
                        <small>{subtitle}</small>
                        {draftCount > 0 && (
                          <span
                            className="ziel-ai-chat-pending"
                            title={`${draftCount} pending action${draftCount === 1 ? "" : "s"}`}
                          >
                            {draftCount} pending
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>

      <div className="ziel-ai-chats-footer">
        <AiIcon name="shield" size="sm" />
        <span>Demo conversations saved in this browser.</span>
      </div>
    </aside>
  );
}
