import { useState } from "react";
import { Bot, UserPlus, X } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { cn } from "@/lib/utils.ts";

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export type ParticipantHuman = {
  userId: Id<"users">;
  name: string;
  email?: string;
  role: string;
  isOnline: boolean;
};

export type ParticipantAgent = {
  _id: Id<"agents">;
  name: string;
  description?: string;
};

export type PresenterActor =
  | { type: "user"; userId: Id<"users">; name: string }
  | { type: "agent"; agentId: Id<"agents">; name: string }
  | undefined;

export default function ParticipantBadgesBar({
  humans,
  agents,
  invitedUserIds,
  invitedAgentIds,
  currentUserId,
  currentPresenter,
  onToggleFloor,
  onMentionAgent,
  onInviteUser,
  onInviteAgent,
  onDismissUser,
  onDismissAgent,
}: {
  humans: ParticipantHuman[];
  agents: ParticipantAgent[];
  invitedUserIds: Id<"users">[];
  invitedAgentIds: Id<"agents">[];
  currentUserId?: Id<"users">;
  currentPresenter?: PresenterActor;
  onToggleFloor: (takeFloor: boolean) => void;
  onMentionAgent: (name: string) => void;
  onInviteUser: (userId: Id<"users">) => void;
  onInviteAgent: (agentId: Id<"agents">) => void;
  onDismissUser: (userId: Id<"users">) => void;
  onDismissAgent: (agentId: Id<"agents">) => void;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);

  const invitedHumans = humans.filter((h) => invitedUserIds.includes(h.userId));
  const invitedAgents = agents.filter((a) => invitedAgentIds.includes(a._id));

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {invitedHumans.map((h) => {
        const isSelf = currentUserId === h.userId;
        const isOnFloor =
          currentPresenter?.type === "user" && currentPresenter.userId === h.userId;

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
                ? "border-emerald-500/50 bg-secondary/70 text-foreground"
                : "border-border bg-secondary/50 text-secondary-foreground",
            )}
          >
            <button
              type="button"
              disabled={!isSelf}
              onClick={() => isSelf && onToggleFloor(!isOnFloor)}
              className={cn(
                "inline-flex items-center gap-1.5",
                isSelf ? "cursor-pointer" : "cursor-default",
              )}
            >
              <span className="relative flex size-2 items-center justify-center">
                {isOnFloor && (
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={cn(
                    "relative inline-flex size-1.5 rounded-full",
                    isOnFloor || h.isOnline ? "bg-emerald-500" : "bg-muted-foreground/40",
                  )}
                />
              </span>
              <span>{initialsFor(h.name)}</span>
            </button>
            <button
              type="button"
              onClick={() => onDismissUser(h.userId)}
              title={`Dismiss ${h.name}`}
              className="rounded-full p-0.5 text-muted-foreground transition hover:bg-background hover:text-foreground"
            >
              <X className="size-2.5" />
            </button>
          </div>
        );
      })}

      {invitedAgents.map((a) => {
        const isAgentOnFloor =
          currentPresenter?.type === "agent" && currentPresenter.agentId === a._id;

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
              onClick={() => onMentionAgent(a.name)}
              className="cursor-pointer"
            >
              {initialsFor(a.name)}
            </button>
            <button
              type="button"
              onClick={() => onDismissAgent(a._id)}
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
        <PopoverContent
          align="end"
          side="top"
          className="w-72 border-border bg-white p-2 text-neutral-900 shadow-2xl dark:bg-neutral-900 dark:text-neutral-100"
        >
          <div className="space-y-2.5">
            <div>
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Team Online ({humans.filter((h) => h.isOnline).length})
              </p>
              <div className="max-h-36 space-y-0.5 overflow-y-auto">
                {humans.map((h) => {
                  const alreadyIn = invitedUserIds.includes(h.userId);
                  return (
                    <button
                      key={h.userId}
                      type="button"
                      disabled={alreadyIn}
                      onClick={() => onInviteUser(h.userId)}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-55"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            "size-2 shrink-0 rounded-full",
                            h.isOnline ? "bg-emerald-500" : "bg-muted-foreground/40",
                          )}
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
                  const alreadyIn = invitedAgentIds.includes(a._id);
                  return (
                    <button
                      key={a._id}
                      type="button"
                      disabled={alreadyIn}
                      onClick={() => onInviteAgent(a._id)}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-55"
                    >
                      <div className="flex min-w-0 items-center gap-2">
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
  );
}
