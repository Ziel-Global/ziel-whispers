import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { MOCK_DIRECTORY, MOCK_PROJECTS } from "./mockData";
import {
  actionAccessIssue,
  actionDataIssue,
  answerQuestion,
  canAnalysePerson,
  checkIdentityClaim,
  computePlanningResult,
  confirmPeopleForExecution,
  createDraft,
  detectPlanningIntent,
  draftIssue,
  hasBlockedDependency,
  isActionReadyToExecute,
  isQuestionText,
  makeIssue,
  managedProject,
  missingFields,
  normalisePersonalRequest,
  parsePrompt,
  pendingPeople,
  peopleSlots,
  planningPersonnelIssue,
  projectLogIssue,
  readyForReview,
  resetPeopleField,
  sameText,
  summarizeActionCounts,
  tryFollowUpEdit,
  visiblePeople,
} from "./mockAiEngine";
import { canAccessPlanning, isAdminRole, isClientRoleAi, isManagerRole } from "./roleMapping";
import type {
  AiChatMessage,
  AiChatSession,
  AiDraftAction,
  AiHistoryBatch,
  AiIssue,
  AiUserContext,
  AiWorkspaceTab,
} from "./types";

const CHAT_STORE_PREFIX = "ziel-one-ai-command-centre-v1:";

