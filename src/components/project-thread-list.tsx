import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  Archive,
  ArchiveRestore,
  MessageSquare,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { cn } from "@/lib/utils.ts";
import { ConfirmDeleteDialog } from "@/components/confirm-delete.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

type ProjectThreadListProps = {
  roomId: Id<"rooms">;
  activeThreadId: Id<"projectThreads"> | undefined;
  onSelectThread: (threadId: Id<"projectThreads"> | undefined) => void;
  archivedProject?: boolean;
  compact?: boolean;
};

export default function ProjectThreadList({
  roomId,
  activeThreadId,
  onSelectThread,
  archivedProject = false,
  compact = false,
}: ProjectThreadListProps) {
  const threads = useQuery(api.projects.listThreads, { roomId });
  const createThread = useMutation(api.projects.createThread);
  const renameThread = useMutation(api.projects.renameThread);
  const setThreadPinned = useMutation(api.projects.setThreadPinned);
  const setThreadArchived = useMutation(api.projects.setThreadArchived);
  const deleteThread = useMutation(api.projects.deleteThread);

  const [tab, setTab] = useState<"active" | "archived">("active");
  const [editingId, setEditingId] = useState<Id<"projectThreads"> | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [deletingThread, setDeletingThread] = useState<{ id: Id<"projectThreads">; title: string } | null>(null);

  const { activeThreads, archivedThreads } = useMemo(() => {
    const all = threads ?? [];
    return {
      activeThreads: all.filter((t) => t.status === "active"),
      archivedThreads: all.filter((t) => t.status === "archived"),
    };
  }, [threads]);

  const handleNewChat = async () => {
    if (archivedProject || creating) return;
    setCreating(true);
    try {
      const nextId = await createThread({ roomId });
      setTab("active");
      onSelectThread(nextId);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not create chat"));
    } finally {
      setCreating(false);
    }
  };

  const startRename = (threadId: Id<"projectThreads">, currentTitle: string) => {
    setEditingId(threadId);
    setDraftTitle(currentTitle);
  };

  const commitRename = async () => {
    if (!editingId) return;
    const id = editingId;
    const trimmed = draftTitle.trim();
    setEditingId(null);
    if (!trimmed) return;
    try {
      await renameThread({ threadId: id, title: trimmed });
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not rename chat"));
    }
  };

  const handleTogglePin = async (threadId: Id<"projectThreads">, nextPinned: boolean) => {
    try {
      await setThreadPinned({ threadId, pinned: nextPinned });
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not update pin"));
    }
  };

  const handleToggleArchive = async (threadId: Id<"projectThreads">, nextArchived: boolean) => {
    try {
      await setThreadArchived({ threadId, archived: nextArchived });
      if (nextArchived && activeThreadId === threadId) {
        onSelectThread(undefined);
      }
      toast.success(nextArchived ? "Chat archived" : "Chat restored");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not update chat"));
    }
  };

  const handleDelete = async (threadId: Id<"projectThreads">) => {
    try {
      await deleteThread({ threadId });
      if (activeThreadId === threadId) {
        onSelectThread(undefined);
      }
      toast.success("Chat deleted");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not delete chat"));
    }
  };

  const visibleThreads = tab === "active" ? activeThreads : archivedThreads;
  const pinnedThreads = visibleThreads.filter((t) => Boolean(t.pinned));
  const regularThreads = visibleThreads.filter((t) => !t.pinned);

  const renderThreadRow = (t: (typeof visibleThreads)[number]) => {
    const isSelected = t._id === activeThreadId;
    const isPinned = Boolean(t.pinned);
    const isArchived = t.status === "archived";

    if (editingId === t._id) {
      return (
        <div key={t._id} className="px-1 py-0.5">
          <input
            autoFocus
            value={draftTitle}
            maxLength={80}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={() => void commitRename()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void commitRename();
              } else if (e.key === "Escape") {
                setEditingId(null);
              }
            }}
            className="h-7 w-full rounded-md border border-blue-500 bg-background px-2 text-xs text-foreground outline-none"
          />
        </div>
      );
    }

    return (
      <div
        key={t._id}
        className={cn(
          "group flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition",
          isSelected
            ? "bg-primary/15 font-medium text-foreground ring-1 ring-primary/30"
            : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
        )}
      >
        <button
          type="button"
          onClick={() => onSelectThread(t._id)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {isPinned ? (
            <Pin className="size-3 shrink-0 text-blue-500" />
          ) : (
            <MessageSquare className="size-3.5 shrink-0 opacity-60" />
          )}
          <span className="truncate">{t.title}</span>
        </button>

        <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition group-hover:opacity-100">
          <button
            type="button"
            title={isPinned ? "Unpin chat" : "Pin chat"}
            aria-label={isPinned ? `Unpin ${t.title}` : `Pin ${t.title}`}
            onClick={() => void handleTogglePin(t._id, !isPinned)}
            className={cn(
              "hidden rounded p-1 transition group-hover:inline-flex hover:bg-background/80",
              isPinned && "inline-flex text-blue-500",
            )}
          >
            {isPinned ? <PinOff className="size-3" /> : <Pin className="size-3" />}
          </button>
          <button
            type="button"
            title={isArchived ? "Restore chat" : "Archive chat"}
            aria-label={isArchived ? `Restore ${t.title}` : `Archive ${t.title}`}
            onClick={() => void handleToggleArchive(t._id, !isArchived)}
            className="hidden rounded p-1 transition group-hover:inline-flex hover:bg-background/80"
          >
            {isArchived ? <ArchiveRestore className="size-3" /> : <Archive className="size-3" />}
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title="Chat options"
                aria-label={`Options for ${t.title}`}
                className="inline-flex rounded p-1 transition hover:bg-background/80"
              >
                <MoreVertical className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40 text-xs">
              <DropdownMenuItem onClick={() => startRename(t._id, t.title)}>
                <Pencil className="size-3.5" /> Rename
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void handleTogglePin(t._id, !isPinned)}>
                {isPinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                {isPinned ? "Unpin" : "Pin"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void handleToggleArchive(t._id, !isArchived)}>
                {isArchived ? (
                  <ArchiveRestore className="size-3.5" />
                ) : (
                  <Archive className="size-3.5" />
                )}
                {isArchived ? "Restore" : "Archive"}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setDeletingThread({ id: t._id, title: t.title })}
              >
                <Trash2 className="size-3.5" /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col text-xs">
      {/* Header: Active / Archived filter + New Chat */}
      <div className={cn("flex items-center justify-between gap-2 border-b", compact ? "px-2 py-1.5" : "p-3")}>
        <div className="flex items-center gap-1 rounded-md bg-muted/60 p-0.5">
          <button
            type="button"
            onClick={() => setTab("active")}
            className={cn(
              "rounded px-2 py-0.5 text-[11px] font-medium transition",
              tab === "active"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Active ({activeThreads.length + 1})
          </button>
          <button
            type="button"
            onClick={() => setTab("archived")}
            className={cn(
              "rounded px-2 py-0.5 text-[11px] font-medium transition",
              tab === "archived"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Archived ({archivedThreads.length})
          </button>
        </div>

        {!archivedProject && (
          <button
            type="button"
            disabled={creating}
            onClick={() => void handleNewChat()}
            className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-1 text-[11px] font-medium text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            <Plus className="size-3" />
            New chat
          </button>
        )}
      </div>

      {/* Pinned chats first, then regular chats newest first, with Main project chat */}
      <div className={cn("space-y-0.5 overflow-y-auto", compact ? "p-1.5" : "p-2")}>
        {pinnedThreads.map(renderThreadRow)}

        {regularThreads.map(renderThreadRow)}

        {tab === "active" && (
          <button
            type="button"
            onClick={() => onSelectThread(undefined)}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition",
              activeThreadId === undefined
                ? "bg-primary/15 font-medium text-foreground ring-1 ring-primary/30"
                : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
            )}
          >
            <MessageSquare className="size-3.5 shrink-0 opacity-70" />
            <span className="truncate">Main project chat</span>
          </button>
        )}

        {tab === "archived" && archivedThreads.length === 0 && (
          <p className="px-2 py-4 text-center text-[11px] text-muted-foreground">
            No archived chats yet.
          </p>
        )}
      </div>

      <ConfirmDeleteDialog
        open={deletingThread !== null}
        onOpenChange={(open) => !open && setDeletingThread(null)}
        title="Delete chat thread?"
        description={
          deletingThread
            ? `Are you sure you want to delete "${deletingThread.title}" and its messages? This cannot be undone.`
            : undefined
        }
        onConfirm={() =>
          deletingThread ? handleDelete(deletingThread.id) : Promise.resolve()
        }
      />
    </div>
  );
}
