import { useEffect, useRef } from "react";
import { AiIcon } from "./AiIcon";
import { AiActionProposalCard } from "./AiActionProposalCard";
import { AiErrorCard } from "./AiErrorCard";
import { AiQueryCards } from "./AiQueryCards";
import { AiPlanningCards } from "./AiPlanningCards";
import { useAiState } from "./AiStateContext";
import { getWelcomeSections, WELCOME_SAMPLES } from "./mockData";
import { draftDetail, draftTitle } from "./mockAiEngine";
import { isAdminRole } from "./roleMapping";
import type { AiChatMessage } from "./types";

interface AiConversationPaneProps {
  isRecording: boolean;
  onVoiceToggle: () => void;
}

function formatShortDate(ts: number): string {
  return new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function formatMessageTime(ts?: number): string {
  if (!ts) return "Earlier in chat";
  return new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function AiConversationPane({
  isRecording,
  onVoiceToggle,
}: AiConversationPaneProps) {
  const {
    user,
    activeChat,
    pendingDrafts,
    records,
    history,
    activeTab,
    setComposerText,
    submitPrompt,
    chooseQueryPerson,
    prepareStaffingDrafts,
    focusRecord,
  } = useAiState();

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize composer textarea cleanly (42px -> 118px)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "42px";
    if (el.scrollHeight > 42) {
      el.style.height = `${Math.min(118, el.scrollHeight)}px`;
    }
  }, [activeChat.composer, activeTab]);

  // Keep welcome screen at top (0), auto-scroll to bottom when messages exist
  useEffect(() => {
    if (activeTab === "chat" && scrollRef.current) {
      scrollRef.current.scrollTop =
        activeChat.messages.length === 0 ? 0 : scrollRef.current.scrollHeight;
    }
  }, [activeChat.messages.length, activeChat.id, activeTab]);

  const handleSampleClick = (prompt: string) => {
    setComposerText(prompt);
    textareaRef.current?.focus();
  };

  const handleSend = () => {
    if (!activeChat.composer.trim()) return;
    submitPrompt(activeChat.composer);
  };

  const hasPlanning = activeChat.messages.some((m) =>
    m.answer?.kind?.startsWith("planning")
  );
  const intentLabel =
    pendingDrafts.length > 0
      ? `${pendingDrafts.length} draft action${pendingDrafts.length === 1 ? "" : "s"} awaiting review`
      : hasPlanning
      ? "Planning advice · no pending changes"
      : activeChat.messages.length > 0
      ? "Read-only · no pending changes"
      : "Ready to ask";

  const welcomeSections = getWelcomeSections(user.role);

  const renderAssistantAttachments = (m: AiChatMessage) => {
    const answer = m.answer;
    return (
      <>
        {m.ids && m.ids.length > 0 && (
          <AiActionProposalCard
            ids={m.ids}
            queue={activeChat.queue}
            records={records}
            user={user}
            onFocusRecord={focusRecord}
          />
        )}

        {answer &&
          (answer.kind === "planningStaffing" ||
          answer.kind === "planningProductivity" ||
          answer.kind === "planningLeaveRequests" ||
          answer.kind === "planningLeaveImpact" ? (
            <AiPlanningCards
              answer={answer}
              user={user}
              onPrepareStaffingDrafts={prepareStaffingDrafts}
              onSelectPrompt={handleSampleClick}
            />
          ) : (
            <AiQueryCards
              answer={answer}
              user={user}
              executedRecords={records}
              onChoosePerson={chooseQueryPerson}
              onSelectRecoveryPrompt={handleSampleClick}
            />
          ))}

        {m.planningSuggestion && isAdminRole(user.role) && (
          <div className="ziel-ai-plan-suggestion">
            <span className="ziel-ai-plan-mark" style={{ width: 32, height: 32 }}>
              <AiIcon name="spark" size="sm" />
            </span>
            <div>
              <b>Plan the project team</b>
              <small>
                Compare skill fit and available capacity before assigning resources.
              </small>
            </div>
            <button
              type="button"
              className="ziel-ai-plan-btn primary"
              onClick={() =>
                handleSampleClick(
                  `Recommend the best team for the project called ${m.planningSuggestion!.project}${
                    m.planningSuggestion!.client
                      ? ` for ${m.planningSuggestion!.client}`
                      : ""
                  }.`
                )
              }
            >
              <span>Recommend resources</span>
              <AiIcon name="arrow" size="sm" />
            </button>
          </div>
        )}

        {m.issues && m.issues.length > 0 &&
          m.issues.map((iss, idx) => (
            <AiErrorCard
              key={`${iss.code}-${idx}`}
              error={iss}
              onSelectRecoveryPrompt={handleSampleClick}
            />
          ))}
      </>
    );
  };

  return (
    <>
      {activeTab === "chat" && (
        <div className="ziel-ai-contextbar" aria-live="polite">
          <div className="ziel-ai-auto-context">
            <AiIcon name="ai-mono" size="sm" />
            <b>Context</b>
            {activeChat.detected.length > 0 ? (
              activeChat.detected.slice(0, 4).map((tag) => (
                <span key={tag} className="ziel-ai-context-tag">
                  {tag}
                </span>
              ))
            ) : (
              <span className="ziel-ai-muted-line">
                Detected automatically from your conversation
              </span>
            )}
          </div>
          <div
            className={`ziel-ai-context-info ${pendingDrafts.length > 0 ? "is-action" : ""}`}
          >
            <span className="ziel-ai-intent-dot" />
            <span>{intentLabel}</span>
          </div>
        </div>
      )}

      <div ref={scrollRef} className="ziel-ai-scroll">
        {activeTab === "chat" ? (
          <div className="ziel-ai-conversation">
            {activeChat.messages.length === 0 ? (
              <div className="ziel-ai-welcome" data-testid="ziel-ai-welcome">
                <div className="ziel-ai-empty-box">
                  <AiIcon name="ai-mono" size="lg" />
                </div>
                <h2>How can I help you today?</h2>
                <p>
                  Find information across Ziel One or prepare changes through natural
                  language.
                </p>

                {welcomeSections.map((section) => (
                  <div key={section.title}>
                    <div className="ziel-ai-welcome-section">
                      <b>{section.title}</b>
                    </div>
                    <div className="ziel-ai-welcome-grid">
                      {section.sampleIndices.map((idx) => {
                        const sample = WELCOME_SAMPLES[idx];
                        if (!sample) return null;
                        return (
                          <button
                            key={`${section.title}-${idx}`}
                            type="button"
                            onClick={() => handleSampleClick(sample.prompt)}
                          >
                            <AiIcon name={sample.icon} />
                            <b>{sample.label}</b>
                            <small>{sample.sub}</small>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="ziel-ai-dayline">
                  {activeChat.example
                    ? "Example conversation"
                    : formatShortDate(activeChat.createdAt)}
                </div>

                {activeChat.messages.map((m, idx) =>
                  m.type === "user" ? (
                    <div key={`u-${idx}-${m.time}`} className="ziel-ai-message is-user">
                      <div className="ziel-ai-user-bubble">{m.text}</div>
                      <div className="ziel-ai-avatar">{user.initials}</div>
                    </div>
                  ) : (
                    <div key={`a-${idx}-${m.time}`} className="ziel-ai-message is-assistant">
                      <div className="ziel-ai-assistant-avatar">
                        <AiIcon name="ai-mono" size="sm" />
                      </div>
                      <div className="ziel-ai-assistant-body">
                        <div className="ziel-ai-message-meta">
                          <b>Ziel AI</b>
                          <span>{formatMessageTime(m.time)}</span>
                        </div>
                        <p className="ziel-ai-response-text">{m.text}</p>
                        {renderAssistantAttachments(m)}
                        {m.notes && m.notes.length > 0 && (
                          <div className="ziel-ai-notes">
                            {m.notes.map((n, ni) => (
                              <div key={ni}>{n}</div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                )}
              </>
            )}
          </div>
        ) : (
          <div className="ziel-ai-activity" data-testid="ziel-ai-activity">
            <h2>Action history</h2>
            <p>
              Each recorded action below was individually reviewed and confirmed in
              this prototype.
            </p>
            {history.length === 0 ? (
              <div className="ziel-ai-empty-state">
                <div className="ziel-ai-empty-box">
                  <AiIcon name="history" size="lg" />
                </div>
                <h3>No activity yet</h3>
                <p>Confirmed demo actions will appear here.</p>
              </div>
            ) : (
              history.map((batch) => (
                <div key={batch.id} className="ziel-ai-response-card">
                  <div className="ziel-ai-response-card-header">
                    <strong>{batch.time}</strong>
                    <span className="ziel-ai-status-badge done">
                      {batch.actions.length} executed
                    </span>
                  </div>
                  <div className="ziel-ai-action-rows">
                    {batch.actions.map((a) => (
                      <div
                        key={a.id}
                        className="ziel-ai-response-action"
                        style={{ cursor: "default" }}
                      >
                        <div className="ziel-ai-action-icon">
                          <AiIcon name={a.ic} size="sm" />
                        </div>
                        <div className="ziel-ai-record-info">
                          <b>{draftTitle(a)}</b>
                          <small>
                            {a.type} · {draftDetail(user, a)}
                          </small>
                        </div>
                        <span className="ziel-ai-item-state done">Reviewed</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {activeTab === "chat" && (
        <div className="ziel-ai-composer-area">
          <div className="ziel-ai-composer">
            <textarea
              ref={textareaRef}
              id="ziel-ai-composer-input"
              rows={1}
              value={activeChat.composer}
              onChange={(e) => setComposerText(e.target.value)}
              placeholder="Ask a question, describe a task, or paste meeting notes..."
              aria-label="Enter your command"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
            />
            <div className="ziel-ai-compose-tools">
              <button
                type="button"
                className={`ziel-ai-voice-btn ${isRecording ? "recording" : ""}`}
                title={isRecording ? "Stop listening" : "Use voice input"}
                aria-label={isRecording ? "Stop listening" : "Use voice input"}
                onClick={onVoiceToggle}
              >
                <AiIcon name="mic" size="sm" />
              </button>
              <button
                type="button"
                className="ziel-ai-send-btn"
                title="Send command"
                aria-label="Send command"
                onClick={handleSend}
              >
                <AiIcon name="arrow" size="sm" />
              </button>
            </div>
          </div>
          <div className="ziel-ai-composer-note">
            <span>Questions are read-only. Changes require confirmation.</span>
            <span className="ziel-ai-keyboard-note">
              Enter to send · Shift + Enter for a new line
            </span>
          </div>
        </div>
      )}
    </>
  );
}
