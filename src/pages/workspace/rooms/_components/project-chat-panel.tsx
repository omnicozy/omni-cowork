import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ArchiveRestore, Check, FilePlus2, FileText, FolderKanban, History, Layers, Navigation, Sparkles, SquarePen, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import ProjectThreadList from "@/components/project-thread-list.tsx";
import ParticipantBadgesBar, { type PresenterActor } from "@/components/participant-badges-bar.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import { summarizeForMemory } from "@/sidepanel/browser-actions.ts";
import { captureBoardSnapshot, captureWorkspaceSnapshot } from "@/pages/workspace/meeting/_lib/capture-board.ts";
import { useOptionalAgentDraft } from "@/pages/workspace/agent/_lib/use-agent-draft.ts";
import { parseBlocks } from "@/pages/workspace/agent/_lib/instruction-blocks.ts";
import InstructionDraftPreviewDialog from "@/pages/workspace/agent/_components/instructions/instruction-draft-preview-dialog.tsx";
import RoomComposer, { type RoomComposerPayload } from "./room-composer.tsx";
import RoomMessage from "./room-message.tsx";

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
  selectedSnippet?: { title: string; text: string } | null;
  onClearSnippet?: () => void;
  participants: Participant[];
  participantUserIds?: Id<"users">[];
  currentPresenter?: PresenterActor;
  isArchived: boolean;
  archiving: boolean;
  onToggleArchive: () => void;
  facilitatorMode?: boolean;
  onToggleFacilitator?: () => void;
  isMeeting?: boolean;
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
  selectedSnippet,
  onClearSnippet,
  participants,
  participantUserIds = [],
  currentPresenter,
  isArchived,
  archiving,
  onToggleArchive,
  facilitatorMode,
  onToggleFacilitator,
  isMeeting = false,
  pageContext,
}: ProjectChatPanelProps) {
  const { user } = useAuth();
  const directory = useQuery(api.meeting.getWorkspaceDirectory, { workspaceId });
  const inviteParticipant = useMutation(api.rooms.inviteParticipant);
  const dismissParticipant = useMutation(api.rooms.dismissParticipant);
  const setCurrentPresenter = useMutation(api.rooms.setCurrentPresenter);
  const threads = useQuery(api.projects.listThreads, { roomId });
  const messages = useQuery(api.rooms.listMessages, { roomId, threadId: activeThreadId });
  const canvasProposals = useQuery(api.projects.listCanvasProposals, { roomId });
  const send = useMutation(api.rooms.send);
  const stop = useMutation(api.rooms.stop);
  const createThread = useMutation(api.projects.createThread);
  const setThreadArchived = useMutation(api.projects.setThreadArchived);
  const resolveCanvasProposal = useMutation(api.projects.resolveCanvasProposal);
  const [resolvingProposalId, setResolvingProposalId] = useState<Id<"canvasProposals"> | null>(null);
  const addMemory = useMutation(api.projects.addMemory);
  const addDoc = useMutation(api.projects.addDoc);

  const [showThreads, setShowThreads] = useState(false);
  const [creatingThread, setCreatingThread] = useState(false);
  const [canAct, setCanAct] = useState(false);
  const resolveInstructionDraft = useMutation(api.rooms.resolveInstructionDraft);
  const draftCtx = useOptionalAgentDraft();
  const [resolvingDraftId, setResolvingDraftId] = useState<Id<"roomMessages"> | null>(null);
  const [previewDraft, setPreviewDraft] = useState<{
    messageId: Id<"roomMessages">;
    title: string;
    markdown: string;
  } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const last = messages?.at(-1);
  const live = messages?.filter((m) => m.status === "pending" || m.status === "streaming") ?? [];
  const activeThread = threads?.find((t) => t._id === activeThreadId) ?? null;
  const isThreadArchived = activeThread?.status === "archived";
  const activeThreadCount = (threads?.filter((t) => t.status === "active").length ?? 0) + 1;
  const names = participants.map((p) => p.name);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages?.length, last?.content]);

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
      if (selectedSnippet) {
        const quoted = selectedSnippet.text
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n");
        const snippetHeader = `[Selected excerpt from "${selectedSnippet.title}":\n${quoted}]`;
        messageContent = messageContent ? `${snippetHeader}\n\n${messageContent}` : snippetHeader;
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
      const stageText = !hasBoardStage
        ? (document.getElementById("workspace-main-stage")?.innerText ?? "").trim().slice(0, 4000) || undefined
        : undefined;
      const resolvedPageContext = pageContext
        ? {
            url: pageContext.url ?? (typeof window !== "undefined" ? window.location.href : ""),
            title: pageContext.title,
            text: pageContext.text ?? stageText,
          }
        : !hasBoardStage
          ? {
              url: typeof window !== "undefined" ? window.location.href : "",
              title: roomName,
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
      });
      onClearSnippet?.();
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
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold">
          {activeThread?.title ?? (isMeeting ? "Main meeting chat" : "Main project chat")}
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
            {messages.map((m) => {
              const msgProposals = (canvasProposals ?? []).filter((p) => p.messageId === m._id);
              return (
                <div key={m._id} className="space-y-2">
                  <RoomMessage
                    message={m}
                    names={names}
                    onPinMemory={isArchived ? undefined : handlePinMemory}
                  />
                  {m.instructionDraft && (() => {
                    const draftCard = m.instructionDraft;
                    const blockCount = parseBlocks(draftCard.markdown).length;
                    const matchesOpenAgent = Boolean(draftCtx && draftCtx.agent._id === draftCard.agentId);
                    return (
                      <div className="ml-8 space-y-2 rounded-lg border border-primary/25 bg-card p-3 text-xs shadow-2xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5 font-medium">
                            <Layers className="size-3.5 shrink-0 text-primary" />
                            <span className="truncate">{draftCard.title}</span>
                          </div>
                          {draftCard.status !== "pending" ? (
                            <Badge
                              variant={draftCard.status === "applied" ? "secondary" : "outline"}
                              className="shrink-0 text-[10px]"
                            >
                              {draftCard.status === "applied" ? "Applied to draft" : "Dismissed"}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="shrink-0 text-[10px]">
                              {blockCount} {blockCount === 1 ? "block" : "blocks"}
                            </Badge>
                          )}
                        </div>
                        <p className="line-clamp-3 whitespace-pre-wrap text-[11px] text-muted-foreground">
                          {draftCard.markdown}
                        </p>
                        {draftCard.status === "pending" && !isArchived && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {matchesOpenAgent ? (
                              <Button
                                type="button"
                                size="sm"
                                disabled={resolvingDraftId === m._id}
                                onClick={() =>
                                  setPreviewDraft({
                                    messageId: m._id,
                                    title: draftCard.title,
                                    markdown: draftCard.markdown,
                                  })
                                }
                                className="h-7 cursor-pointer gap-1 px-2.5 text-[11px]"
                              >
                                <Check className="size-3" /> Preview &amp; Apply
                              </Button>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">
                                Open this agent&apos;s Instructions tab to apply.
                              </span>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={resolvingDraftId === m._id}
                              onClick={async () => {
                                setResolvingDraftId(m._id);
                                try {
                                  await resolveInstructionDraft({
                                    messageId: m._id,
                                    decision: "dismissed",
                                  });
                                } catch (err) {
                                  toast.error(getErrorMessage(err, "Could not dismiss instruction draft"));
                                } finally {
                                  setResolvingDraftId(null);
                                }
                              }}
                              className="h-7 cursor-pointer gap-1 px-2 text-[11px] text-muted-foreground"
                            >
                              <X className="size-3" /> Dismiss
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  {msgProposals.map((proposal) => (
                    <div
                      key={proposal._id}
                      className="ml-8 space-y-2 rounded-lg border border-primary/25 bg-card p-3 text-xs shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5 font-medium">
                          <FileText className="size-3.5 shrink-0 text-primary" />
                          <span className="truncate">Proposed edit: {proposal.title}</span>
                        </div>
                        {proposal.status !== "pending" && (
                          <Badge
                            variant={proposal.status === "applied" ? "secondary" : "outline"}
                            className="shrink-0 text-[10px]"
                          >
                            {proposal.status === "applied" ? "Applied" : "Dismissed"}
                          </Badge>
                        )}
                      </div>
                      <p className="line-clamp-3 whitespace-pre-wrap text-[11px] text-muted-foreground">
                        {proposal.content}
                      </p>
                      {proposal.status === "pending" && !isArchived && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={resolvingProposalId === proposal._id}
                            onClick={async () => {
                              setResolvingProposalId(proposal._id);
                              try {
                                await resolveCanvasProposal({ proposalId: proposal._id, action: "dismiss" });
                              } catch (err) {
                                toast.error(getErrorMessage(err, "Could not reject proposal"));
                              } finally {
                                setResolvingProposalId(null);
                              }
                            }}
                            className="h-7 cursor-pointer px-2.5 text-[11px]"
                          >
                            Reject
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={resolvingProposalId === proposal._id}
                            onClick={async () => {
                              setResolvingProposalId(proposal._id);
                              try {
                                await resolveCanvasProposal({ proposalId: proposal._id, action: "apply" });
                                toast.success("Accepted edits to document");
                              } catch (err) {
                                toast.error(getErrorMessage(err, "Could not accept edit"));
                              } finally {
                                setResolvingProposalId(null);
                              }
                            }}
                            className="h-7 cursor-pointer gap-1 px-2.5 text-[11px]"
                          >
                            <Check className="size-3" /> Accept
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={resolvingProposalId === proposal._id}
                            onClick={async () => {
                              setResolvingProposalId(proposal._id);
                              try {
                                await resolveCanvasProposal({ proposalId: proposal._id, action: "apply_new" });
                                toast.success("Saved as new document tab");
                              } catch (err) {
                                toast.error(getErrorMessage(err, "Could not save new tab"));
                              } finally {
                                setResolvingProposalId(null);
                              }
                            }}
                            className="h-7 cursor-pointer gap-1 px-2 text-[11px] text-muted-foreground"
                          >
                            <FilePlus2 className="size-3" /> New Tab
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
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
            busy={live.length > 0}
            selectedSnippet={selectedSnippet}
            onClearSnippet={onClearSnippet}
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

      {previewDraft && draftCtx && (
        <InstructionDraftPreviewDialog
          open={true}
          onOpenChange={(open) => {
            if (!open) setPreviewDraft(null);
          }}
          title={previewDraft.title}
          existingMarkdown={draftCtx.draft.instructions}
          draftMarkdown={previewDraft.markdown}
          onConfirm={async (nextMarkdown, mode) => {
            draftCtx.setField("instructions", nextMarkdown);
            await resolveInstructionDraft({
              messageId: previewDraft.messageId,
              decision: "applied",
            });
            toast.success(
              mode === "replace"
                ? "Replaced instruction blocks in your editable draft"
                : "Added draft to instruction blocks",
            );
          }}
        />
      )}
    </div>
  );
}
