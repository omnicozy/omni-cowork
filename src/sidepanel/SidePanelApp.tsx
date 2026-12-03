import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  ArchiveRestore,
  ArrowLeftRight,
  BookmarkPlus,
  Bot,
  Brain,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownLeft,
  ExternalLink,
  Eye,
  EyeOff,
  FolderKanban,
  Globe,
  History,
  Layers,
  Loader2,
  LogOut,
  MousePointer2,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import ChatComposer, { type ChatComposerSubmitPayload } from "@/components/chat-composer.tsx";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";
import ProjectThreadList from "@/components/project-thread-list.tsx";
import { cn } from "@/lib/utils.ts";
import {
  parseBrowserActions,
  summarizeForMemory,
} from "./browser-actions.ts";
import {
  captureTabScreenshot,
  executeBrowserStep,
  extractPageContext,
  getActiveTabMeta,
  hideAgentCursor,
  insertTextIntoPage,
  listOpenTabs,
  openMainWebApp,
  setAgentOverlay,
  subscribeToTabChanges,
  type ActiveTabMeta,
  type CapturedPageContext,
  type PinnedTabContext,
  type PinnedTabInfo,
} from "./chrome-bridge.ts";
import ProjectTeamDrawer from "./ProjectTeamDrawer.tsx";
import ProposedActionCard from "./ProposedActionCard.tsx";
import { BrandMark, SidePanelAuth } from "./SidePanelAuth.tsx";

type ChatMode = "project" | "agent";

const COLOR_BADGE: Record<string, string> = {
  vermilion: "bg-orange-500 text-white",
  teal: "bg-teal-500 text-white",
  indigo: "bg-indigo-500 text-white",
  amber: "bg-amber-500 text-black",
  rose: "bg-rose-500 text-white",
  olive: "bg-lime-600 text-white",
};

function badgeClass(color?: string) {
  return COLOR_BADGE[color ?? ""] ?? "bg-blue-600 text-white";
}

