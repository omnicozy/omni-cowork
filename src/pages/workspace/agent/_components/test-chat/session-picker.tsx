import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { History, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteDialog } from "@/components/confirm-delete.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";

type SessionPickerProps = {
  agentId: Id<"agents">;
  activeId: Id<"testSessions"> | null;
  onSelect: (id: Id<"testSessions"> | null) => void;
};

export default function SessionPicker({ agentId, activeId, onSelect }: SessionPickerProps) {
  const sessions = useQuery(api.test_chat.listSessions, { agentId });
  const remove = useMutation(api.test_chat.deleteSession);
  const [confirmTarget, setConfirmTarget] = useState<{ id: Id<"testSessions">; title: string } | null>(null);

  const handleDelete = async (id: Id<"testSessions">) => {
    try {
      await remove({ sessionId: id });
      if (id === activeId) onSelect(null);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not delete that session"));
    }
  };

  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon" variant="ghost" className="size-8" aria-label="Past test sessions">
          <History className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Your test sessions</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {sessions === undefined ? (
          <div className="flex justify-center p-3">
            <Spinner />
          </div>
        ) : sessions.length === 0 ? (
          <p className="px-2 py-3 text-center text-xs text-muted-foreground">No sessions yet.</p>
        ) : (
          sessions.map((s) => (
            <DropdownMenuItem
              key={s._id}
              onSelect={() => onSelect(s._id)}
              className={cn("group cursor-pointer gap-2", s._id === activeId && "bg-accent")}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{s.title}</p>
                <p className="text-[11px] text-muted-foreground">
                  {formatDistanceToNow(new Date(s.lastMessageAt), { addSuffix: true })} · {s.messageCount} msgs
                </p>
              </div>
              <button
                type="button"
                aria-label={`Delete session ${s.title}`}
                className="cursor-pointer rounded p-1 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus:opacity-100 hover:text-destructive focus-visible:opacity-100"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmTarget({ id: s._id, title: s.title });
                }}
              >
                <Trash2 className="size-3.5" />
              </button>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    <ConfirmDeleteDialog
      open={confirmTarget !== null}
      onOpenChange={(open) => {
        if (!open) setConfirmTarget(null);
      }}
      title="Delete test session?"
      description={
        confirmTarget
          ? `Are you sure you want to delete "${confirmTarget.title}"? This cannot be undone.`
          : "Are you sure you want to delete this test session? This cannot be undone."
      }
      onConfirm={() => {
        if (confirmTarget) return handleDelete(confirmTarget.id);
      }}
    />
    </>
  );
}
