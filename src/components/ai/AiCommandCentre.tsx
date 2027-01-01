import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantFeatures } from "@/lib/tenantFeatures";
import { mapProfileToAiUser } from "./roleMapping";
import { AiStateProvider, useAiState } from "./AiStateContext";
import { AiLauncher } from "./AiLauncher";
import { AiWorkspaceShell } from "./AiWorkspaceShell";
import { AiChatHistoryPanel } from "./AiChatHistoryPanel";
import { AiConversationPane } from "./AiConversationPane";
import { AiExecutionInspector } from "./AiExecutionInspector";
import { AiPromptHelperDrawer } from "./AiPromptHelperDrawer";
import { useVoiceInput } from "./useVoiceInput";
import "./aiCommandCentre.css";

function AiCommandCentreInner() {
  const {
    user,
    pendingDrafts,
    records,
    activeTab,
    inspectorOpen,
    mobileInspectorOpen,
    setActiveTab,
    setInspectorOpen,
    setMobileInspectorOpen,
    appendToComposer,
    submitPrompt,
    startNewChat,
  } = useAiState();

  const voice = useVoiceInput();

  const [isOpen, setIsOpen] = useState(false);
  const [launcherExpanded, setLauncherExpanded] = useState(false);
  const [launcherText, setLauncherText] = useState("");
  const [promptHelperOpen, setPromptHelperOpen] = useState(false);
  const [chatsOpen, setChatsOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1050 : true
  );

  const openWorkspace = useCallback(
    (initialPrompt?: string, submitImmediately = false) => {
      const carried = (initialPrompt ?? launcherText).trim();
      voice.abort();
      setLauncherText("");
      setLauncherExpanded(false);
      setIsOpen(true);
      setActiveTab("chat");

      if (carried) {
        if (submitImmediately) {
          submitPrompt(carried);
        } else {
          appendToComposer(carried);
        }
      }
    },
    [appendToComposer, launcherText, setActiveTab, submitPrompt, voice]
  );

  const closeWorkspace = useCallback(() => {
    voice.abort();
    setPromptHelperOpen(false);
    setIsOpen(false);
  }, [voice]);

  // Global Ctrl/Cmd + K shortcut (UX-02) & Escape to close mobile Chats drawer
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!isOpen) {
          setLauncherExpanded(true);
        } else {
          const el = document.getElementById("ziel-ai-composer-input");
          el?.focus();
        }
      } else if (
        event.key === "Escape" &&
        isOpen &&
        !promptHelperOpen &&
        chatsOpen &&
        window.innerWidth <= 1050
      ) {
        setChatsOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, chatsOpen, promptHelperOpen]);

  return (
    <div className="ziel-ai-root">
      {!isOpen && (
        <AiLauncher
          value={launcherText}
          expanded={launcherExpanded}
          pendingCount={pendingDrafts.length}
          recording={voice.isRecording}
          onChange={setLauncherText}
          onExpandedChange={setLauncherExpanded}
          onOpenChat={() => openWorkspace(launcherText, false)}
          onSubmitCommand={(cmd) => openWorkspace(cmd, true)}
          onVoiceToggle={() =>
            voice.toggleRecording((transcript) => {
              setLauncherExpanded(true);
              setLauncherText((prev) =>
                prev.trim() ? `${prev.trim()} ${transcript}` : transcript
              );
            })
          }
        />
      )}

      {isOpen && (
        <AiWorkspaceShell
          user={user}
          activeTab={activeTab}
          historyCount={records.length}
          chatsOpen={chatsOpen}
          inspectorOpen={inspectorOpen && pendingDrafts.length > 0}
          hasPendingDrafts={pendingDrafts.length > 0}
          onCloseWorkspace={closeWorkspace}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            if (tab === "activity") setMobileInspectorOpen(false);
          }}
          onToggleChats={() => setChatsOpen((prev) => !prev)}
          onOpenPromptHelper={() => setPromptHelperOpen(true)}
          onOpenInspector={() => {
            setInspectorOpen(true);
            setMobileInspectorOpen(true);
          }}
          onNewChat={() => {
            voice.abort();
            startNewChat();
            if (window.innerWidth <= 1050) setChatsOpen(false);
            toast.success("Started a new chat");
          }}
          leftPane={
            <AiChatHistoryPanel
              onClose={() => setChatsOpen(false)}
              onSelectChat={() => {
                voice.abort();
                if (window.innerWidth <= 1050) setChatsOpen(false);
              }}
            />
          }
          centerPane={
            <AiConversationPane
              isRecording={voice.isRecording}
              onVoiceToggle={() =>
                voice.toggleRecording((transcript) => appendToComposer(transcript))
              }
            />
          }
          rightPane={
            <AiExecutionInspector
              mobileVisible={mobileInspectorOpen}
              onClose={() => {
                if (window.innerWidth <= 720) setMobileInspectorOpen(false);
                else setInspectorOpen(false);
              }}
              onViewHistory={() => {
                setActiveTab("activity");
                setMobileInspectorOpen(false);
              }}
            />
          }
        />
      )}

      <AiPromptHelperDrawer
        open={isOpen && promptHelperOpen}
        onClose={() => setPromptHelperOpen(false)}
        onInsertPrompt={(text) => {
          setActiveTab("chat");
          appendToComposer(text);
          requestAnimationFrame(() => {
            document.getElementById("ziel-ai-composer-input")?.focus();
          });
        }}
      />
    </div>
  );
}

/**
 * Global Ziel AI Command Centre host.
 * Mounted once in AppLayout so all authorised tenant roles share the same floating capsule
 * and full-viewport AI workspace without modifying individual portal pages.
 */
export function AiCommandCentre() {
  const { profile, isSSA } = useAuth();
  const features = useTenantFeatures();
  const { pathname } = useLocation();

  const isEnabled =
    features.aiEnabled &&
    !isSSA &&
    Boolean(profile) &&
    !pathname.startsWith("/super-admin");

  const aiUser = useMemo(() => mapProfileToAiUser(profile), [profile]);

  if (!isEnabled) return null;

  return (
    <AiStateProvider user={aiUser}>
      <AiCommandCentreInner />
    </AiStateProvider>
  );
}
