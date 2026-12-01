import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { Coffee, RotateCcw, Square } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import AgentAvatar from "@/components/agent-avatar.tsx";
import HumanAvatar from "@/components/human-avatar.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";
import ParticipantBadgesBar, { type PresenterActor } from "@/components/participant-badges-bar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import { cn } from "@/lib/utils.ts";
import RoomComposer, { type RoomComposerPayload } from "@/pages/workspace/rooms/_components/room-composer.tsx";

const SENDER_NAME_COLORS = [
  "text-violet-400",
  "text-rose-400",
  "text-amber-400",
  "text-sky-400",
  "text-emerald-400",
  "text-pink-400",
  "text-cyan-400",
  "text-orange-400",
];

function nameColorClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return SENDER_NAME_COLORS[hash % SENDER_NAME_COLORS.length]!;
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

type Participant = {
  _id: Id<"agents">;
  name: string;
  color: string;
  systemRole?: string | null;
};

type LoungeMessageItem = {
  _id: Id<"roomMessages">;
  _creationTime: number;
  senderType: "user" | "agent" | "system";
  senderUserId?: Id<"users">;
  senderName: string;
  senderColor: string;
  content: string;
  status: Doc<"roomMessages">["status"];
  error?: string;
};

export default function LoungeChatPanel({
  workspaceId,
  roomId,
  participants,
  participantUserIds = [],
  currentPresenter,
  messages,
  sending,
  resetting,
  onSend,
  onReset,
}: {
  workspaceId: Id<"workspaces">;
  roomId: Id<"rooms">;
  participants: Participant[];
  participantUserIds?: Id<"users">[];
  currentPresenter?: PresenterActor;
  messages: LoungeMessageItem[] | undefined;
  sending: boolean;
  resetting: boolean;
  onSend: (payload: RoomComposerPayload) => Promise<boolean>;
  onReset: () => void;
}) {
  const { user } = useAuth();
  const directory = useQuery(api.meeting.getWorkspaceDirectory, { workspaceId });
  const stop = useMutation(api.rooms.stop);
  const inviteParticipant = useMutation(api.rooms.inviteParticipant);
  const dismissParticipant = useMutation(api.rooms.dismissParticipant);
  const setCurrentPresenter = useMutation(api.rooms.setCurrentPresenter);
  const endRef = useRef<HTMLDivElement>(null);

  const live = messages?.filter((m) => m.status === "pending" || m.status === "streaming") ?? [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages?.length, messages?.at(-1)?.content]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0b141a] text-zinc-100">
      {/* WhatsApp-style Group Chat Header */}
      <header className="flex h-12 shrink-0 items-center gap-2.5 border-b border-white/10 bg-[#202c33] px-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-400">
          <Coffee className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xs font-semibold text-zinc-100">The Lounge</h2>
          <p className="truncate text-[10px] text-zinc-400">
            {participants.map((p) => p.name).join(", ") || "Coffee Corner"}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={resetting}
          onClick={onReset}
          title="Fresh Break (clear chat)"
          className="h-7 cursor-pointer gap-1 px-2 text-[11px] text-zinc-300 hover:bg-white/10 hover:text-white"
        >
          <RotateCcw className="size-3" /> Fresh Break
        </Button>
      </header>

      {/* Subtle Wallpaper & Message Bubbles */}
      <div
        className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
        style={{
          backgroundImage:
            "radial-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), radial-gradient(rgba(16,185,129,0.04) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
          backgroundPosition: "0 0, 12px 12px",
        }}
      >
        <div className="space-y-2.5">
          {messages === undefined ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-3/4 bg-white/10" />
              <Skeleton className="h-14 w-2/3 bg-white/10" />
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto my-8 max-w-xs rounded-xl bg-[#202c33]/90 p-4 text-center shadow-sm">
              <p className="text-xs font-medium text-amber-300">☕ Coffee Corner is open</p>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-300">
                Order a drink from the bar, roll an Icebreaker, or say hi below!
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isSelf =
                m.senderType === "user" && (!user?.id || m.senderUserId === user.id);
              const isPending = m.status === "pending" || m.status === "streaming";
              const nameColor = nameColorClass(m.senderName);

              if (m.senderType === "system") {
                return (
                  <div key={m._id} className="flex justify-center py-1">
                    <span className="rounded-lg bg-[#182229] px-2.5 py-1 text-[11px] text-zinc-400">
                      {m.content}
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={m._id}
                  className={cn("flex items-end gap-2", isSelf ? "justify-end" : "justify-start")}
                >
                  {!isSelf && (
                    <div className="mb-0.5 shrink-0">
                      {m.senderType === "agent" ? (
                        <AgentAvatar
                          name={m.senderName}
                          color={m.senderColor}
                          isChiefOfStaff={m.senderName === "Chief of Staff"}
                          size="md"
                        />
                      ) : (
                        <HumanAvatar name={m.senderName} seed={m.senderName} size="md" />
                      )}
                    </div>
                  )}

                  <div
                    className={cn(
                      "relative max-w-[85%] rounded-2xl px-3 py-2 shadow-sm",
                      isSelf
                        ? "rounded-br-sm bg-[#005c4b] text-zinc-50"
                        : "rounded-bl-sm bg-[#202c33] text-zinc-100",
                    )}
                  >
                    {!isSelf && (
                      <p className={cn("mb-0.5 text-[11px] font-semibold leading-tight", nameColor)}>
                        {m.senderName}
                      </p>
                    )}

                    {m.status === "error" ? (
                      <p className="text-xs text-rose-300">{m.error || "Could not reply."}</p>
                    ) : isPending && !m.content ? (
                      <div className="flex items-center gap-2 py-0.5 text-xs text-zinc-300">
                        <span className="inline-flex gap-1">
                          <span className="size-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:0ms]" />
                          <span className="size-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:150ms]" />
                          <span className="size-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:300ms]" />
                        </span>
                        <button
                          type="button"
                          onClick={() => void stop({ messageId: m._id })}
                          className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[10px] text-zinc-400 hover:bg-white/10 hover:text-white"
                        >
                          <Square className="size-2.5" /> Stop
                        </button>
                      </div>
                    ) : (
                      <div className="text-[13px] leading-snug">
                        <MarkdownContent
                          text={m.content}
                          compact
                          highlightNames={participants.map((p) => p.name)}
                        />
                      </div>
                    )}

                    <div className="mt-1 flex items-center justify-end gap-1.5">
                      {isPending && m.content && (
                        <button
                          type="button"
                          onClick={() => void stop({ messageId: m._id })}
                          className="cursor-pointer text-[10px] text-zinc-300 hover:text-white"
                        >
                          Stop
                        </button>
                      )}
                      <span className="text-[10px] text-zinc-400/90">
                        {formatTime(m._creationTime)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Bottom Composer */}
      <div className="shrink-0 border-t border-white/10 bg-[#111b21] p-2.5">
        <RoomComposer
          participants={participants}
          busy={live.length > 0 || sending}
          onSend={onSend}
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
                onToggleFloor={(takeFloor) =>
                  void setCurrentPresenter({ roomId, takeFloor })
                }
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
      </div>
    </div>
  );
}
