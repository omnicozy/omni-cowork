import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReference } from "convex/server";
import { useNavigate } from "react-router-dom";
import {
  ArchiveRestore,
  Check,
  FolderKanban,
  HelpCircle,
  History,
  Navigation,
  PanelRightClose,
  Sparkles,
  Square,
  SquarePen,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import ProjectThreadList from "@/components/project-thread-list.tsx";
import ParticipantBadgesBar, { type PresenterActor } from "@/components/participant-badges-bar.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import { summarizeForMemory } from "@/sidepanel/browser-actions.ts";
import { captureBoardSnapshot, captureWorkspaceSnapshot } from "@/pages/workspace/meeting/_lib/capture-board.ts";
import { useRightPane } from "@/pages/workspace/_lib/use-right-pane.ts";
import { useOptionalWorkspaceEditorBridge } from "@/pages/workspace/_lib/workspace-editor-bridge-core.ts";
import { collectWorkspaceUiSnapshot } from "@/pages/workspace/_lib/collect-ui-snapshot.ts";
import { useOptionalAgentCursor } from "@/pages/workspace/_lib/agent-cursor-context.tsx";
import RoomComposer, { type RoomComposerPayload } from "./room-composer.tsx";
import RoomMessage from "./room-message.tsx";
import type { CrmFollowDirectiveItem } from "./crm-copilot-card.tsx";
import type { WorkspaceNavDirectiveItem } from "./workspace-proposal-cards.tsx";

type DirectPushField = {
  id?: string;
  kind?: "text" | "build_patch";
  targetTab?: string;
  content?: string;
  markdown?: string;
  title?: string;
  status: "pending" | "applied" | "fallback";
};

const markRoomDirectPushAppliedRef = (
  api.rooms as unknown as {
    markDirectPushApplied: FunctionReference<
      "mutation",
      "public",
      { messageId: Id<"roomMessages">; status?: "applied" | "fallback" },
      unknown
    >;
  }
).markDirectPushApplied;

type Participant = {
  _id: Id<"agents">;
  name: string;
  color: string;
  systemRole?: string | null;
};

type ProjectChatPanelProps = {
  workspaceId: Id<"workspaces">;
  roomId: Id<"rooms">;
  roomName: string;
  activeThreadId: Id<"projectThreads"> | undefined;
  onSelectThread: (threadId: Id<"projectThreads"> | undefined) => void;
  activeCanvasItemId?: Id<"projectCanvasItems">;
  onBeforeSend?: () => Promise<boolean>;
  participants: Participant[];
  participantUserIds?: Id<"users">[];
  currentPresenter?: PresenterActor;
  isArchived: boolean;
  archiving: boolean;
  onToggleArchive: () => void;
  isMeeting?: boolean;
  isApp?: boolean;
  facilitatorMode?: boolean;
  onPendingCrmDirective?: (
    directive: CrmFollowDirectiveItem,
    messageId: Id<"roomMessages">,
  ) => void;
  onJumpToCrmDirective?: (directive: CrmFollowDirectiveItem) => void;
  onExternalBuildPatch?: (payload: {
    pushId: string;
    patchJson: string;
    targetTab?: string;
  }) => boolean;
  queuedPrompt?: {
    id: string;
    text: string;
    startNewChat?: boolean;
  } | null;
  onQueuedPromptConsumed?: () => void;
  focusComposerSignal?: number;
  pageContext?: {
    title: string;
    url?: string;
    text?: string;
  };
};

function resolveLivePageContext(
  pageContext: ProjectChatPanelProps["pageContext"],
  fallbackTitle: string,
  hasBoardStage: boolean,
): { url: string; title: string; text?: string } | undefined {
  const liveBrowserEl = document.querySelector("[data-live-browser-text]");
  const liveBrowserText = liveBrowserEl?.getAttribute("data-live-browser-text")?.trim();
  const liveBrowserUrl = liveBrowserEl?.getAttribute("data-live-browser-url")?.trim();
  const liveBrowserTitle = liveBrowserEl?.getAttribute("data-live-browser-title")?.trim();
  const stageText = liveBrowserText
    ? liveBrowserText.slice(0, 5000)
    : !hasBoardStage
      ? (document.getElementById("workspace-main-stage")?.innerText ?? "").trim().slice(0, 4000) || undefined
      : undefined;

  if (pageContext) {
    return {
      url: liveBrowserUrl || pageContext.url || (typeof window !== "undefined" ? window.location.href : ""),
      title: liveBrowserTitle || pageContext.title,
      text: liveBrowserText ? liveBrowserText.slice(0, 5000) : pageContext.text ?? stageText,
    };
  }
  if (!hasBoardStage || liveBrowserText) {
    return {
      url: liveBrowserUrl || (typeof window !== "undefined" ? window.location.href : ""),
      title: liveBrowserTitle || fallbackTitle,
      text: stageText,
    };
  }
  return undefined;
}

export default function ProjectChatPanel({
  workspaceId,
  roomId,
  roomName,
  activeThreadId,
  onSelectThread,
  activeCanvasItemId,
  onBeforeSend,
  participants,
  participantUserIds = [],
  currentPresenter,
  isArchived,
  archiving,
  onToggleArchive,
  isMeeting = false,
  isApp = false,
  facilitatorMode = false,
  onPendingCrmDirective,
  onJumpToCrmDirective,
  onExternalBuildPatch,
  queuedPrompt,
  onQueuedPromptConsumed,
  focusComposerSignal,
  pageContext,
}: ProjectChatPanelProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const rightPane = useRightPane();
  const directory = useQuery(api.meeting.getWorkspaceDirectory, { workspaceId });
  const inviteParticipant = useMutation(api.rooms.inviteParticipant);
  const dismissParticipant = useMutation(api.rooms.dismissParticipant);
  const setCurrentPresenter = useMutation(api.rooms.setCurrentPresenter);
  const threads = useQuery(api.projects.listThreads, { roomId });
  const messages = useQuery(api.rooms.listMessages, { roomId, threadId: activeThreadId });
  const send = useMutation(api.rooms.send);
  const stop = useMutation(api.rooms.stop);
  const createThread = useMutation(api.projects.createThread);
  const ensureFreshThread = useMutation(api.projects.ensureFreshThread);
  const setThreadArchived = useMutation(api.projects.setThreadArchived);
  const addMemory = useMutation(api.projects.addMemory);
  const addDoc = useMutation(api.projects.addDoc);
  const markDirectPushApplied = useMutation(markRoomDirectPushAppliedRef);
  const markWorkspaceNavApplied = useMutation(api.rooms.markWorkspaceNavApplied);
  const setFacilitatorMode = useMutation(api.rooms.setFacilitatorMode);
  const bridge = useOptionalWorkspaceEditorBridge();
  const agentCursor = useOptionalAgentCursor();
  const runCursorPlan = agentCursor?.runPlan;

  const [showThreads, setShowThreads] = useState(false);
  const [creatingThread, setCreatingThread] = useState(false);
  const [fallbackAct, setFallbackAct] = useState(true);
  const canAct = rightPane?.actEnabled ?? fallbackAct;
  const toggleAct = rightPane?.toggleAct ?? (() => setFallbackAct((v) => !v));
  const actRef = useRef(canAct);
  useEffect(() => {
    actRef.current = canAct;
  }, [canAct]);
  const pageContextRef = useRef(pageContext);
  const roomNameRef = useRef(roomName);
  useEffect(() => {
    pageContextRef.current = pageContext;
    roomNameRef.current = roomName;
  }, [pageContext, roomName]);

  const getLatestPageContext = useCallback(() => {
    const hasBoardStage = Boolean(document.getElementById("project-board-stage"));
    const resolved = resolveLivePageContext(
      pageContextRef.current,
      roomNameRef.current,
      hasBoardStage,
    );
    return resolved ? JSON.stringify(resolved) : "";
  }, []);
  const panelRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fallbackMarkedIdsRef = useRef<Set<string>>(new Set());
  const handledDirectiveIdsRef = useRef<Set<string>>(new Set());
  const handledNavIdsRef = useRef<Set<string>>(new Set());
  const [sessionStartedAt] = useState(() => Date.now());
  const seenPlanIdsRef = useRef<Set<string>>(new Set());
  const seededPlansKeyRef = useRef<string | null>(null);
  const lastConsumedQueuedIdRef = useRef<string | null>(null);

  const last = messages?.at(-1);
  const live = messages?.filter((m) => m.status === "pending" || m.status === "streaming") ?? [];
  const activeThread = threads?.find((t) => t._id === activeThreadId) ?? null;
  const isThreadArchived = activeThread?.status === "archived";
  const activeThreadCount = threads?.filter((t) => t.status === "active").length ?? 0;
  const names = participants.map((p) => p.name);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages?.length, last?.content]);

  useEffect(() => {
    if (!messages) return;
    for (const m of messages) {
      const nav = (
        m as unknown as { workspaceNavDirective?: WorkspaceNavDirectiveItem }
      ).workspaceNavDirective;
      if (nav?.status === "pending" && !handledNavIdsRef.current.has(nav.id)) {
        handledNavIdsRef.current.add(nav.id);
        void markWorkspaceNavApplied({ messageId: m._id, directiveId: nav.id }).catch(() => {});
        if (actRef.current) {
          navigate(`/w/${workspaceId}${nav.route}`);
        } else {
          toast.info(`Act paused — click "Open ${nav.label}" in chat to jump.`);
        }
      }
    }
  }, [messages, markWorkspaceNavApplied, navigate, workspaceId]);

  useEffect(() => {
    if (!onPendingCrmDirective || !messages) return;
    for (const m of messages) {
      const directive = (
        m as unknown as { crmFollowDirective?: CrmFollowDirectiveItem }
      ).crmFollowDirective;
      if (
        directive?.status === "pending" &&
        !handledDirectiveIdsRef.current.has(directive.id)
      ) {
        handledDirectiveIdsRef.current.add(directive.id);
        onPendingCrmDirective(directive, m._id);
      }
    }
  }, [messages, onPendingCrmDirective]);

  useEffect(() => {
    if (!bridge || !messages) return;
    for (const m of messages) {
      const dp = (m as unknown as { directPush?: DirectPushField }).directPush;
      const pushText = dp?.content?.trim() || dp?.markdown?.trim();
      if (dp?.status === "pending" && pushText) {
        if (dp.kind === "build_patch") {
          const pushPayload = {
            pushId: dp.id ?? `room:${m._id}`,
            patchJson: pushText,
            targetTab: dp.targetTab,
          };
          const applied =
            bridge.applyBuildPatch(pushPayload) ||
            Boolean(onExternalBuildPatch?.(pushPayload));
          if (applied) {
            void markDirectPushApplied({ messageId: m._id, status: "applied" }).catch(() => {});
          } else if (!fallbackMarkedIdsRef.current.has(m._id)) {
            fallbackMarkedIdsRef.current.add(m._id);
            void markDirectPushApplied({ messageId: m._id, status: "fallback" }).catch(() => {
              fallbackMarkedIdsRef.current.delete(m._id);
            });
          }
          continue;
        }
        if (bridge.hasCenterPaneTarget()) {
          void bridge
            .pushToCenterPane({
              pushId: dp.id ?? `room:${m._id}`,
              markdown: pushText,
              title: dp.title,
              sourceLabel: m.senderName,
            })
            .then((applied) => {
              if (applied) {
                void markDirectPushApplied({ messageId: m._id, status: "applied" }).catch(() => {});
              }
            });
        } else if (!fallbackMarkedIdsRef.current.has(m._id)) {
          fallbackMarkedIdsRef.current.add(m._id);
          void markDirectPushApplied({ messageId: m._id, status: "fallback" }).catch(() => {
            fallbackMarkedIdsRef.current.delete(m._id);
          });
        }
      }
    }
  }, [bridge, messages, markDirectPushApplied, onExternalBuildPatch]);

  const threadPlanKey = `${roomId}:${activeThreadId ?? "main"}`;
  useEffect(() => {
    if (!messages) return;
    if (seededPlansKeyRef.current !== threadPlanKey) {
      seededPlansKeyRef.current = threadPlanKey;
      const initialSeen = new Set<string>();
      for (const m of messages) {
        const plan = m.uiActionPlan;
        if (!plan?.id) continue;
        // Never treat plans created during this live session as stale history.
        const isFromThisSession =
          typeof plan.createdAt === "number" && plan.createdAt >= sessionStartedAt - 5_000;
        if (!isFromThisSession) {
          initialSeen.add(plan.id);
        }
      }
      seenPlanIdsRef.current = initialSeen;
    }

    for (const m of messages) {
      const plan = m.uiActionPlan;
      if (!plan || seenPlanIdsRef.current.has(plan.id)) continue;

      const executedAt = (plan as { executedAt?: string }).executedAt;
      const alreadyStartedOrDone = Boolean(
        executedAt || plan.resolvedAt || plan.completedSteps !== undefined,
      );

      if (plan.status === "approved" && !alreadyStartedOrDone) {
        seenPlanIdsRef.current.add(plan.id);
        if (actRef.current && runCursorPlan) {
          void runCursorPlan({
            messageId: m._id,
            workspaceId,
            plan,
            getPageContext: getLatestPageContext,
          });
        }
      } else if (
        plan.status === "completed" ||
        plan.status === "stopped" ||
        plan.status === "cancelled"
      ) {
        seenPlanIdsRef.current.add(plan.id);
      }
    }
  }, [messages, threadPlanKey, sessionStartedAt, runCursorPlan, workspaceId, getLatestPageContext]);

  const handleSend = async (
    payload: RoomComposerPayload,
    overrideThreadId?: Id<"projectThreads">,
  ): Promise<boolean> => {
    try {
      let messageContent = payload.text;
      if (payload.referenceFile) {
        await addDoc({
          roomId,
          title: payload.referenceFile.name,
          body: payload.referenceFile.content,
        });
        toast.success(`Saved "${payload.referenceFile.name}" to Source Docs`);
        const refTag = `[Attached reference saved to Source Docs: ${payload.referenceFile.name}]`;
        messageContent = messageContent ? `${messageContent}\n\n${refTag}` : refTag;
      }
      if (!messageContent && payload.imageDataUrl) {
        messageContent = "Please review the attached screenshot.";
      }
      const userEditedCanvas = onBeforeSend ? await onBeforeSend() : undefined;
      const hasBoardStage = Boolean(document.getElementById("project-board-stage"));
      const autoSnapshot = !payload.imageDataUrl
        ? await (hasBoardStage
            ? captureBoardSnapshot("project-board-stage")
            : captureWorkspaceSnapshot("workspace-main-stage")
          ).catch(() => undefined)
        : undefined;
      const resolvedPageContext = resolveLivePageContext(pageContext, roomName, hasBoardStage);
      const finalContent = messageContent;
      const resolvedActiveThreadId = overrideThreadId ?? activeThreadId;
      const targetThreadId =
        resolvedActiveThreadId ?? ((await ensureFreshThread({ roomId })) ?? undefined);
      if (targetThreadId && targetThreadId !== activeThreadId) {
        onSelectThread(targetThreadId);
      }
      const uiSnapshot = collectWorkspaceUiSnapshot();
      await send({
        roomId,
        threadId: targetThreadId,
        content: finalContent,
        pageContext: resolvedPageContext,
        uiSnapshot,
        activeCanvasItemId,
        userEditedCanvas: userEditedCanvas || undefined,
        imageDataUrl: payload.imageDataUrl || autoSnapshot,
        canPushToCenterPane: bridge?.hasCenterPaneTarget() ?? false,
        buildTargetTab: bridge?.getBuildTargetTab(),
        hasPresentationBoard: hasBoardStage,
        canAct,
      });
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send your message"));
      return false;
    }
  };

  const handleNewChat = async (): Promise<Id<"projectThreads"> | undefined> => {
    if (isArchived || creatingThread) return undefined;
    setCreatingThread(true);
    try {
      const nextId = await createThread({ roomId });
      onSelectThread(nextId);
      setShowThreads(false);
      return nextId;
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create chat"));
      return undefined;
    } finally {
      setCreatingThread(false);
    }
  };

  const handleSendRef = useRef(handleSend);
  const handleNewChatRef = useRef(handleNewChat);
  useEffect(() => {
    handleSendRef.current = handleSend;
    handleNewChatRef.current = handleNewChat;
  });

  useEffect(() => {
    if (!focusComposerSignal) return;
    const id = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [focusComposerSignal]);

  useEffect(() => {
    if (!queuedPrompt) return;
    if (!roomId || participants.length === 0 || isArchived || creatingThread) return;
    if (messages === undefined || live.length > 0) return;
    if (lastConsumedQueuedIdRef.current === queuedPrompt.id) return;

    lastConsumedQueuedIdRef.current = queuedPrompt.id;
    onQueuedPromptConsumed?.();

    const runQueued = async () => {
      let targetThreadId: Id<"projectThreads"> | undefined;
      if (queuedPrompt.startNewChat) {
        targetThreadId = await handleNewChatRef.current();
      }
      await handleSendRef.current({ text: queuedPrompt.text }, targetThreadId);
    };
    void runQueued();
  }, [
    queuedPrompt,
    roomId,
    participants.length,
    isArchived,
    creatingThread,
    messages,
    live.length,
    onQueuedPromptConsumed,
  ]);

  const handlePinMemory = async (text: string) => {
    try {
      await addMemory({
        roomId,
        text: summarizeForMemory(text),
        kind: "decision",
      });
      toast.success("Saved to project memory");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save project memory"));
    }
  };

  const cosAgent = participants.find((p) => p.systemRole === "chief_of_staff");
  const cosName = cosAgent?.name ?? "Chief of Staff";
  const chatTitle = activeThread?.title ?? "New chat";
  const isBusy = live.length > 0 || Boolean(agentCursor?.isRunning);

  const handleStopAll = () => {
    agentCursor?.stopActivePlan();
    live.forEach((m) => void stop({ messageId: m._id }));
  };

  return (
    <div ref={panelRef} data-right-pane className="flex h-full min-h-0 flex-col bg-sidebar">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b px-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <h2 className="min-w-0 truncate text-xs font-semibold">{chatTitle}</h2>
          {facilitatorMode && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
              <Sparkles className="size-2.5" />
              Facilitation
            </span>
          )}
        </div>
        {!isMeeting && !isArchived && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant={facilitatorMode ? "secondary" : "ghost"}
                aria-label="Assistant menu and facilitation"
                title={
                  facilitatorMode
                    ? "Assistant Menu · Facilitation ON"
                    : "Assistant Menu & Facilitation"
                }
                className={cn(
                  "size-7 cursor-pointer",
                  facilitatorMode
                    ? "border border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Sparkles className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                className="cursor-pointer gap-2 text-xs"
                disabled={live.length > 0}
                onSelect={() => {
                  const targetLabel = pageContext?.title ?? roomName;
                  void handleSend({
                    text: `Please explain the "${targetLabel}" page I currently have open in plain English, including what I can do here and a few quick tips.`,
                  });
                }}
              >
                <HelpCircle className="size-3.5 text-primary" />
                <span>Help with this page</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer justify-between gap-2 text-xs"
                onSelect={() => {
                  const next = !facilitatorMode;
                  void setFacilitatorMode({ roomId, enabled: next })
                    .then(() => {
                      toast.success(
                        next
                          ? "Facilitation Mode ON — send a message when you're ready to start."
                          : "Facilitation Mode OFF",
                      );
                    })
                    .catch((err) =>
                      toast.error(getErrorMessage(err, "Could not toggle facilitation")),
                    );
                }}
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="size-3.5 text-primary" />
                  <span>Toggle Facilitation</span>
                </span>
                {facilitatorMode && <Check className="size-3.5 text-primary" />}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          type="button"
          size="sm"
          variant={canAct ? "secondary" : "ghost"}
          onClick={toggleAct}
          aria-pressed={canAct}
          title={
            canAct
              ? "Act ON — Follow-Me & live Center-Pane Actions active. Click to pause."
              : "Act OFF — Advisory chat only. Click to enable Follow-Me & Actions."
          }
          className={cn(
            "h-7 cursor-pointer gap-1 px-2 text-[11px]",
            canAct
              ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {canAct && <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />}
          <Navigation className="size-3" />
          <span>Act</span>
        </Button>
        {isBusy && (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={handleStopAll}
            aria-label="Stop running agents"
            title="Stop running agents and UI cursor"
            className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
          >
            <Square className="size-3 fill-current" />
            <span>Stop</span>
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant={showThreads ? "secondary" : "ghost"}
          className="h-7 cursor-pointer gap-1 px-1.5 text-xs"
          aria-expanded={showThreads}
          aria-label="Toggle chat threads"
          onClick={() => setShowThreads((v) => !v)}
        >
          {showThreads ? <X className="size-3.5" /> : <History className="size-3.5" />}
          <span>Chats ({activeThreadCount})</span>
        </Button>
        {!isArchived && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            aria-label="New chat"
            title="New chat"
            disabled={creatingThread}
            onClick={() => void handleNewChat()}
          >
            <SquarePen className="size-3.5" />
          </Button>
        )}
        {rightPane && rightPane.open && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
            aria-label={`Collapse ${cosName} chat`}
            title={`Collapse ${cosName} chat`}
            onClick={() => rightPane.setOpen(false)}
          >
            <PanelRightClose className="size-3.5" />
          </Button>
        )}
      </header>

      {showThreads && (
        <div className="max-h-72 shrink-0 overflow-y-auto border-b bg-background/80">
          <ProjectThreadList
            roomId={roomId}
            activeThreadId={activeThreadId}
            onSelectThread={(nextId) => {
              onSelectThread(nextId);
              setShowThreads(false);
            }}
            archivedProject={isArchived}
            compact
          />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {messages === undefined ? (
          <div className="space-y-4 p-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 py-8 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <FolderKanban className="size-5" />
            </div>
            <div className="space-y-1">
              <p className="font-serif text-lg font-semibold">Chat in {roomName}</p>
              <p className="text-xs text-muted-foreground">
                {isMeeting
                  ? "Share this temporary meeting chat, source docs, and memory. @mention an agent below or reset when done."
                  : isApp
                    ? "Your team and AI agents share this chat alongside the live app. Upload a screenshot or @mention an agent below."
                    : "Your project team shares this chat, its source docs, and memory. @mention an agent below to direct it."}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-4" aria-live="polite">
            {messages.map((m, idx) => {
              const isLatestMessage = idx === messages.length - 1;
              return (
                <div key={m._id} className="space-y-2">
                  <RoomMessage
                    message={m}
                    names={names}
                    onPinMemory={isArchived ? undefined : handlePinMemory}
                    onJumpToCrmDirective={onJumpToCrmDirective}
                    getPageContext={getLatestPageContext}
                    onSelectOption={
                      !isArchived && isLatestMessage
                        ? (optText) => void handleSend({ text: optText })
                        : undefined
                    }
                    onTypeOwnOption={
                      !isArchived && isLatestMessage
                        ? () => {
                            panelRef.current?.querySelector("textarea")?.focus();
                          }
                        : undefined
                    }
                    disableOptions={isBusy}
                  />
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <div className="shrink-0 border-t p-3">
        {isArchived ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2.5 text-xs">
            <span className="text-muted-foreground">
              Archived project. Chat, docs, and memory are read-only.
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={archiving}
              onClick={onToggleArchive}
              className="h-7 cursor-pointer text-xs"
            >
              <ArchiveRestore className="size-3.5" /> Restore
            </Button>
          </div>
        ) : isThreadArchived && activeThread ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2.5 text-xs">
            <span className="text-muted-foreground">
              This chat is archived. Restore it to continue messaging.
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void setThreadArchived({ threadId: activeThread._id, archived: false })}
              className="h-7 cursor-pointer text-xs"
            >
              <ArchiveRestore className="size-3.5" /> Restore chat
            </Button>
          </div>
        ) : (
          <RoomComposer
            participants={participants}
            busy={isBusy}
            onSend={handleSend}
            onStop={handleStopAll}
            renderParticipantBar={(mention) =>
              directory ? (
                <ParticipantBadgesBar
                  humans={directory.humans}
                  agents={directory.agents}
                  invitedUserIds={
                    participantUserIds.length > 0
                      ? participantUserIds
                      : user?.id
                        ? [user.id]
                        : []
                  }
                  invitedAgentIds={participants.map((p) => p._id)}
                  currentUserId={user?.id}
                  currentPresenter={currentPresenter}
                  onToggleFloor={(takeFloor) => void setCurrentPresenter({ roomId, takeFloor })}
                  onMentionAgent={mention}
                  onInviteUser={(userId) =>
                    void inviteParticipant({ roomId, participantType: "user", userId })
                  }
                  onInviteAgent={(agentId) =>
                    void inviteParticipant({ roomId, participantType: "agent", agentId })
                  }
                  onDismissUser={(userId) =>
                    void dismissParticipant({ roomId, participantType: "user", userId })
                  }
                  onDismissAgent={(agentId) =>
                    void dismissParticipant({ roomId, participantType: "agent", agentId })
                  }
                />
              ) : null
            }
          />
        )}
      </div>
    </div>
  );
}