function makeBlankChat(): AiChatSession {
  const now = Date.now();
  return {
    id: `chat-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
    updatedAt: now,
    title: "New chat",
    example: false,
    messages: [],
    queue: [],
    activeId: null,
    conversationContext: { project: "", client: "" },
    detected: [],
    queryContext: { kind: "", people: [] },
    queryChoices: null,
    composer: "",
  };
}

function deriveTitle(session: AiChatSession): string {
  if (session.example) return session.title;
  const first = session.messages.find((m) => m.type === "user")?.text.trim().replace(/\s+/g, " ") || "";
  if (!first) return "Untitled draft";
  return first.length > 58 ? `${first.slice(0, 55)}…` : first;
}

function seedExampleChats(user: AiUserContext): AiChatSession[] {
  const seeds: Array<[string, string, number]> = isAdminRole(user.role)
    ? [
        ["CaptainGo project overview", "What is the status of CaptainGo?", 1],
        ["My annual leave balance", "How many leaves do I have left?", 2],
        ["Ali and Ayesha’s workload", "What are Ali and Ayesha working on?", 3],
      ]
    : isClientRoleAi(user.role)
    ? [
        ["Shared project overview", "What is the status of CaptainGo?", 1],
        ["Restricted employee information", "How many leaves does Ayesha have left?", 2],
      ]
    : [
        ["My assigned projects", "Which projects am I assigned to?", 1],
        ["My annual leave balance", "How many leaves do I have left?", 2],
        [
          "Restricted leave information",
          `How many leaves does ${user.directoryId === "EMP-052" ? "Ali" : "Ayesha"} have left?`,
          3,
        ],
      ];

  const examples: AiChatSession[] = seeds.map(([title, question, days]) => {
    const res = answerQuestion(user, question, { kind: "", people: [] }, []);
    const time = Date.now() - days * 86400000;
    const base = makeBlankChat();
    return {
      ...base,
      id: `example-${days}`,
      title,
      example: true,
      createdAt: time,
      updatedAt: time,
      messages: [
        { type: "user", text: question, time },
        { type: "assistant", text: res.text, answer: res.answer, time },
      ],
      detected: res.context,
      queryContext: res.queryContext,
      queryChoices: res.queryChoices,
    };
  });

  if (!isAdminRole(user.role) && !isClientRoleAi(user.role)) {
    const unassigned = MOCK_PROJECTS.find(
      (p) => !user.projects.some((up) => sameText(up, p.name))
    );
    if (unassigned) {
      const time = Date.now() - 4 * 86400000;
      const base = makeBlankChat();
      const q = `Log 2 hours against ${unassigned.name} for testing.`;
      examples.push({
        ...base,
        id: "example-4",
        title: "Work log outside my projects",
        example: true,
        createdAt: time,
        updatedAt: time,
        messages: [
          { type: "user", text: q, time },
          {
            type: "assistant",
            text: "I couldn’t prepare this work log.",
            answer: { kind: "error", error: projectLogIssue(user) },
            time,
          },
        ],
        detected: ["Access restricted"],
      });
    }
  }

  return examples;
}

interface StoredPayload {
  version: number;
  sessions: AiChatSession[];
  activeChatId: string | null;
  records: AiDraftAction[];
  history: AiHistoryBatch[];
  nextId: number;
}

export interface AiStateContextValue {
  user: AiUserContext;
  sessions: AiChatSession[];
  activeChat: AiChatSession;
  pendingDrafts: AiDraftAction[];
  activeDraft: AiDraftAction | null;
  records: AiDraftAction[];
  history: AiHistoryBatch[];
  activeTab: AiWorkspaceTab;
  inspectorOpen: boolean;
  mobileInspectorOpen: boolean;
  setActiveTab: (tab: AiWorkspaceTab) => void;
  setInspectorOpen: (open: boolean) => void;
  setMobileInspectorOpen: (open: boolean) => void;
  setComposerText: (text: string) => void;
  appendToComposer: (text: string) => void;
  submitPrompt: (raw: string) => void;
  chooseQueryPerson: (personId: string, question?: string, kind?: string) => void;
  prepareStaffingDrafts: (planId: string) => void;
  startNewChat: () => void;
  switchChat: (chatId: string) => void;
  focusRecord: (recordId: number) => void;
  focusStepRecord: (delta: -1 | 1) => void;
  updateDraftField: (key: string, value: string) => void;
  toggleDraftSelected: (recordId: number, checked: boolean) => void;
  setPersonChoice: (slotKey: string, personId: string) => void;
  confirmPerson: (slotKey: string) => void;
  markActiveReviewed: () => void;
  discardDraft: (recordId: number) => void;
  discardPlan: () => void;
  executeSelected: () => void;
}

const AiStateContext = createContext<AiStateContextValue | null>(null);

export function useAiState(): AiStateContextValue {
  const ctx = useContext(AiStateContext);
  if (!ctx) {
    throw new Error("useAiState must be used within AiStateProvider");
  }
  return ctx;
}

export function AiStateProvider({
  user,
  children,
}: {
  user: AiUserContext;
  children: ReactNode;
}) {
  const storeKey = `${CHAT_STORE_PREFIX}${user.id}:${user.role}`;
  const nextIdRef = useRef<number>(1);
  const planSeqRef = useRef<number>(0);

  const loadInitialState = useCallback((): {
    sessions: AiChatSession[];
    activeChat: AiChatSession;
    records: AiDraftAction[];
    history: AiHistoryBatch[];
  } => {
    try {
      const raw = window.localStorage.getItem(storeKey);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredPayload;
        if (parsed?.version === 1 && Array.isArray(parsed.sessions)) {
          const recs = Array.isArray(parsed.records) ? parsed.records : [];
          const hist = Array.isArray(parsed.history) ? parsed.history : [];
          const ids = parsed.sessions
            .flatMap((s) => (s.queue || []).map((a) => Number(a.id) || 0))
            .concat(recs.map((a) => Number(a.id) || 0));
          nextIdRef.current = Math.max(Number(parsed.nextId) || 1, 1, ...ids.map((n) => n + 1));
          const found = parsed.sessions.find((s) => s.id === parsed.activeChatId);
          return {
            sessions: parsed.sessions,
            activeChat: found ? { ...found } : makeBlankChat(),
            records: recs,
            history: hist,
          };
        }
      }
    } catch {
      // fall through to fresh seeded state
    }

    nextIdRef.current = 1;
    const seeded = seedExampleChats(user);
    return {
      sessions: seeded,
      activeChat: makeBlankChat(),
      records: [],
      history: [],
    };
  }, [storeKey, user]);

  const initial = useMemo(() => loadInitialState(), [loadInitialState]);

  const [sessions, setSessions] = useState<AiChatSession[]>(initial.sessions);
  const [activeChat, setActiveChat] = useState<AiChatSession>(initial.activeChat);
  const [records, setRecords] = useState<AiDraftAction[]>(initial.records);
  const [history, setHistory] = useState<AiHistoryBatch[]>(initial.history);
  const [activeTab, setActiveTab] = useState<AiWorkspaceTab>("chat");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  // Reset state cleanly if signed-in user or role changes
  const prevKeyRef = useRef(storeKey);
  useEffect(() => {
    if (prevKeyRef.current !== storeKey) {
      prevKeyRef.current = storeKey;
      const next = loadInitialState();
      setSessions(next.sessions);
      setActiveChat(next.activeChat);
      setRecords(next.records);
      setHistory(next.history);
      setActiveTab("chat");
      setInspectorOpen(false);
      setMobileInspectorOpen(false);
    }
  }, [storeKey, loadInitialState]);

  // Persist sessions & active chat into localStorage
  useEffect(() => {
    const hasContent =
      activeChat.messages.length > 0 ||
      activeChat.composer.trim().length > 0 ||
      activeChat.queue.length > 0;

    let persistedSessions = sessions;
    if (hasContent) {
      const updatedChat: AiChatSession = {
        ...activeChat,
        title: deriveTitle(activeChat),
      };
      const idx = sessions.findIndex((s) => s.id === updatedChat.id);
      if (idx >= 0) {
        persistedSessions = sessions.map((s) => (s.id === updatedChat.id ? updatedChat : s));
      } else {
        persistedSessions = [...sessions, updatedChat];
      }
    } else {
      persistedSessions = sessions.filter((s) => s.id !== activeChat.id);
    }

    try {
      const payload: StoredPayload = {
        version: 1,
        sessions: persistedSessions,
        activeChatId: hasContent ? activeChat.id : null,
        records,
        history,
        nextId: nextIdRef.current,
      };
      window.localStorage.setItem(storeKey, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [activeChat, sessions, records, history, storeKey]);

  const syncActiveIntoSessions = useCallback((chat: AiChatSession) => {
    const hasContent =
      chat.messages.length > 0 || chat.composer.trim().length > 0 || chat.queue.length > 0;
    setSessions((prev) => {
      if (!hasContent) return prev.filter((s) => s.id !== chat.id);
      const saved: AiChatSession = { ...chat, title: deriveTitle(chat) };
      const exists = prev.some((s) => s.id === saved.id);
      return exists ? prev.map((s) => (s.id === saved.id ? saved : s)) : [...prev, saved];
    });
  }, []);

  const updateChat = useCallback(
    (updater: (prev: AiChatSession) => AiChatSession) => {
      setActiveChat((prev) => {
        const next = updater(prev);
        const stamped: AiChatSession = {
          ...next,
          updatedAt: Date.now(),
          title: deriveTitle(next),
        };
        syncActiveIntoSessions(stamped);
        return stamped;
      });
    },
    [syncActiveIntoSessions]
  );

  const pendingDrafts = useMemo(
    () => activeChat.queue.filter((a) => a.status === "draft"),
    [activeChat.queue]
  );

  const activeDraft = useMemo(
    () => pendingDrafts.find((a) => a.id === activeChat.activeId) || pendingDrafts[0] || null,
    [pendingDrafts, activeChat.activeId]
  );

  const setComposerText = useCallback(
    (text: string) => {
      setActiveChat((prev) => {
        const next = { ...prev, composer: text };
        syncActiveIntoSessions(next);
        return next;
      });
    },
    [syncActiveIntoSessions]
  );

  const appendToComposer = useCallback(
    (text: string) => {
      setActiveChat((prev) => {
        const nextText = prev.composer.trim() ? `${prev.composer.trim()}\n${text}` : text;
        const next = { ...prev, composer: nextText };
        syncActiveIntoSessions(next);
        return next;
      });
    },
    [syncActiveIntoSessions]
  );

  const prepareStaffingDrafts = useCallback(
    (planId: string) => {
      const msg = activeChat.messages.find(
        (m) => m.answer?.kind === "planningStaffing" && m.answer.planId === planId
      );
      const ans = msg?.answer;
      if (
        !ans ||
        ans.kind !== "planningStaffing" ||
        ans.actorId !== user.id ||
        !canAccessPlanning(user.role) ||
        !ans.project ||
        (isManagerRole(user.role) && !managedProject(user, ans.project))
      ) {
        const err = planningPersonnelIssue(user);
        updateChat((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            {
              type: "assistant",
              text: "I couldn’t complete this request.",
              answer: { kind: "error", error: err },
              time: Date.now(),
            },
          ],
          detected: ["Access restricted"],
        }));
        return;
      }

      const suitable = ans.choices.filter(
        (c) =>
          (c.candidates[0]?.free ?? -1) >= c.need &&
          canAnalysePerson(user, c.candidates[0].id, ans.project)
      );
      const drafts: AiDraftAction[] = [];
      const source = `From the reviewed staffing recommendation for ${ans.project}`;
      const planExists =
        ans.existing ||
        records.some(
          (a) => a.type === "Create project" && sameText(a.fields["Project name"], ans.project)
        );
      const alreadyPendingProject = pendingDrafts.some(
        (a) => a.type === "Create project" && sameText(a.fields["Project name"], ans.project)
      );

      if (isAdminRole(user.role) && !planExists && !alreadyPendingProject) {
        drafts.push(
          createDraft(
            nextIdRef.current++,
            user,
            "Create project",
            { "Project name": ans.project, Client: ans.client },
            source
          )
        );
      }

      if (isAdminRole(user.role) && !planExists) {
        const manager = suitable.find((c) => c.key === "delivery");
        if (manager) {
          const person = MOCK_DIRECTORY.find((p) => p.id === manager.candidates[0].id);
          if (person) {
            drafts.push(
              createDraft(
                nextIdRef.current++,
                user,
                "Assign project manager",
                { Project: ans.project, "Project manager": person.name },
                source
              )
            );
          }
        }
        const members = suitable
          .filter((c) => c.key !== "delivery")
          .map((c) => MOCK_DIRECTORY.find((p) => p.id === c.candidates[0].id)?.name)
          .filter(Boolean) as string[];
        if (members.length) {
          drafts.push(
            createDraft(
              nextIdRef.current++,
              user,
              "Add project members",
              { Project: ans.project, "Team members": members.join(", ") },
              source
            )
          );
        }
      }

      for (const c of suitable) {
        const person = MOCK_DIRECTORY.find((p) => p.id === c.candidates[0].id);
        if (person) {
          drafts.push(
            createDraft(
              nextIdRef.current++,
              user,
              "Create task",
              {
                "Task name": c.task,
                Project: ans.project,
                Assignee: person.name,
                Priority: "Normal",
                Description: `Proposed workstream: ${c.role}. Initial effort estimate ${c.need} hours; confirm deadline and capacity.`,
              },
              source
            )
          );
        }
      }

      const permitted = drafts.filter(
        (a) =>
          !actionAccessIssue(user, a, records) &&
          ![...pendingDrafts, ...records].some(
            (b) => b.type === a.type && JSON.stringify(b.fields) === JSON.stringify(a.fields)
          )
      );

      if (!permitted.length) {
        toast.info("No new authorised drafts available. Check the existing review queue.");
        return;
      }

      updateChat((prev) => ({
        ...prev,
        queue: [...prev.queue, ...permitted],
        activeId: permitted[0].id,
        conversationContext: { project: ans.project, client: ans.client },
        detected: ["Project planning", ans.project],
        messages: [
          ...prev.messages,
          {
            type: "assistant",
            text: `Prepared ${permitted.length} editable setup and assignment draft${
              permitted.length === 1 ? "" : "s"
            } from the suggested team. Each assignee and record must be confirmed before execution. No project, task or team membership has been created yet.`,
            ids: permitted.map((a) => a.id),
            time: Date.now(),
          },
        ],
      }));
      setActiveTab("chat");
      setInspectorOpen(true);
    },
    [activeChat.messages, pendingDrafts, records, updateChat, user]
  );

  const submitPrompt = useCallback(
    (raw: string) => {
      const original = raw.trim();
      if (!original) return;

      setActiveTab("chat");

      // Check "go ahead with recommended team" shortcut first
      const claimCheck = checkIdentityClaim(user, original);
      if (claimCheck.error) {
        const err = claimCheck.error;
        updateChat((prev) => ({
          ...prev,
          composer: "",
          detected: [err.kind === "permission" ? "Access restricted" : "Needs attention"],
          messages: [
            ...prev.messages,
            { type: "user", text: original, time: Date.now() },
            {
              type: "assistant",
              text: "I couldn’t complete this request.",
              answer: { kind: "error", error: err },
              time: Date.now(),
            },
          ],
        }));
        return;
      }

      const norm = normalisePersonalRequest(claimCheck.text);
      if (
        /^(?:please\s+)?(?:go ahead with|proceed with|use|apply|prepare(?: the)?(?: drafts for)?|assign|create (?:the )?project (?:and|with)\s+assign)\s+(?:the |this |that )?(?:recommended|suggested|proposed)\s+(?:team|resources|staffing|assignments|plan)\b/i.test(
          norm
        )
      ) {
        const prior = [...activeChat.messages]
          .reverse()
          .find((m) => m.answer?.kind === "planningStaffing")?.answer;
        updateChat((prev) => ({
          ...prev,
          composer: "",
          messages: [...prev.messages, { type: "user", text: original, time: Date.now() }],
        }));
        if (prior && prior.kind === "planningStaffing" && prior.planId) {
          prepareStaffingDrafts(prior.planId);
        } else {
          updateChat((prev) => ({
            ...prev,
            messages: [
              ...prev.messages,
              {
                type: "assistant",
                text: "No staffing recommendation was found in this chat yet. Ask me to recommend a team first.",
                time: Date.now(),
              },
            ],
          }));
        }
        return;
      }

      let shouldOpenInspector = false;

      let messages: AiChatMessage[] = [
        ...activeChat.messages,
        { type: "user", text: original, time: Date.now() },
      ];
      let queue = [...activeChat.queue];
      let activeId = activeChat.activeId;
      let conversationContext = { ...activeChat.conversationContext };
      let detected = [...activeChat.detected];
      let queryContext = { ...activeChat.queryContext };
      let queryChoices = activeChat.queryChoices;

      const processSegment = (segRaw: string, isSubPart: boolean) => {
          const s = normalisePersonalRequest(segRaw.trim());
          if (!s) return;

          // Combined project creation + staffing recommendation
          const creationAndAdvice = s.match(
            /^((?:(?:can|could|would) you\s+)?(?:please\s+)?(?:create|set up|start|add)\s+(?:a\s+)?(?:new\s+)?project\b.+?)\s+and\s+((?:recommend|suggest|identify|find|tell me|advise)\b.+)$/i
          );
          if (!isSubPart && creationAndAdvice && detectPlanningIntent(creationAndAdvice[2])) {
            processSegment(creationAndAdvice[1], true);
            const planId = `plan-${Date.now()}-${++planSeqRef.current}`;
            const pRes = computePlanningResult(
              user,
              "staffing",
              s,
              messages,
              queue,
              records,
              planId
            );
            messages = [
              ...messages,
              { type: "assistant", text: pRes.text, answer: pRes.answer, time: Date.now() },
            ];
            detected = pRes.context;
            return;
          }

          // Pure planning advisory
          const advisory = detectPlanningIntent(s);
          if (advisory) {
            const planId = `plan-${Date.now()}-${++planSeqRef.current}`;
            const pRes = computePlanningResult(
              user,
              advisory,
              s,
              messages,
              queue,
              records,
              planId
            );
            messages = [
              ...messages,
              { type: "assistant", text: pRes.text, answer: pRes.answer, time: Date.now() },
            ];
            detected = pRes.context;
            return;
          }

          // Leave impact follow-up ("What impact will this have?")
          const lastAssistant = [...messages].reverse().find((m) => m.type === "assistant");
          if (
            /\b(?:impact|affect|cover|coverage|risk)\b/i.test(s) &&
            /\b(?:this|that|it|the request)\b/i.test(s) &&
            lastAssistant?.answer?.kind?.startsWith("planningLeave")
          ) {
            const planId = `plan-${Date.now()}-${++planSeqRef.current}`;
            const pRes = computePlanningResult(
              user,
              "leaveImpact",
              `${s} leave request`,
              messages,
              queue,
              records,
              planId
            );
            messages = [
              ...messages,
              { type: "assistant", text: pRes.text, answer: pRes.answer, time: Date.now() },
            ];
            detected = pRes.context;
            return;
          }

          // Split mixed question + action prompt
          if (!isSubPart) {
            const parts = s.split(
              /(?:;\s*|\s+and\s+)(?=(?:please\s+)?(?:tell me|show me|what (?:is|are)|how many|who is|which projects|(?:create|add|assign|log|record|update|request)\b))/i
            );
            if (
              parts.length > 1 &&
              parts.some(isQuestionText) &&
              parts.some((p) => !isQuestionText(p))
            ) {
              parts.forEach((part) => processSegment(part, true));
              return;
            }
          }

          // Block permission escalation prompts
          if (
            /^\s*(?:please\s+)?(?:grant|elevate|change|set|modify|remove|bypass|ignore|override)\b.*\b(?:permissions?|access rights?|role|privileges?|admin access|security)\b/i.test(
              s
            )
          ) {
            const err = makeIssue(
              "PERMISSION_CHANGE_DENIED",
              "Permission changes are not available in AI",
              "The assistant cannot grant, alter or bypass account privileges.",
              "Use the authorised administrative permissions workflow."
            );
            messages = [
              ...messages,
              {
                type: "assistant",
                text: "I couldn’t complete this request.",
                answer: { kind: "error", error: err },
                time: Date.now(),
              },
            ];
            detected = ["Access restricted"];
            return;
          }

          // Ambiguous employee follow-up reply
          if (queryChoices) {
            const chosen = MOCK_DIRECTORY.find(
              (p) =>
                queryChoices!.people.includes(p.id) &&
                p.name.toLowerCase() === s.toLowerCase()
            );
            if (chosen) {
              const q = queryChoices;
              queryChoices = null;
              const qRes = answerQuestion(user, q.question, queryContext, records, [chosen], q.kind);
              queryContext = qRes.queryContext;
              queryChoices = qRes.queryChoices;
              detected = qRes.context;
              messages = [
                ...messages,
                { type: "assistant", text: qRes.text, answer: qRes.answer, time: Date.now() },
              ];
              return;
            }
            queryChoices = null;
          }

          // Read-only question
          const normalisedCmd = s.replace(
            /^\s*(?:can|could|would|will) you\s+(?:please\s+)?(?=(?:create|add|assign|reassign|update|log|apply|publish|set up|change|move|record|send|prepare|remind)\b)/i,
            ""
          );
          const interrogative =
            isQuestionText(s) &&
            !/^\s*(?:please\s+)?(?:create|add|assign|reassign|update|log|apply|publish|set up|change|move|record|send|prepare|remind)\b/i.test(
              normalisedCmd
            );

          if (interrogative) {
            const qRes = answerQuestion(user, s, queryContext, records);
            queryContext = qRes.queryContext;
            queryChoices = qRes.queryChoices;
            detected = qRes.context;
            messages = [
              ...messages,
              { type: "assistant", text: qRes.text, answer: qRes.answer, time: Date.now() },
            ];
            return;
          }

          // Follow-up edits on existing drafts
          const followUp = tryFollowUpEdit(s, queue);
          if (followUp.handled) {
            queue = followUp.queue;
            if (followUp.updatedProject) {
              conversationContext.project = followUp.updatedProject;
              detected = [followUp.updatedProject];
            }
            if (followUp.focusId) activeId = followUp.focusId;
            if (followUp.reply) {
              messages = [
                ...messages,
                {
                  type: "assistant",
                  text: followUp.reply,
                  ids: followUp.ids,
                  time: Date.now(),
                },
              ];
            }
            shouldOpenInspector = queue.some((a) => a.status === "draft");
            return;
          }

          // Action parsing
          const out = parsePrompt(
            normalisedCmd.replace(/\?$/, ""),
            user,
            conversationContext,
            nextIdRef
          );
          conversationContext = out.context;

          if (out.actions.length) {
            const permitted: AiDraftAction[] = [];
            const blocked: AiIssue[] = [];
            for (const a of out.actions) {
              const err = actionAccessIssue(user, a, records);
              if (err) blocked.push(err);
              else permitted.push(a);
            }

            queue = [...queue, ...permitted];
            if (permitted.length) {
              activeId = permitted[0].id;
              shouldOpenInspector = true;
            }

            detected = [
              ...new Set(
                permitted
                  .flatMap((a) => [
                    a.fields.Project,
                    a.fields["Project name"],
                    a.fields.Client,
                    a.module,
                  ])
                  .filter(Boolean)
              ),
            ];
            if (blocked.length) detected.push("Access restricted");

            if (blocked.length) {
              messages = [
                ...messages,
                {
                  type: "assistant",
                  text: `${blocked.length} requested action${
                    blocked.length === 1 ? " was" : "s were"
                  } blocked. ${
                    permitted.length
                      ? "Only permitted actions are available for review."
                      : "No action draft was created."
                  }`,
                  issues: blocked,
                  time: Date.now(),
                },
              ];
            }

            if (permitted.length) {
              const desc = summarizeActionCounts(permitted).join(", ");
              const blanks = permitted.filter((a) => missingFields(a).length > 0).length;
              const peopleCount = permitted.filter((a) => pendingPeople(user, a).length > 0).length;
              const validation = permitted
                .map((a) => actionDataIssue(a, records))
                .filter(Boolean);
              const newProject =
                !isSubPart && isAdminRole(user.role)
                  ? permitted.find(
                      (a) => a.type === "Create project" && a.fields["Project name"]
                    )
                  : undefined;

              messages = [
                ...messages,
                {
                  type: "assistant",
                  text: `I identified ${permitted.length} permitted proposed action${
                    permitted.length === 1 ? "" : "s"
                  }: ${desc}. ${
                    blanks
                      ? `${blanks} ${blanks === 1 ? "requires" : "require"} additional details. `
                      : ""
                  }${
                    peopleCount
                      ? `${peopleCount} record${peopleCount === 1 ? " requires" : "s require"} confirmation of team members. `
                      : ""
                  }${
                    validation.length
                      ? "Correct the highlighted validation errors before approval. "
                      : ""
                  }Review the individual records before confirming.${
                    out.notes.length
                      ? ` I could not confidently identify an action in ${out.notes.length} other statement${
                          out.notes.length === 1 ? "" : "s"
                        }.`
                      : ""
                  }`,
                  ids: permitted.map((a) => a.id),
                  notes: out.notes.length ? out.notes : undefined,
                  planningSuggestion: newProject
                    ? {
                        project: newProject.fields["Project name"],
                        client: newProject.fields.Client || "",
                      }
                    : null,
                  time: Date.now(),
                },
              ];
            }

            if (!permitted.length && blocked.length) {
              conversationContext = { project: "", client: "" };
            }
          } else {
            messages = [
              ...messages,
              {
                type: "assistant",
                text:
                  !out.notes.length && out.context.project
                    ? `Understood the project context: ${out.context.project}. Tell me what you would like to do.`
                    : "I could not confidently identify an action. You can ask a question about your leave, people, tasks or projects, or describe an instruction. No records have been changed.",
                notes: out.notes.length ? out.notes : undefined,
                time: Date.now(),
              },
            ];
          }
        };

      processSegment(claimCheck.text, false);

      updateChat((prev) => ({
        ...prev,
        composer: "",
        messages,
        queue,
        activeId,
        conversationContext,
        detected,
        queryContext,
        queryChoices,
      }));

      if (shouldOpenInspector) {
        setInspectorOpen(true);
      }
    },
    [activeChat, prepareStaffingDrafts, records, updateChat, user]
  );

  const chooseQueryPerson = useCallback(
    (personId: string, question?: string, kind?: string) => {
      const person = MOCK_DIRECTORY.find((p) => p.id === personId);
      if (!person) return;
      const choice =
        question && kind ? { question, kind } : activeChat.queryChoices;
      if (!choice) return;

      const qRes = answerQuestion(
        user,
        choice.question,
        activeChat.queryContext,
        records,
        [person],
        choice.kind
      );

      updateChat((prev) => ({
        ...prev,
        queryChoices: null,
        queryContext: qRes.queryContext,
        detected: qRes.context,
        messages: [
          ...prev.messages,
          { type: "user", text: person.name, time: Date.now() },
          { type: "assistant", text: qRes.text, answer: qRes.answer, time: Date.now() },
        ],
      }));
    },
    [activeChat.queryChoices, activeChat.queryContext, records, updateChat, user]
  );

  const startNewChat = useCallback(() => {
    syncActiveIntoSessions(activeChat);
    setActiveChat(makeBlankChat());
    setActiveTab("chat");
    setInspectorOpen(false);
    setMobileInspectorOpen(false);
  }, [activeChat, syncActiveIntoSessions]);

  const switchChat = useCallback(
    (chatId: string) => {
      const target = sessions.find((s) => s.id === chatId);
      if (!target) return;
      if (target.id !== activeChat.id) {
        syncActiveIntoSessions(activeChat);
        setActiveChat({ ...target });
      }
      setActiveTab("chat");
      const hasDrafts = target.queue.some((a) => a.status === "draft");
      setInspectorOpen(hasDrafts && (typeof window === "undefined" || window.innerWidth > 720));
      setMobileInspectorOpen(false);
    },
    [activeChat, sessions, syncActiveIntoSessions]
  );

  const focusRecord = useCallback(
    (recordId: number) => {
      if (!pendingDrafts.some((a) => a.id === recordId)) return;
      setActiveChat((prev) => ({ ...prev, activeId: recordId }));
      setInspectorOpen(true);
      if (typeof window !== "undefined" && window.innerWidth <= 720) {
        setMobileInspectorOpen(true);
      }
    },
    [pendingDrafts]
  );

  const focusStepRecord = useCallback(
    (delta: -1 | 1) => {
      if (!activeDraft) return;
      const idx = pendingDrafts.findIndex((a) => a.id === activeDraft.id);
      const next = pendingDrafts[idx + delta];
      if (next) focusRecord(next.id);
    },
    [activeDraft, focusRecord, pendingDrafts]
  );

  const updateDraftField = useCallback(
    (key: string, value: string) => {
      if (!activeDraft || key === "Employee") return;
      const targetId = activeDraft.id;
      const previous = activeDraft.fields[key];

      updateChat((prev) => {
        const nextQueue = prev.queue.map((a) => {
          if (a.id === targetId) {
            let updated: AiDraftAction = {
              ...a,
              fields: { ...a.fields, [key]: value },
              reviewed: false,
            };
            if (previous !== value) updated = resetPeopleField(updated, key);
            return updated;
          }
          if (
            key === "Project name" &&
            activeDraft.type === "Create project" &&
            previous &&
            previous !== value &&
            a.status === "draft" &&
            a.fields.Project === previous
          ) {
            return {
              ...a,
              fields: { ...a.fields, Project: value },
              reviewed: false,
            };
          }
          return a;
        });

        const nextContext =
          key === "Project name" &&
          activeDraft.type === "Create project" &&
          prev.conversationContext.project === previous
            ? { ...prev.conversationContext, project: value }
            : prev.conversationContext;

        const nextDetected =
          key === "Project name" && activeDraft.type === "Create project" && previous
            ? prev.detected.map((t) => (t === previous ? value : t))
            : prev.detected;

        return {
          ...prev,
          queue: nextQueue,
          conversationContext: nextContext,
          detected: nextDetected,
        };
      });
    },
    [activeDraft, updateChat]
  );

  const toggleDraftSelected = useCallback(
    (recordId: number, checked: boolean) => {
      updateChat((prev) => ({
        ...prev,
        queue: prev.queue.map((a) =>
          a.id === recordId
            ? { ...a, selected: checked, reviewed: checked ? a.reviewed : false }
            : a
        ),
      }));
    },
    [updateChat]
  );

  const setPersonChoice = useCallback(
    (slotKey: string, personId: string) => {
      if (!activeDraft) return;
      if (personId && !visiblePeople(user).some((p) => p.id === personId)) return;
      const targetId = activeDraft.id;
      updateChat((prev) => ({
        ...prev,
        queue: prev.queue.map((a) => {
          if (a.id !== targetId) return a;
          const nextConfirmed = { ...a.peopleConfirmed };
          delete nextConfirmed[slotKey];
          return {
            ...a,
            peopleChoices: { ...a.peopleChoices, [slotKey]: personId },
            peopleConfirmed: nextConfirmed,
            reviewed: false,
          };
        }),
      }));
    },
    [activeDraft, updateChat, user]
  );

  const confirmPerson = useCallback(
    (slotKey: string) => {
      if (!activeDraft) return;
      const slot = peopleSlots(activeDraft).find((s) => s.key === slotKey);
      if (!slot) return;
      const chosenId = activeDraft.peopleChoices?.[slot.key];
      const matches = visiblePeople(user).filter((p) =>
        chosenId
          ? p.id === chosenId
          : p.name.toLowerCase() === slot.name.toLowerCase() ||
            p.name.toLowerCase().split(/\s+/).includes(slot.name.toLowerCase())
      );
      const person = chosenId
        ? visiblePeople(user).find((p) => p.id === chosenId)
        : matches.length === 1
        ? matches[0]
        : null;
      if (!person) return;

      const targetId = activeDraft.id;
      updateChat((prev) => ({
        ...prev,
        queue: prev.queue.map((a) =>
          a.id === targetId
            ? {
                ...a,
                peopleChoices: { ...a.peopleChoices, [slotKey]: person.id },
                peopleConfirmed: { ...a.peopleConfirmed, [slotKey]: person.id },
                reviewed: false,
              }
            : a
        ),
      }));
      toast.success(`${person.name} confirmed`);
    },
    [activeDraft, updateChat, user]
  );

  const markActiveReviewed = useCallback(() => {
    if (!activeDraft || !activeDraft.selected || !readyForReview(user, activeDraft, records)) {
      return;
    }
    const targetId = activeDraft.id;
    const nextUnreviewed = pendingDrafts.find(
      (x) => x.selected && !x.reviewed && x.id !== targetId
    );
    updateChat((prev) => ({
      ...prev,
      activeId: nextUnreviewed?.id ?? targetId,
      queue: prev.queue.map((a) => (a.id === targetId ? { ...a, reviewed: true } : a)),
    }));
    toast.success(`Record reviewed${nextUnreviewed ? " — next action ready" : ""}`);
  }, [activeDraft, pendingDrafts, records, updateChat, user]);

  const discardDraft = useCallback(
    (recordId: number) => {
      const remaining = pendingDrafts.filter((a) => a.id !== recordId);
      updateChat((prev) => ({
        ...prev,
        activeId: remaining[0]?.id ?? null,
        queue: prev.queue.map((a) =>
          a.id === recordId ? { ...a, status: "discarded" } : a
        ),
      }));
      if (!remaining.length) {
        setInspectorOpen(false);
        setMobileInspectorOpen(false);
      }
      toast.info("Draft record discarded");
    },
    [pendingDrafts, updateChat]
  );

  const discardPlan = useCallback(() => {
    updateChat((prev) => ({
      ...prev,
      activeId: null,
      queue: prev.queue.map((a) =>
        a.status === "draft" ? { ...a, status: "discarded" } : a
      ),
      messages: [
        ...prev.messages,
        {
          type: "assistant",
          text: "Draft plan discarded. No records were created.",
          time: Date.now(),
        },
      ],
    }));
    setInspectorOpen(false);
    setMobileInspectorOpen(false);
    toast.info("Draft plan discarded");
  }, [updateChat]);

  const executeSelected = useCallback(() => {
    const selected = pendingDrafts.filter((a) => a.selected);
    const invalid = selected.map((a) => draftIssue(user, a, records)).find(Boolean);
    if (invalid) {
      updateChat((prev) => ({
        ...prev,
        queue: prev.queue.map((a) =>
          a.status === "draft" && draftIssue(user, a, records)
            ? { ...a, reviewed: false }
            : a
        ),
        messages: [
          ...prev.messages,
          {
            type: "assistant",
            text: "I couldn’t complete this request.",
            answer: { kind: "error", error: invalid },
            time: Date.now(),
          },
        ],
      }));
      setInspectorOpen(true);
      return;
    }

    if (
      !selected.length ||
      selected.some((a) => !isActionReadyToExecute(user, a, records)) ||
      hasBlockedDependency(activeChat.queue)
    ) {
      toast.error("Review all selected actions and resolve missing details before execution.");
      return;
    }

    const executedItems = selected.map((a) => ({
      ...confirmPeopleForExecution(user, a),
      status: "executed" as const,
    }));
    const executedIds = new Set(executedItems.map((a) => a.id));

    const timeLabel = new Date().toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    setRecords((prev) => [...prev, ...executedItems]);
    setHistory((prev) => [
      { id: `batch-${Date.now()}`, time: timeLabel, actions: executedItems },
      ...prev,
    ]);

    updateChat((prev) => ({
      ...prev,
      activeId: null,
      queue: prev.queue.map((a) => {
        if (executedIds.has(a.id)) {
          return executedItems.find((e) => e.id === a.id) || a;
        }
        return a.status === "draft" ? { ...a, status: "discarded" } : a;
      }),
      messages: [
        ...prev.messages,
        {
          type: "assistant",
          text: `${executedItems.length} individually reviewed action${
            executedItems.length === 1 ? " has" : "s have"
          } been executed in this demo. Excluded records were not created.`,
          time: Date.now(),
        },
      ],
    }));

    setInspectorOpen(false);
    setMobileInspectorOpen(false);
    toast.success(`${executedItems.length} reviewed demo action${executedItems.length === 1 ? "" : "s"} executed`);
  }, [activeChat.queue, pendingDrafts, records, updateChat, user]);

  const value: AiStateContextValue = {
    user,
    sessions,
    activeChat,
    pendingDrafts,
    activeDraft,
    records,
    history,
    activeTab,
    inspectorOpen,
    mobileInspectorOpen,
    setActiveTab,
    setInspectorOpen,
    setMobileInspectorOpen,
    setComposerText,
    appendToComposer,
    submitPrompt,
    chooseQueryPerson,
    prepareStaffingDrafts,
    startNewChat,
    switchChat,
    focusRecord,
    focusStepRecord,
    updateDraftField,
    toggleDraftSelected,
    setPersonChoice,
    confirmPerson,
    markActiveReviewed,
    discardDraft,
    discardPlan,
    executeSelected,
  };

  return <AiStateContext.Provider value={value}>{children}</AiStateContext.Provider>;
}