function MessageActions({
  text,
  modelLabel,
  onPinMemory,
}: {
  text: string;
  modelLabel?: string;
  onPinMemory?: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const [inserting, setInserting] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [pinned, setPinned] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy text");
    }
  };

  const handleInsert = async () => {
    if (!text.trim() || inserting) return;
    setInserting(true);
    try {
      const res = await insertTextIntoPage(text);
      if (!res.ok) {
        toast.error(res.error ?? "Could not insert into page");
        return;
      }
      toast.success(
        res.isPreview
          ? "Copied to clipboard (preview mode)"
          : `Inserted into ${res.targetLabel || "page"}`,
      );
    } finally {
      setInserting(false);
    }
  };

  const handlePin = async () => {
    if (!onPinMemory || pinning || pinned) return;
    setPinning(true);
    try {
      await onPinMemory();
      setPinned(true);
    } finally {
      setPinning(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1 pt-0.5">
      <button
        type="button"
        onClick={() => void handleCopy()}
        title="Copy reply"
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition hover:bg-muted hover:text-foreground"
      >
        {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
        {copied ? "Copied" : "Copy"}
      </button>
      <button
        type="button"
        onClick={() => void handleInsert()}
        disabled={inserting || !text.trim()}
        title="Insert reply into the active text box on this page"
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40"
      >
        {inserting ? <Loader2 className="size-3 animate-spin" /> : <CornerDownLeft className="size-3" />}
        Insert
      </button>
      {onPinMemory && (
        <button
          type="button"
          onClick={() => void handlePin()}
          disabled={pinning || pinned}
          title="Save this reply to project memory"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-60"
        >
          {pinning ? (
            <Loader2 className="size-3 animate-spin" />
          ) : pinned ? (
            <Check className="size-3 text-emerald-500" />
          ) : (
            <Brain className="size-3" />
          )}
          {pinned ? "Saved" : "Pin Memory"}
        </button>
      )}
      {modelLabel && <span className="ml-auto text-[10px] text-muted-foreground">{modelLabel}</span>}
    </div>
  );
}

function isBrowserHandoff(content: string): boolean {
  return content.startsWith("[Browser step completed:");
}

function BrowserStepsCard({ steps }: { steps: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="my-1 rounded-xl border border-border/70 bg-card/60 px-2.5 py-1.5 text-[11px]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 text-left font-medium text-muted-foreground transition hover:text-foreground"
      >
        <Sparkles className="size-3 shrink-0 text-blue-400" />
        <span className="flex-1 truncate">
          Completed {steps.length} browser step{steps.length === 1 ? "" : "s"}
        </span>
        {open ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0" />}
      </button>
      {open && (
        <ul className="mt-1.5 space-y-1 border-t border-border/50 pt-1.5 text-[10.5px] text-muted-foreground">
          {steps.map((s, idx) => (
            <li key={`${idx}-${s.slice(0, 20)}`} className="leading-snug">
              • {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SidePanelWorkspace() {
  const { signOut } = useAuthActions();
  const workspaces = useQuery(api.workspaces.listMine);

  const [selectedWorkspaceId, setWorkspaceId] = useState<Id<"workspaces"> | null>(null);
  const [pickingCompany, setPickingCompany] = useState(false);
  const [selectedMode, setMode] = useState<ChatMode | null>(null);
  const [selectedAgentId, setAgentId] = useState<Id<"agents"> | null>(null);
  const [selectedRoomId, setRoomId] = useState<Id<"rooms"> | null>(null);
  const [threadId, setThreadId] = useState<Id<"projectThreads"> | undefined>(undefined);
  const [sessionId, setSessionId] = useState<Id<"testSessions"> | undefined>(undefined);
  const [showHistory, setShowHistory] = useState(false);
  const [showTeamDrawer, setShowTeamDrawer] = useState(false);

  // Page Awareness & In-Tab Operator state
  const [seePage, setSeePage] = useState(true);
  const [includeScreenshot, setIncludeScreenshot] = useState(true);
  const [canAct, setCanAct] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTabMeta | null>(null);
  const [selectionPreview, setSelectionPreview] = useState<string>("");
  const [refreshingTab, setRefreshingTab] = useState(false);
  const [savingPageDoc, setSavingPageDoc] = useState(false);
  const [pinnedTabs, setPinnedTabs] = useState<PinnedTabInfo[]>([]);
  const [openTabs, setOpenTabs] = useState<PinnedTabInfo[]>([]);
  const [showPinDrawer, setShowPinDrawer] = useState(false);
  const [operatorStatus, setOperatorStatus] = useState<{
    step: number;
    maxSteps: number;
    label: string;
  } | null>(null);
  const [autoCompletedIds, setAutoCompletedIds] = useState<Record<string, boolean>>({});
  const handledProposalIdsRef = useRef<Set<string>>(new Set());
  const sessionSeededRef = useRef<string>("");
  const stopOperatorRef = useRef(false);
  const autoStepCountRef = useRef(0);

  // Composer state
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const feedEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const workspaceId =
    selectedWorkspaceId && workspaces?.some((w) => w._id === selectedWorkspaceId)
      ? selectedWorkspaceId
      : workspaces?.[0]?._id ?? null;

  const agents = useQuery(api.agents.list, workspaceId ? { workspaceId } : "skip");
  const rooms = useQuery(api.rooms.list, workspaceId ? { workspaceId } : "skip");

  const enabledAgents = useMemo(() => (agents ?? []).filter((a) => a.enabled), [agents]);
  const activeProjects = useMemo(
    () => (rooms ?? []).filter((r) => (r.status ?? "active") === "active"),
    [rooms],
  );

  const mode: ChatMode =
    selectedMode ?? (enabledAgents.length === 0 && activeProjects.length > 0 ? "project" : "agent");

  const agentId =
    enabledAgents.length === 0
      ? null
      : selectedAgentId && enabledAgents.some((a) => a._id === selectedAgentId)
        ? selectedAgentId
        : (enabledAgents.find((a) => a.systemRole === "chief_of_staff") ?? enabledAgents[0])._id;

  const roomId =
    activeProjects.length === 0
      ? null
      : selectedRoomId && activeProjects.some((r) => r._id === selectedRoomId)
        ? selectedRoomId
        : activeProjects[0]._id;

  const activeAgent = useQuery(
    api.agents.get,
    mode === "agent" && agentId ? { agentId } : "skip",
  );
  const sessions = useQuery(
    api.test_chat.listSessions,
    mode === "agent" && agentId ? { agentId } : "skip",
  );
  const agentMessages = useQuery(
    api.test_chat.listMessages,
    mode === "agent" && sessionId ? { sessionId } : "skip",
  );

  const activeProject = useQuery(
    api.rooms.get,
    mode === "project" && roomId ? { roomId } : "skip",
  );
  const projectThreads = useQuery(
    api.projects.listThreads,
    mode === "project" && roomId ? { roomId } : "skip",
  );
  const projectMessages = useQuery(
    api.rooms.listMessages,
    mode === "project" && roomId ? { roomId, threadId } : "skip",
  );

  const sendAgentMessage = useMutation(api.test_chat.send);
  const stopAgentMessage = useMutation(api.test_chat.stop);
  const deleteAgentSession = useMutation(api.test_chat.deleteSession);
  const sendProjectMessage = useMutation(api.rooms.send);
  const stopProjectMessage = useMutation(api.rooms.stop);
  const createProjectThread = useMutation(api.projects.createThread);
  const setProjectThreadArchived = useMutation(api.projects.setThreadArchived);
  const addProjectDoc = useMutation(api.projects.addDoc);
  const addProjectMemory = useMutation(api.projects.addMemory);

  // Active tab detection & live updates
  const refreshActiveTab = useCallback(async () => {
    setRefreshingTab(true);
    try {
      const meta = await getActiveTabMeta();
      setActiveTab(meta);
      if (meta && !meta.restricted) {
        const extracted = await extractPageContext();
        setSelectionPreview(extracted.pageContext?.selection ?? "");
      } else {
        setSelectionPreview("");
      }
    } finally {
      setRefreshingTab(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const meta = await getActiveTabMeta();
      if (cancelled) return;
      setActiveTab(meta);
      if (meta && !meta.restricted) {
        const extracted = await extractPageContext();
        if (!cancelled) {
          setSelectionPreview(extracted.pageContext?.selection ?? "");
        }
      } else {
        setSelectionPreview("");
      }
    })();
    const unsub = subscribeToTabChanges((tab) => {
      setActiveTab(tab);
      setSelectionPreview("");
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  // Auto-scroll chat feed
  const messageCount = mode === "agent" ? (agentMessages?.length ?? 0) : (projectMessages?.length ?? 0);
  const lastContent =
    mode === "agent"
      ? agentMessages?.[agentMessages.length - 1]?.content
      : projectMessages?.[projectMessages.length - 1]?.content;

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messageCount, lastContent]);

  const activeStreamingAgentMsg = useMemo(
    () =>
      mode === "agent"
        ? (agentMessages ?? []).find((m) => m.status === "pending" || m.status === "streaming")
        : undefined,
    [mode, agentMessages],
  );

  const activeStreamingProjectMsgs = useMemo(
    () =>
      mode === "project"
        ? (projectMessages ?? []).filter((m) => m.status === "pending" || m.status === "streaming")
        : [],
    [mode, projectMessages],
  );

  const isStreaming = Boolean(activeStreamingAgentMsg) || activeStreamingProjectMsgs.length > 0;

  const handleStop = async () => {
    try {
      if (activeStreamingAgentMsg) {
        await stopAgentMessage({ messageId: activeStreamingAgentMsg._id });
      }
      for (const m of activeStreamingProjectMsgs) {
        await stopProjectMessage({ messageId: m._id });
      }
    } catch {
      toast.error("Could not stop response");
    }
  };

  const handleSavePageToDocs = async () => {
    if (!roomId || savingPageDoc) return;
    setSavingPageDoc(true);
    try {
      const extracted = await extractPageContext();
      if (!extracted.ok || !extracted.pageContext) {
        toast.error(extracted.error ?? "Could not read this page");
        return;
      }
      const { title, text, selection, url } = extracted.pageContext;
      const body = text?.trim() || selection?.trim() || url;
      if (!body) {
        toast.error("No readable content found on this page");
        return;
      }
      await addProjectDoc({
        roomId,
        title: (title || url || "Saved web page").slice(0, 120),
        body,
        sourceUrl: url,
      });
      toast.success(`Saved page to ${activeProject?.name ?? "project"} docs!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save page to project docs");
    } finally {
      setSavingPageDoc(false);
    }
  };

  const handlePinToMemory = async (text: string) => {
    if (!roomId) return;
    const summary = summarizeForMemory(text);
    if (!summary) return;
    try {
      await addProjectMemory({ roomId, text: summary });
      toast.success("Saved to project memory!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save project memory");
    }
  };

  const handleSend = async (
    overrideOrPayload?: string | ChatComposerSubmitPayload,
  ): Promise<boolean> => {
    const payload: ChatComposerSubmitPayload =
      typeof overrideOrPayload === "string"
        ? { text: overrideOrPayload }
        : (overrideOrPayload ?? { text: input });
    const trimmed = payload.text.trim();
    const combined = payload.referenceFile
      ? `${trimmed || "Please review the attached reference."}\n\n[Reference: ${payload.referenceFile.name}]\n${payload.referenceFile.content.slice(0, 3000)}`.slice(
          0,
          4000,
        )
      : trimmed || (payload.imageDataUrl ? "Please review this screenshot." : "");
    if (!combined || sending) return false;
    if (mode === "agent" && !agentId) return false;
    if (mode === "project" && !roomId) return false;

    stopOperatorRef.current = false;
    autoStepCountRef.current = 0;

    setSending(true);
    try {
      if (canAct && seePage && !activeTab?.restricted) {
        void setAgentOverlay({
          agentName: mode === "agent" ? activeAgent?.name ?? "Gaia" : "Gaia",
          label: "Thinking...",
          allowedTabIds,
        });
      }
      const pageCtx = await buildFullPageContext({
        withScreenshot: includeScreenshot && !payload.imageDataUrl,
      });

      if (mode === "agent" && agentId) {
        const nextSessionId = await sendAgentMessage({
          agentId,
          sessionId,
          content: combined,
          pageContext: pageCtx,
          imageDataUrl: payload.imageDataUrl,
        });
        setSessionId(nextSessionId);
      } else if (mode === "project" && roomId) {
        await sendProjectMessage({
          roomId,
          threadId,
          content: combined,
          pageContext: pageCtx,
          imageDataUrl: payload.imageDataUrl,
        });
      }

      if (typeof overrideOrPayload !== "string") setInput("");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send message");
      return false;
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const getTabAllowlist = (tab: ActiveTabMeta | null, extra: PinnedTabInfo[]): number[] => [
    ...(typeof tab?.id === "number" ? [tab.id] : []),
    ...extra.map((t) => t.id),
  ];

  const allowedTabIds = getTabAllowlist(activeTab, pinnedTabs);

  const buildFullPageContext = useCallback(
    async (opts?: { withScreenshot?: boolean }): Promise<CapturedPageContext | undefined> => {
      if (!seePage) return undefined;
      const tabAllowlist = [
        ...(typeof activeTab?.id === "number" ? [activeTab.id] : []),
        ...pinnedTabs.map((t) => t.id),
      ];
      const extracted = await extractPageContext(undefined, tabAllowlist);
      if (!extracted.ok || !extracted.pageContext) return undefined;
      const pageCtx: CapturedPageContext = { ...extracted.pageContext, canAct };
      if (opts?.withScreenshot) {
        const shot = await captureTabScreenshot();
        if (shot.ok && shot.screenshotDataUrl) {
          pageCtx.screenshotDataUrl = shot.screenshotDataUrl;
        }
      }
      if (pinnedTabs.length > 0) {
        const extraTabs: PinnedTabContext[] = [];
        for (const pt of pinnedTabs.slice(0, 4)) {
          if (pt.id === activeTab?.id) continue;
          const ptRes = await extractPageContext(pt.id, tabAllowlist);
          if (ptRes.ok && ptRes.pageContext) {
            extraTabs.push({
              tabId: pt.id,
              title: ptRes.pageContext.title || pt.title,
              url: ptRes.pageContext.url || pt.url,
              text: ptRes.pageContext.text,
              fields: ptRes.pageContext.fields,
              elements: ptRes.pageContext.elements,
            });
          }
        }
        if (extraTabs.length > 0) {
          pageCtx.pinnedTabs = extraTabs;
        }
      }
      return pageCtx;
    },
    [seePage, canAct, pinnedTabs, activeTab],
  );

  const handleOpenPinDrawer = async () => {
    const next = !showPinDrawer;
    setShowPinDrawer(next);
    if (next) {
      const tabs = await listOpenTabs();
      setOpenTabs(tabs);
    }
  };

  const togglePinnedTab = (tab: PinnedTabInfo) => {
    setPinnedTabs((prev) => {
      const exists = prev.some((t) => t.id === tab.id);
      if (exists) return prev.filter((t) => t.id !== tab.id);
      if (prev.length >= 4) {
        toast.message("You can pin up to 4 extra tabs at once.");
        return prev;
      }
      return [...prev, tab];
    });
  };

  const handleStopOperator = async () => {
    stopOperatorRef.current = true;
    setOperatorStatus(null);
    await hideAgentCursor(undefined, allowedTabIds);
    await handleStop();
  };

  // Seed historical message IDs on session/thread switch so old proposals don't auto-run.
  useEffect(() => {
    const key = `${mode}:${mode === "agent" ? sessionId ?? "" : `${roomId ?? ""}:${threadId ?? ""}`}`;
    const msgs = mode === "agent" ? agentMessages : projectMessages;
    if (!msgs || sessionSeededRef.current === key) return;
    sessionSeededRef.current = key;
    for (const m of msgs) {
      if (m.status === "done") {
        handledProposalIdsRef.current.add(m._id);
      }
    }
  }, [mode, sessionId, roomId, threadId, agentMessages, projectMessages]);

  // Auto-run safe browser actions with cute cursor animation, and pause on critical ones.
  useEffect(() => {
    const msgs = mode === "agent" ? agentMessages : projectMessages;
    if (!msgs || msgs.length === 0) return;
    const latest = msgs[msgs.length - 1];
    const isAgentMsg =
      mode === "agent"
        ? (latest as { role?: string }).role === "assistant"
        : (latest as { senderType?: string }).senderType === "agent";
    if (!isAgentMsg || latest.status !== "done") return;
    if (handledProposalIdsRef.current.has(latest._id)) return;
    handledProposalIdsRef.current.add(latest._id);

    const tabAllowlist = [
      ...(typeof activeTab?.id === "number" ? [activeTab.id] : []),
      ...pinnedTabs.map((t) => t.id),
    ];

    const { proposal } = parseBrowserActions(latest.content);
    if (!canAct || !proposal || proposal.hasCritical) {
      void Promise.resolve().then(() => setOperatorStatus(null));
      if (canAct && !proposal) {
        void hideAgentCursor(undefined, tabAllowlist);
      }
      return;
    }

    const actorName =
      mode === "agent"
        ? activeAgent?.name ?? "Gaia"
        : (latest as { senderName?: string }).senderName ?? "Gaia";

    let cancelled = false;
    (async () => {
      const maxSteps = 20;
      const stepNum = Math.min(autoStepCountRef.current + 1, maxSteps);
      const details: string[] = [];

      for (const act of proposal.actions) {
        if (cancelled || stopOperatorRef.current) break;
        setOperatorStatus({
          step: stepNum,
          maxSteps,
          label: `${actorName}: ${act.label}`,
        });
        const res = await executeBrowserStep({
          action: act as unknown as Record<string, unknown>,
          agentName: actorName,
          allowedTabIds: tabAllowlist,
        });
        if (!res.ok) {
          toast.error(res.error ?? `Stopped on "${act.label}"`);
          setOperatorStatus(null);
          return;
        }
        if (res.detail) details.push(res.detail);
      }

      if (cancelled || stopOperatorRef.current) {
        setOperatorStatus(null);
        return;
      }

      setAutoCompletedIds((prev) => ({ ...prev, [latest._id]: true }));

      const didVisualMutation = proposal.actions.some(
        (a) => a.type === "draw" || a.type === "drag" || a.type === "click_at" || a.type === "type_text",
      );
      const shouldSelfCheck = proposal.done && didVisualMutation && includeScreenshot && autoStepCountRef.current === 0;

      if ((!proposal.done || shouldSelfCheck) && autoStepCountRef.current < maxSteps - 1) {
        autoStepCountRef.current += 1;
        setOperatorStatus({
          step: autoStepCountRef.current + 1,
          maxSteps,
          label: shouldSelfCheck
            ? `${actorName} is checking her work...`
            : `${actorName} is checking the updated page...`,
        });
        await new Promise((r) => setTimeout(r, 600));
        if (cancelled || stopOperatorRef.current) {
          setOperatorStatus(null);
          return;
        }
        const nextCtx = await buildFullPageContext({ withScreenshot: includeScreenshot });
        const summaryNote = shouldSelfCheck
          ? `[Browser step completed: ${details.join("; ") || proposal.summary}. Look closely at the updated screenshot and page to check your own work. If anything looks off, incomplete, or needs improvement, fix it now; otherwise confirm what you see.]`
          : `[Browser step completed: ${details.join("; ") || proposal.summary}. Continue the task on the updated page.]`;
        if (mode === "agent" && agentId) {
          await sendAgentMessage({
            agentId,
            sessionId,
            content: summaryNote,
            pageContext: nextCtx,
          });
        } else if (mode === "project" && roomId) {
          await sendProjectMessage({
            roomId,
            threadId,
            content: summaryNote,
            pageContext: nextCtx,
          });
        }
      } else {
        setOperatorStatus(null);
        void hideAgentCursor(undefined, tabAllowlist);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    mode,
    agentMessages,
    projectMessages,
    activeAgent?.name,
    canAct,
    activeTab,
    pinnedTabs,
    includeScreenshot,
    buildFullPageContext,
    agentId,
    sessionId,
    roomId,
    threadId,
    sendAgentMessage,
    sendProjectMessage,
  ]);

  const insertMention = (name: string) => {
    const prefix = input.length > 0 && !input.endsWith(" ") ? " " : "";
    setInput((prev) => `${prev}${prefix}@${name} `);
    inputRef.current?.focus();
  };

  const openWebTarget = () => {
    if (!workspaceId) return openMainWebApp();
    if (mode === "agent" && agentId) {
      return openMainWebApp(`/w/${workspaceId}/agents/${agentId}`);
    }
    if (mode === "project" && roomId) {
      return openMainWebApp(`/w/${workspaceId}/rooms/${roomId}`);
    }
    return openMainWebApp(`/w/${workspaceId}/rooms`);
  };

  const activeThread = useMemo(
    () => (projectThreads ?? []).find((t) => t._id === threadId) ?? null,
    [projectThreads, threadId],
  );
  const isThreadArchived = activeThread?.status === "archived";

  const starterPrompts = activeAgent?.starterPrompts?.filter(Boolean) ?? [];
  const hasTarget = mode === "agent" ? Boolean(agentId) : Boolean(roomId);

  const handleDeleteAgentSession = async (targetSessionId: Id<"testSessions">) => {
    try {
      await deleteAgentSession({ sessionId: targetSessionId });
      if (sessionId === targetSessionId) {
        setSessionId(undefined);
      }
      toast.success("Conversation deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete conversation");
    }
  };

  const handleNewProjectThread = async () => {
    if (!roomId) return;
    try {
      const nextId = await createProjectThread({ roomId });
      setThreadId(nextId);
      setShowHistory(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create new chat");
    }
  };

  const handleToggleThreadArchive = async (targetId: Id<"projectThreads">, archived: boolean) => {
    try {
      await setProjectThreadArchived({ threadId: targetId, archived });
      if (archived && threadId === targetId) {
        setThreadId(undefined);
      }
      toast.success(archived ? "Chat archived" : "Chat restored");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update chat");
    }
  };

  const currentWorkspace = (workspaces ?? []).find((w) => w._id === workspaceId);
  const hasMultipleCompanies = (workspaces?.length ?? 0) > 1;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Slim Top Bar */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <BrandMark />
          <span className="max-w-[160px] truncate text-xs font-semibold text-foreground">
            {currentWorkspace?.name ?? "Company"}
          </span>
          {hasMultipleCompanies && (
            <button
              type="button"
              onClick={() => setPickingCompany((v) => !v)}
              title="All companies"
              aria-label="All companies"
              className={cn(
                "inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition hover:bg-muted hover:text-foreground",
                pickingCompany && "bg-muted text-foreground",
              )}
            >
              <ArrowLeftRight className="size-3" />
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={openWebTarget}
            title="Open in OMNI-COWORK web app"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <ExternalLink className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            title="Sign out"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <LogOut className="size-3.5" />
          </button>
        </div>
      </header>

      {pickingCompany && hasMultipleCompanies ? (
        <main className="flex-1 overflow-y-auto px-4 py-5">
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Your companies
              </p>
              <p className="text-xs text-muted-foreground">
                Each company runs with isolated agents, SOPs, and projects.
              </p>
            </div>
            <div className="space-y-2">
              {(workspaces ?? []).map((ws) => {
                const isSelected = ws._id === workspaceId;
                return (
                  <button
                    key={ws._id}
                    type="button"
                    onClick={() => {
                      setWorkspaceId(ws._id);
                      setAgentId(null);
                      setRoomId(null);
                      setThreadId(undefined);
                      setSessionId(undefined);
                      setMode(null);
                      setShowHistory(false);
                      setShowTeamDrawer(false);
                      setPickingCompany(false);
                    }}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-xs transition hover:border-primary/50 hover:bg-muted/40",
                      isSelected ? "border-primary/50 bg-muted/40" : "border-border bg-card",
                    )}
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center rounded bg-foreground text-[11px] font-semibold text-background">
                      {ws.name[0]?.toUpperCase() ?? "C"}
                    </span>
                    <span className="flex-1 truncate font-medium">{ws.name}</span>
                    {isSelected && <Check className="size-3.5 text-primary" />}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setPickingCompany(false)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Back to {currentWorkspace?.name ?? "company"}
            </button>
          </div>
        </main>
      ) : (
        <>
      {/* Target Picker: Project vs 1-on-1 Agent */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border bg-muted/20 px-3 py-2">
        <div className="flex shrink-0 rounded-lg border border-border bg-background p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => {
              setMode("project");
              setShowHistory(false);
            }}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition",
              mode === "project"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <FolderKanban className="size-3" />
            Project
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("agent");
              setShowHistory(false);
              setShowTeamDrawer(false);
            }}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition",
              mode === "agent"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Bot className="size-3" />
            Agent
          </button>
        </div>

        {mode === "project" ? (
          <select
            aria-label="Select Project"
            value={roomId ?? ""}
            onChange={(e) => {
              setRoomId(e.target.value as Id<"rooms">);
              setThreadId(undefined);
            }}
            className="h-7 min-w-0 flex-1 truncate rounded-md border border-border bg-background px-2 text-xs font-medium outline-none focus:ring-1 focus:ring-ring"
          >
            {activeProjects.length === 0 ? (
              <option value="">No active projects</option>
            ) : (
              activeProjects.map((r) => (
                <option key={r._id} value={r._id} className="bg-popover text-popover-foreground">
                  {r.name}
                </option>
              ))
            )}
          </select>
        ) : (
          <select
            aria-label="Select Agent"
            value={agentId ?? ""}
            onChange={(e) => {
              setAgentId(e.target.value as Id<"agents">);
              setSessionId(undefined);
              setShowHistory(false);
            }}
            className="h-7 min-w-0 flex-1 truncate rounded-md border border-border bg-background px-2 text-xs font-medium outline-none focus:ring-1 focus:ring-ring"
          >
            {enabledAgents.length === 0 ? (
              <option value="">No enabled agents</option>
            ) : (
              enabledAgents.map((a) => (
                <option key={a._id} value={a._id} className="bg-popover text-popover-foreground">
                  {a.name}
                </option>
              ))
            )}
          </select>
        )}

        {mode === "project" && roomId && (
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                setShowTeamDrawer((v) => !v);
                setShowHistory(false);
              }}
              title="Manage project agents & team"
              className={cn(
                "inline-flex size-7 items-center justify-center rounded-md transition",
                showTeamDrawer
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Users className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleNewProjectThread()}
              title="New project chat"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <Plus className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowHistory((v) => !v);
                setShowTeamDrawer(false);
              }}
              title="Project chats"
              className={cn(
                "inline-flex size-7 items-center justify-center rounded-md transition",
                showHistory
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <History className="size-3.5" />
            </button>
          </div>
        )}

        {mode === "agent" && agentId && (
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                setSessionId(undefined);
                setShowHistory(false);
              }}
              title="New chat"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <Plus className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              title="Chat history"
              className={cn(
                "inline-flex size-7 items-center justify-center rounded-md transition",
                showHistory
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <History className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Page Awareness Strip */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-border bg-card/60 px-3 py-1.5 text-[11px]">
        <button
          type="button"
          onClick={() => setSeePage((v) => !v)}
          title={seePage ? "Turn off page awareness" : "Let agent see this tab"}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1.5 text-left transition",
            seePage ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {seePage ? (
            <Eye className="size-3.5 shrink-0 text-blue-500" />
          ) : (
            <EyeOff className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          {activeTab?.favIconUrl && seePage ? (
            <img src={activeTab.favIconUrl} alt="" className="size-3.5 shrink-0 rounded-xs" />
          ) : (
            <Globe className="size-3 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate">
            {!seePage
              ? "Page awareness off"
              : activeTab?.restricted
                ? "Internal browser page (private)"
                : activeTab?.title || "Reading active tab..."}
          </span>
          {seePage && selectionPreview && (
            <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-400">
              Selection
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {mode === "project" && roomId && !activeTab?.restricted && (
            <button
              type="button"
              onClick={() => void handleSavePageToDocs()}
              disabled={savingPageDoc}
              title="Save this webpage into the active project's Source Docs"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-1.5 py-1 text-[10px] font-medium text-foreground transition hover:border-blue-500/50 hover:bg-muted disabled:opacity-50"
            >
              {savingPageDoc ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <BookmarkPlus className="size-3 text-blue-500" />
              )}
              Save to Docs
            </button>
          )}
          {seePage && !activeTab?.restricted && (
            <>
              <button
                type="button"
                onClick={() => void handleOpenPinDrawer()}
                title="Pin extra tabs for cross-tab copying"
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-medium transition",
                  pinnedTabs.length > 0 || showPinDrawer
                    ? "bg-blue-500/15 text-blue-400"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Layers className="size-3" />
                {pinnedTabs.length > 0 ? `${pinnedTabs.length} pinned` : "Pin"}
              </button>
              <button
                type="button"
                onClick={() => setIncludeScreenshot((v) => !v)}
                title={
                  includeScreenshot
                    ? "Visual snapshot armed for next message"
                    : "Attach a screenshot of this tab to your next message"
                }
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-medium transition",
                  includeScreenshot
                    ? "bg-blue-600 text-white"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Camera className="size-3" />
                {includeScreenshot ? "Visual ON" : "Visual"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !canAct;
                  setCanAct(next);
                  if (!next) {
                    stopOperatorRef.current = true;
                    setOperatorStatus(null);
                    void hideAgentCursor(undefined, allowedTabIds);
                  }
                }}
                title={
                  canAct
                    ? "Screen Control ON — agent can use mouse & keyboard on this tab"
                    : "Turn ON to let the agent use mouse & keyboard on this tab"
                }
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-medium transition",
                  canAct
                    ? "bg-emerald-600 text-white"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <MousePointer2 className="size-3" />
                {canAct ? "Act ON" : "Act"}
              </button>
              <button
                type="button"
                onClick={() => void refreshActiveTab()}
                title="Refresh tab context"
                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                <RefreshCw className={cn("size-3", refreshingTab && "animate-spin")} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Optional Pinned Tabs Picker for Cross-Tab Tasks */}
      {showPinDrawer && (
        <div className="max-h-48 shrink-0 overflow-y-auto border-b border-border bg-muted/30 p-2">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-[11px] font-medium text-foreground">
              Pin extra tabs for cross-tab work
            </span>
            <button
              type="button"
              onClick={() => setShowPinDrawer(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
          {openTabs.filter((t) => t.id !== activeTab?.id).length === 0 ? (
            <p className="px-1 py-2 text-[11px] text-muted-foreground">
              Open another website tab in this window to pin it here.
            </p>
          ) : (
            <div className="space-y-1">
              {openTabs
                .filter((t) => t.id !== activeTab?.id)
                .map((t) => {
                  const isPinned = pinnedTabs.some((p) => p.id === t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => togglePinnedTab(t)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] transition",
                        isPinned
                          ? "bg-blue-500/15 font-medium text-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {t.favIconUrl ? (
                        <img src={t.favIconUrl} alt="" className="size-3.5 shrink-0 rounded-xs" />
                      ) : (
                        <Globe className="size-3.5 shrink-0" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                      {isPinned && <Check className="size-3.5 shrink-0 text-blue-400" />}
                    </button>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* Optional Project Agents Drawer */}
      {showTeamDrawer && mode === "project" && workspaceId && activeProject && (
        <ProjectTeamDrawer
          project={activeProject}
          workspaceAgents={agents ?? []}
          onClose={() => setShowTeamDrawer(false)}
        />
      )}

      {/* Optional Project Chats / Threads Drawer (Antigravity Style) */}
      {showHistory && mode === "project" && roomId && (
        <div className="max-h-64 shrink-0 overflow-y-auto border-b border-border bg-muted/30">
          <ProjectThreadList
            compact
            roomId={roomId}
            activeThreadId={threadId}
            onSelectThread={(nextId) => {
              setThreadId(nextId);
              setShowHistory(false);
            }}
          />
        </div>
      )}

      {/* Optional History Drawer for 1-on-1 Agent Mode */}
      {showHistory && mode === "agent" && (
        <div className="max-h-48 shrink-0 overflow-y-auto border-b border-border bg-muted/30 p-2">
          <div className="mb-1.5 flex items-center justify-between px-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">Recent chats</span>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
          {(sessions ?? []).length === 0 ? (
            <p className="px-1.5 py-2 text-xs text-muted-foreground">No previous chats yet.</p>
          ) : (
            <div className="space-y-1">
              {(sessions ?? []).map((s) => (
                <div
                  key={s._id}
                  className={cn(
                    "flex items-center gap-1 rounded-md px-1 py-0.5 transition",
                    s._id === sessionId
                      ? "bg-primary/15 font-medium text-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSessionId(s._id);
                      setShowHistory(false);
                    }}
                    className="min-w-0 flex-1 truncate px-1 py-1 text-left text-xs"
                  >
                    {s.title}
                  </button>
                  <ConfirmDeleteButton
                    itemName={s.title}
                    itemType="conversation"
                    ariaLabel={`Delete ${s.title}`}
                    onConfirm={() => handleDeleteAgentSession(s._id)}
                    className="size-6 shrink-0 cursor-pointer text-muted-foreground hover:text-destructive"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Clean Chat Feed */}
      <main className="flex-1 overflow-y-auto px-3 py-3">
        {mode === "agent" ? (
          !agentId ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
              <Bot className="size-6 opacity-50" />
              <p>Create or enable an AI agent in OMNI-COWORK to start chatting.</p>
            </div>
          ) : !sessionId || (agentMessages ?? []).length === 0 ? (
            <div className="flex h-full flex-col justify-between py-4">
              <div className="my-auto space-y-3 text-center">
                <div
                  className={cn(
                    "mx-auto flex size-10 items-center justify-center rounded-xl text-sm font-bold shadow-xs",
                    badgeClass(activeAgent?.color),
                  )}
                >
                  {(activeAgent?.name?.[0] ?? "A").toUpperCase()}
                </div>
                <div className="space-y-1">
                  <h1 className="text-sm font-semibold">{activeAgent?.name ?? "Agent"}</h1>
                  <p className="mx-auto max-w-[260px] text-xs text-muted-foreground">
                    {activeAgent?.description || "Ask anything about this webpage or your workspace."}
                  </p>
                </div>

                {seePage && !activeTab?.restricted && selectionPreview && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => void handleSend("Explain the text I highlighted")}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-foreground transition hover:border-blue-500/50 hover:bg-muted"
                    >
                      <Sparkles className="size-2.5 text-blue-500" />
                      Explain highlighted text
                    </button>
                  </div>
                )}

                {starterPrompts.length > 0 && (
                  <div className="space-y-1.5 pt-2">
                    {starterPrompts.slice(0, 3).map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void handleSend(prompt)}
                        className="block w-full rounded-lg border border-border bg-card px-3 py-2 text-left text-xs text-foreground transition hover:border-blue-500/50 hover:bg-muted"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {(agentMessages ?? []).map((m) => {
                if (m.role === "user") {
                  if (isBrowserHandoff(m.content)) {
                    const cleanStep = m.content
                      .replace(/^\[Browser step completed:\s*/i, "")
                      .replace(/\]$/, "");
                    return <BrowserStepsCard key={m._id} steps={[cleanStep]} />;
                  }
                  return (
                    <div key={m._id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-blue-600 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-white">
                        {m.content}
                      </div>
                    </div>
                  );
                }
                const { displayContent, proposal, pendingBlock } = parseBrowserActions(m.content);
                const isLive = m.status === "pending" || m.status === "streaming";
                return (
                  <div key={m._id} className="flex items-start gap-2">
                    <div
                      className={cn(
                        "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold",
                        badgeClass(activeAgent?.color),
                      )}
                    >
                      {(activeAgent?.name?.[0] ?? "A").toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold">{activeAgent?.name ?? "Agent"}</span>
                        {isLive && <Loader2 className="size-3 animate-spin text-blue-500" />}
                      </div>
                      {m.status === "error" ? (
                        <p className="rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
                          {m.error || "Could not generate a reply."}
                        </p>
                      ) : displayContent ? (
                        <MarkdownContent
                          compact
                          text={displayContent}
                          streaming={m.status === "streaming"}
                        />
                      ) : isLive && !proposal ? (
                        <p className="text-xs text-muted-foreground">
                          {pendingBlock ? "Preparing page action..." : "Thinking..."}
                        </p>
                      ) : null}
                      {m.status === "done" && proposal && (
                        <ProposedActionCard
                          proposal={proposal}
                          agentName={activeAgent?.name ?? "Gaia"}
                          allowedTabIds={allowedTabIds}
                          autoCompleted={Boolean(autoCompletedIds[m._id])}
                        />
                      )}
                      {m.status === "done" && displayContent && (
                        <MessageActions text={displayContent} modelLabel={m.trace?.model} />
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={feedEndRef} />
            </div>
          )
        ) : !roomId ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
            <FolderKanban className="size-6 opacity-50" />
            <p>Create an active Project in OMNI-COWORK to collaborate with your team.</p>
          </div>
        ) : (projectMessages ?? []).length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <FolderKanban className="size-7 text-blue-500" />
            <h1 className="text-sm font-semibold">{activeProject?.name ?? "Project"}</h1>
            {activeProject?.description ? (
              <p className="line-clamp-3 max-w-[260px] text-xs text-muted-foreground">
                {activeProject.description}
              </p>
            ) : (
              <p className="max-w-[260px] text-xs text-muted-foreground">
                Message the project team or @mention an agent. Use &ldquo;Save to Docs&rdquo; above to add this page to the project.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {(projectMessages ?? []).map((m) => {
              if (m.senderType === "user") {
                if (isBrowserHandoff(m.content)) {
                  const cleanStep = m.content
                    .replace(/^\[Browser step completed:\s*/i, "")
                    .replace(/\]$/, "");
                  return <BrowserStepsCard key={m._id} steps={[cleanStep]} />;
                }
                return (
                  <div key={m._id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-blue-600 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-white">
                      {m.content}
                    </div>
                  </div>
                );
              }
              if (m.senderType === "system") {
                return (
                  <div key={m._id} className="py-1 text-center text-[11px] text-muted-foreground">
                    {m.content}
                  </div>
                );
              }
              const { displayContent, proposal, pendingBlock } = parseBrowserActions(m.content);
              const isLive = m.status === "pending" || m.status === "streaming";
              return (
                <div key={m._id} className="flex items-start gap-2">
                  <div
                    className={cn(
                      "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold",
                      badgeClass(m.senderColor),
                    )}
                  >
                    {(m.senderName?.[0] ?? "A").toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold">{m.senderName}</span>
                      {isLive && <Loader2 className="size-3 animate-spin text-blue-500" />}
                    </div>
                    {m.status === "error" ? (
                      <p className="rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
                        {m.error || "Could not generate a reply."}
                      </p>
                    ) : displayContent ? (
                      <MarkdownContent
                        compact
                        text={displayContent}
                        highlightNames={activeProject?.participants.map((p) => p.name)}
                        streaming={m.status === "streaming"}
                      />
                    ) : isLive && !proposal ? (
                      <p className="text-xs text-muted-foreground">
                        {pendingBlock ? "Preparing page action..." : "Thinking..."}
                      </p>
                    ) : null}
                    {m.status === "done" && proposal && (
                      <ProposedActionCard
                        proposal={proposal}
                        agentName={m.senderName ?? "Gaia"}
                        allowedTabIds={allowedTabIds}
                        autoCompleted={Boolean(autoCompletedIds[m._id])}
                      />
                    )}
                    {m.status === "done" && displayContent && (
                      <MessageActions
                        text={displayContent}
                        onPinMemory={() => handlePinToMemory(displayContent)}
                      />
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={feedEndRef} />
          </div>
        )}
      </main>

      {/* Live In-Tab Operator Status + Emergency Stop */}
      {operatorStatus && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5 text-blue-300">
            <MousePointer2 className="size-3.5 shrink-0 animate-pulse text-blue-400" />
            <span className="truncate font-medium">
              Step {operatorStatus.step}/{operatorStatus.maxSteps} • {operatorStatus.label}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleStopOperator()}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-destructive px-2 py-0.5 text-[10px] font-semibold text-destructive-foreground transition hover:opacity-90"
          >
            <Square className="size-2.5 fill-current" />
            Stop
          </button>
        </div>
      )}

      {/* Bottom Composer */}
      <footer className="shrink-0 border-t border-border bg-background p-2.5">

        {mode === "project" && activeProject && activeProject.participants.length > 0 && (
          <div className="mb-1.5 flex flex-wrap gap-1">
            {activeProject.participants.map((p) => (
              <button
                key={p._id}
                type="button"
                onClick={() => insertMention(p.name)}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition hover:border-blue-500/50 hover:text-foreground"
              >
                @{p.name}
              </button>
            ))}
          </div>
        )}

        {mode === "project" && isThreadArchived && activeThread ? (
          <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-[11px]">
            <span className="text-muted-foreground">This chat is archived.</span>
            <button
              type="button"
              onClick={() => void handleToggleThreadArchive(activeThread._id, false)}
              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-blue-500"
            >
              <ArchiveRestore className="size-3" /> Restore
            </button>
          </div>
        ) : (
          <ChatComposer
            compact
            inputId="sidepanel-composer-input"
            textareaRef={inputRef}
            value={input}
            onValueChange={setInput}
            disabled={sending || !hasTarget}
            busy={isStreaming}
            onStop={() => void handleStop()}
            onSend={handleSend}
            onCaptureScreen={async () => {
              const shot = await captureTabScreenshot();
              if (shot.ok && shot.screenshotDataUrl) return shot.screenshotDataUrl;
              if (shot.error) toast.error(shot.error);
              return null;
            }}
            placeholder={
              mode === "agent"
                ? `Ask ${activeAgent?.name ?? "agent"}, paste a screenshot, or dictate...`
                : `Message ${activeThread?.title || activeProject?.name || "project"}, paste a screenshot, or dictate...`
            }
          />
        )}
      </footer>
        </>
      )}
    </div>
  );
}

function MicPermissionSetup() {
  const [status, setStatus] = useState<"requesting" | "granted" | "denied">("requesting");
  const [errMsg, setErrMsg] = useState("");

  const requestMic = useCallback(async () => {
    setStatus("requesting");
    setErrMsg("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) {
        track.stop();
      }
      setStatus("granted");
      setTimeout(() => window.close(), 1200);
    } catch (err) {
      setStatus("denied");
      setErrMsg(err instanceof Error ? err.message : "Microphone access was denied.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        if (!cancelled) {
          setStatus("granted");
          setTimeout(() => window.close(), 1200);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus("denied");
          setErrMsg(err instanceof Error ? err.message : "Microphone access was denied.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <BrandMark />
        <h1 className="text-base font-semibold">
          {status === "granted"
            ? "Microphone Enabled!"
            : status === "denied"
              ? "Microphone Permission Needed"
              : "Allow Microphone Access"}
        </h1>
        <p className="text-xs text-muted-foreground">
          {status === "granted"
            ? "You can now use voice dictation in the OMNI-COWORK Side Panel. Closing this tab..."
            : status === "denied"
              ? errMsg || "Click Allow in Chrome's address bar, then try again."
              : "Chrome requires microphone permission in a regular tab once before the Side Panel can use voice dictation."}
        </p>
        {status === "denied" && (
          <button
            type="button"
            onClick={() => void requestMic()}
            className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
          >
            Try Again
          </button>
        )}
      </div>
    </div>
  );
}

export default function SidePanelApp() {
  const isMicSetup =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mic") === "1";
  const { isAuthenticated, isLoading } = useConvexAuth();

  if (isMicSetup) {
    return <MicPermissionSetup />;
  }

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <SidePanelAuth />;
  }

  return <SidePanelWorkspace />;
}
