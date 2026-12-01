import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { Bot, ExternalLink, History, Navigation, Square, SquarePen, UserPlus, Users, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import ChatComposer, { type ChatComposerSubmitPayload } from "@/components/chat-composer.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";
import { cn } from "@/lib/utils.ts";
import { captureBoardSnapshot } from "../_lib/capture-board.ts";

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export type DirectoryHuman = {
  userId: Id<"users">;
  name: string;
  email?: string;
  role: string;
  isOnline: boolean;
};

export type DirectoryAgent = {
  _id: Id<"agents">;
  name: string;
  description: string;
  model: string;
};

export default function MeetingChatPanel({
  meeting,
  messages,
  threads,
  activeThreadId,
  onSelectThread,
  humans,
  agents,
  currentUserId,
  onJumpToBlock,
}: {
  meeting: Doc<"meetings">;
  messages: Doc<"meetingMessages">[];
  threads: Doc<"meetingThreads">[];
  activeThreadId: Id<"meetingThreads"> | undefined;
  onSelectThread: (threadId: Id<"meetingThreads"> | undefined) => void;
  humans: DirectoryHuman[];
  agents: DirectoryAgent[];
  currentUserId?: Id<"users">;
  onJumpToBlock: (blockId: Id<"meetingBlocks">) => void;
}) {
  const inviteParticipant = useMutation(api.meeting.inviteParticipant);
  const dismissParticipant = useMutation(api.meeting.dismissParticipant);
  const setCurrentPresenter = useMutation(api.meeting.setCurrentPresenter);
  const createThread = useMutation(api.meeting.createThread);
  const sendMessage = useMutation(api.meeting.sendMessage);
  const stopMessage = useMutation(api.meeting.stopMessage);

  const [draft, setDraft] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [showThreads, setShowThreads] = useState(false);
  const [creatingThread, setCreatingThread] = useState(false);
  const [sending, setSending] = useState(false);
  const [canAct, setCanAct] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const visibleMessages = messages.filter((m) =>
    activeThreadId ? m.threadId === activeThreadId : !m.threadId,
  );
  const activeThread = threads.find((t) => t._id === activeThreadId) ?? null;
  const activeThreadCount = threads.length + 1;

  const invitedHumans = humans.filter((h) => meeting.participantUserIds.includes(h.userId));
  const invitedAgents = agents.filter((a) => meeting.participantAgentIds.includes(a._id));

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  const handleSend = async (payload: ChatComposerSubmitPayload) => {
    const parts = [payload.text.trim()];
    if (payload.referenceFile) {
      parts.push(`Attached (${payload.referenceFile.name}):\n\`\`\`\n${payload.referenceFile.content.slice(0, 4000)}\n\`\`\``);
    }
    const content = parts.filter(Boolean).join("\n\n");
    if (!content || sending) return false;
    setSending(true);
    setDraft("");
    try {
      const boardImageDataUrl =
        payload.imageDataUrl || (await captureBoardSnapshot().catch(() => undefined));
      await sendMessage({
        meetingId: meeting._id,
        threadId: activeThreadId,
        content,
        canAct,
        ...(boardImageDataUrl ? { boardImageDataUrl } : {}),
      });
      return true;
    } finally {
      setSending(false);
    }
  };

  const insertMention = (name: string) => {
    const token = `@${name} `;
    setDraft((prev) => (prev.endsWith(" ") || prev === "" ? `${prev}${token}` : `${prev} ${token}`));
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Header with Act, Chats (n), and New Chat */}
      <div className="flex items-center justify-between gap-1.5 border-b border-border px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-semibold text-foreground">
          <Users className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{activeThread?.title ?? "Team Chat"}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant={canAct ? "secondary" : "ghost"}
            onClick={() => setCanAct((v) => !v)}
            title={canAct ? "Act ON — AI can present & annotate on the board" : "Act OFF (read-only)"}
            className={cn(
              "h-7 gap-1 px-2 text-[11px]",
              canAct && "border border-primary/40 text-primary",
            )}
          >
            <Navigation className="size-3" />
            <span>{canAct ? "Act ON" : "Act"}</span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant={showThreads ? "secondary" : "ghost"}
            onClick={() => setShowThreads((v) => !v)}
            className="h-7 gap-1 px-2 text-[11px]"
            title="Toggle chat history"
          >
            {showThreads ? <X className="size-3" /> : <History className="size-3" />}
            <span>Chats ({activeThreadCount})</span>
          </Button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            disabled={creatingThread}
            onClick={() => {
              setCreatingThread(true);
              void createThread({ meetingId: meeting._id })
                .then((nextId) => {
                  onSelectThread(nextId);
                  setShowThreads(false);
                })
                .finally(() => setCreatingThread(false));
            }}
            title="New chat"
            className="size-7 text-muted-foreground hover:text-foreground"
          >
            <SquarePen className="size-3.5" />
          </Button>
        </div>
      </div>

      {showThreads && (
        <div className="max-h-56 shrink-0 space-y-0.5 overflow-y-auto border-b border-border bg-muted/20 p-2">
          <button
            type="button"
            onClick={() => {
              onSelectThread(undefined);
              setShowThreads(false);
            }}
            className={cn(
              "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-muted",
              !activeThreadId && "bg-muted font-semibold",
            )}
          >
            <span className="truncate">Main meeting chat</span>
          </button>
          {threads.map((t) => (
            <button
              key={t._id}
              type="button"
              onClick={() => {
                onSelectThread(t._id);
                setShowThreads(false);
              }}
              className={cn(
                "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-muted",
                activeThreadId === t._id && "bg-muted font-semibold",
              )}
            >
              <span className="truncate">{t.title}</span>
              <span className="text-[10px] text-muted-foreground">
                {new Date(t.lastMessageAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Chat Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {visibleMessages.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 p-4 text-center text-xs text-muted-foreground">
            Temporary meeting chat. Click an agent badge below to <span className="font-semibold">@mention</span> them, or click your own badge to take the floor.
          </div>
        ) : (
          visibleMessages.map((msg) => {
            if (msg.sender.type === "system") {
              return (
                <div key={msg._id} className="text-center text-[11px] text-muted-foreground">
                  {msg.content}
                </div>
              );
            }

            const isAgent = msg.sender.type === "agent";
            const senderName = msg.sender.name;
            const isActive = msg.status === "pending" || msg.status === "streaming";

            return (
              <div key={msg._id} className="flex items-start gap-2.5">
                <div
                  className={cn(
                    "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                    isAgent
                      ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                      : "bg-secondary text-secondary-foreground",
                  )}
                  title={senderName}
                >
                  {initialsFor(senderName)}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">{senderName}</span>
                    {isActive && (
                      <button
                        type="button"
                        onClick={() => void stopMessage({ messageId: msg._id })}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Square className="size-2.5 fill-current" />
                        Stop
                      </button>
                    )}
                  </div>

                  {msg.status === "error" ? (
                    <p className="text-xs text-destructive">{msg.error || "Something went wrong."}</p>
                  ) : (
                    <MarkdownContent
                      text={msg.content || (isActive ? "Thinking..." : "")}
                      compact
                      streaming={isActive}
                    />
                  )}

                  {msg.linkedBlockId && (
                    <button
                      type="button"
                      onClick={() => onJumpToBlock(msg.linkedBlockId!)}
                      className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/15"
                    >
                      <ExternalLink className="size-3" />
                      View on Board
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Bottom Participant Badges (replacing the Gaia pill) + Composer */}
      <div className="border-t border-border p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {invitedHumans.map((h) => {
            const isSelf = currentUserId === h.userId;
            const isOnFloor =
              meeting.currentPresenter?.type === "user" && meeting.currentPresenter.userId === h.userId;

            return (
              <div
                key={h.userId}
                title={
                  isSelf
                    ? `${h.name} · Click to ${isOnFloor ? "release" : "take"} the floor`
                    : `${h.name} · ${h.isOnline ? "Online" : "Offline"}`
                }
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border py-0.5 pl-2 pr-1 text-[11px] font-semibold transition",
                  isOnFloor
                    ? "border-foreground bg-foreground text-background shadow-sm"
                    : "border-border bg-secondary/50 text-secondary-foreground",
                )}
              >
                <button
                  type="button"
                  disabled={!isSelf}
                  onClick={() => {
                    if (!isSelf) return;
                    void setCurrentPresenter({ meetingId: meeting._id, takeFloor: !isOnFloor });
                  }}
                  className={cn(
                    "inline-flex items-center gap-1",
                    isSelf ? "cursor-pointer" : "cursor-default",
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      isOnFloor
                        ? "bg-emerald-400"
                        : h.isOnline
                          ? "bg-emerald-500"
                          : "bg-muted-foreground/40",
                    )}
                  />
                  <span>{initialsFor(h.name)}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void dismissParticipant({
                      meetingId: meeting._id,
                      participantType: "user",
                      userId: h.userId,
                    })
                  }
                  title={`Dismiss ${h.name}`}
                  className={cn(
                    "rounded-full p-0.5 transition",
                    isOnFloor
                      ? "text-background/75 hover:bg-background/20 hover:text-background"
                      : "text-muted-foreground hover:bg-background hover:text-foreground",
                  )}
                >
                  <X className="size-2.5" />
                </button>
              </div>
            );
          })}

          {invitedAgents.map((a) => {
            const isAgentOnFloor =
              meeting.currentPresenter?.type === "agent" && meeting.currentPresenter.agentId === a._id;

            return (
              <div
                key={a._id}
                title={`${a.name} (AI Agent) — Click to @mention`}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border py-0.5 pl-2 pr-1 text-[11px] font-semibold transition",
                  isAgentOnFloor
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15",
                )}
              >
                <button
                  type="button"
                  onClick={() => insertMention(a.name)}
                  className="cursor-pointer"
                >
                  {initialsFor(a.name)}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void dismissParticipant({
                      meetingId: meeting._id,
                      participantType: "agent",
                      agentId: a._id,
                    })
                  }
                  title={`Dismiss ${a.name}`}
                  className={cn(
                    "rounded-full p-0.5 transition",
                    isAgentOnFloor
                      ? "text-primary-foreground/80 hover:bg-primary-foreground/20 hover:text-primary-foreground"
                      : "text-primary/70 hover:bg-primary/20 hover:text-primary",
                  )}
                >
                  <X className="size-2.5" />
                </button>
              </div>
            );
          })}

          {invitedHumans.length === 0 && invitedAgents.length === 0 && (
            <span className="text-[11px] text-muted-foreground">No participants —</span>
          )}

          <Popover open={inviteOpen} onOpenChange={setInviteOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                title="Invite online teammates or AI agents"
                className="h-6 gap-1 rounded-full px-2 text-[11px]"
              >
                <UserPlus className="size-3" />
                Invite
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" side="top" className="w-72 border-border bg-white p-2 text-neutral-900 shadow-2xl dark:bg-neutral-900 dark:text-neutral-100">
              <div className="space-y-2.5">
                <div>
                  <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Team Online ({humans.filter((h) => h.isOnline).length})
                  </p>
                  <div className="max-h-36 space-y-0.5 overflow-y-auto">
                    {humans.map((h) => {
                      const alreadyIn = meeting.participantUserIds.includes(h.userId);
                      return (
                        <button
                          key={h.userId}
                          type="button"
                          disabled={alreadyIn}
                          onClick={() =>
                            void inviteParticipant({
                              meetingId: meeting._id,
                              participantType: "user",
                              userId: h.userId,
                            })
                          }
                          className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-55"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={cn(
                                "size-2 shrink-0 rounded-full",
                                h.isOnline ? "bg-emerald-500" : "bg-muted-foreground/40",
                              )}
                              title={h.isOnline ? "Online now" : "Offline"}
                            />
                            <span className="truncate font-medium">{h.name}</span>
                          </div>
                          <span className="text-[10px] text-muted-foreground">
                            {alreadyIn ? "In room" : h.isOnline ? "Online" : "Offline"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="border-t border-border pt-2">
                  <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    AI Agents
                  </p>
                  <div className="max-h-40 space-y-0.5 overflow-y-auto">
                    {agents.map((a) => {
                      const alreadyIn = meeting.participantAgentIds.includes(a._id);
                      return (
                        <button
                          key={a._id}
                          type="button"
                          disabled={alreadyIn}
                          onClick={() =>
                            void inviteParticipant({
                              meetingId: meeting._id,
                              participantType: "agent",
                              agentId: a._id,
                            })
                          }
                          className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-55"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Bot className="size-3.5 shrink-0 text-primary" />
                            <span className="truncate font-medium">{a.name}</span>
                          </div>
                          <span className="text-[10px] text-muted-foreground">
                            {alreadyIn ? "In room" : "Invite"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        <ChatComposer
          value={draft}
          onValueChange={setDraft}
          onSend={handleSend}
          busy={sending}
          placeholder="Message, paste a screenshot, or dictate..."
        />
      </div>
    </div>
  );
}
