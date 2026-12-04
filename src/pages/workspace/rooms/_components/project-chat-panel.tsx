import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReference } from "convex/server";
import { ArchiveRestore, FolderKanban, History, Navigation, Sparkles, SquarePen, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import ProjectThreadList from "@/components/project-thread-list.tsx";
import ParticipantBadgesBar, { type PresenterActor } from "@/components/participant-badges-bar.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import { summarizeForMemory } from "@/sidepanel/browser-actions.ts";
import { captureBoardSnapshot, captureWorkspaceSnapshot } from "@/pages/workspace/meeting/_lib/capture-board.ts";
import { useOptionalWorkspaceEditorBridge } from "@/pages/workspace/_lib/workspace-editor-bridge-core.ts";
import RoomComposer, { type RoomComposerPayload } from "./room-composer.tsx";
import RoomMessage from "./room-message.tsx";
import type { CrmFollowDirectiveItem } from "./crm-copilot-card.tsx";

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
  facilitatorMode?: boolean;
  onToggleFacilitator?: () => void;
  isMeeting?: boolean;
  isApp?: boolean;
  onPendingCrmDirective?: (
    directive: CrmFollowDirectiveItem,
    messageId: Id<"roomMessages">,
  ) => void;
  onJumpToCrmDirective?: (directive: CrmFollowDirectiveItem) => void;
  pageContext?: {
    title: string;
    url?: string;
    text?: string;
  };
};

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
  facilitatorMode,
  onToggleFacilitator,
  isMeeting = false,
  isApp = false,
  onPendingCrmDirective,
  onJumpToCrmDirective,
  pageContext,
}: ProjectChatPanelProps) {
  const { user } = useAuth();
  const directory = useQuery(api.meeting.getWorkspaceDirectory, { workspaceId });
  const inviteParticipant = useMutation(api.rooms.inviteParticipant);
  const dismissParticipant = useMutation(api.rooms.dismissParticipant);
  const setCurrentPresenter = useMutation(api.rooms.setCurrentPresenter);
  const threads = useQuery(api.projects.listThreads, { roomId });
  const messages = useQuery(api.rooms.listMessages, { roomId, threadId: activeThreadId });
  const send = useMutation(api.rooms.send);
  const stop = useMutation(api.rooms.stop);
  const createThread = useMutation(api.projects.createThread);
  const setThreadArchived = useMutation(api.projects.setThreadArchived);
  const addMemory = useMutation(api.projects.addMemory);
  const addDoc = useMutation(api.projects.addDoc);
  const markDirectPushApplied = useMutation(markRoomDirectPushAppliedRef);
  const bridge = useOptionalWorkspaceEditorBridge();

  const [showThreads, setShowThreads] = useState(false);
  const [creatingThread, setCreatingThread] = useState(false);
  const [canAct, setCanAct] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fallbackMarkedIdsRef = useRef<Set<string>>(new Set());
  const handledDirectiveIdsRef = useRef<Set<string>>(new Set());

  const last = messages?.at(-1);
  const live = messages?.filter((m) => m.status === "pending" || m.status === "streaming") ?? [];
  const activeThread = threads?.find((t) => t._id === activeThreadId) ?? null;
  const isThreadArchived = activeThread?.status === "archived";
  const activeThreadCount = (threads?.filter((t) => t.status === "active").length ?? 0) + 1;
  const names = participants.map((p) => p.name);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages?.length, last?.content]);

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
          const applied = bridge.applyBuildPatch({
            pushId: dp.id ?? `room:${m._id}`,
            patchJson: pushText,
            targetTab: dp.targetTab,
          });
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
  }, [bridge, messages, markDirectPushApplied]);

  const handleSend = async (payload: RoomComposerPayload): Promise<boolean> => {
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
      const liveBrowserEl = document.querySelector("[data-live-browser-text]");
      const liveBrowserText = liveBrowserEl?.getAttribute("data-live-browser-text")?.trim();
      const liveBrowserUrl = liveBrowserEl?.getAttribute("data-live-browser-url")?.trim();
      const liveBrowserTitle = liveBrowserEl?.getAttribute("data-live-browser-title")?.trim();
      const stageText = liveBrowserText
        ? liveBrowserText.slice(0, 5000)
        : !hasBoardStage
          ? (document.getElementById("workspace-main-stage")?.innerText ?? "").trim().slice(0, 4000) || undefined
          : undefined;
      const resolvedPageContext = pageContext
        ? {
            url: liveBrowserUrl || pageContext.url || (typeof window !== "undefined" ? window.location.href : ""),
            title: liveBrowserTitle || pageContext.title,
            text: liveBrowserText ? liveBrowserText.slice(0, 5000) : pageContext.text ?? stageText,
          }
        : !hasBoardStage || liveBrowserText
          ? {
              url: liveBrowserUrl || (typeof window !== "undefined" ? window.location.href : ""),
              title: liveBrowserTitle || roomName,
              text: stageText,
            }
          : undefined;
      let finalContent = messageContent;
      if (facilitatorMode && finalContent) {
        const hasMention = participants.some((p) =>
          new RegExp(`@${p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(finalContent),
        );
        const leadAgent =
          participants.find((p) => p.systemRole === "chief_of_staff") ?? participants[0];
        if (!hasMention && leadAgent) {
          finalContent = `@${leadAgent.name} ${finalContent}`;
        }
        finalContent = `${finalContent}\n\n[AI Facilitator Mode: ON — help moderate turns, surface open decisions, and summarize key agreements concisely.]`;
      }
      if (canAct && finalContent) {
        finalContent = `${finalContent}\n\n[Board Action Mode: ON — you may update the active canvas item directly if helpful.]`;
      }
      await send({
        roomId,
        threadId: activeThreadId,
        content: finalContent,
        pageContext: resolvedPageContext,
        activeCanvasItemId,
        userEditedCanvas: userEditedCanvas || undefined,
        imageDataUrl: payload.imageDataUrl || autoSnapshot,
        canPushToCenterPane: bridge?.hasCenterPaneTarget() ?? false,
        buildTargetTab: bridge?.getBuildTargetTab(),
        hasPresentationBoard: hasBoardStage,
      });
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not send your message"));
      return false;
    }
  };

  const handleNewChat = async () => {
    if (isArchived || creatingThread) return;
    setCreatingThread(true);
    try {
      const nextId = await createThread({ roomId });
      onSelectThread(nextId);
      setShowThreads(false);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create chat"));
    } finally {
      setCreatingThread(false);
    }
  };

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

  return (
    <div data-right-pane className="flex h-full min-h-0 flex-col bg-sidebar">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold">
          {activeThread?.title ??
            (isMeeting ? "Main meeting chat" : isApp ? `${roomName} chat` : "Main project chat")}
        </h2>
        {onToggleFacilitator && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onToggleFacilitator}
            title="AI Facilitator"
            aria-label="AI Facilitator"
            aria-pressed={Boolean(facilitatorMode)}
            className={cn(
              "size-7 cursor-pointer",
              facilitatorMode
                ? "bg-sky-500/15 text-sky-500 hover:bg-sky-500/20 hover:text-sky-400"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Sparkles className="size-3.5" />
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant={canAct ? "secondary" : "ghost"}
          onClick={() => setCanAct((v) => !v)}
          title={canAct ? "Act ON — AI can update canvas" : "Act OFF"}
          className={cn("h-7 cursor-pointer gap-1 px-2 text-[11px]", canAct && "border border-primary/40 text-primary")}
        >
          <Navigation className="size-3" />
          <span>{canAct ? "Act ON" : "Act"}</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={showThreads ? "secondary" : "ghost"}
          className="h-7 cursor-pointer gap-1 px-2 text-xs"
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
            aria-label="New project chat"
            title="New chat"
            disabled={creatingThread}
            onClick={() => void handleNewChat()}
          >
            <SquarePen className="size-3.5" />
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
            {onToggleFacilitator && (
              <button
                type="button"
                onClick={onToggleFacilitator}
                className={cn(
                  "mt-1 flex max-w-xs cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 text-left text-xs transition",
                  facilitatorMode
                    ? "border-sky-500/40 bg-sky-500/10 text-foreground"
                    : "border-border bg-card/60 text-muted-foreground hover:border-sky-500/40 hover:text-foreground",
                )}
              >
                <Sparkles
                  className={cn(
                    "mt-0.5 size-3.5 shrink-0",
                    facilitatorMode ? "text-sky-500" : "text-muted-foreground",
                  )}
                />
                <span>
                  <span className="font-medium text-foreground">
                    {facilitatorMode ? "AI Facilitator is ON" : "Try AI Facilitator"}
                  </span>{" "}
                  — Let your lead agent moderate turns, track open decisions, and keep the room aligned.
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4 p-4" aria-live="polite">
            {messages.map((m) => (
              <div key={m._id} className="space-y-2">
                <RoomMessage
                  message={m}
                  names={names}
                  onPinMemory={isArchived ? undefined : handlePinMemory}
                  onJumpToCrmDirective={onJumpToCrmDirective}
                />
              </div>
            ))}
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
            busy={live.length > 0}
            onSend={handleSend}
            onStop={() => live.forEach((m) => void stop({ messageId: m._id }))}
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
