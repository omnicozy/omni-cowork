import { useState } from "react";
import { useQuery } from "convex/react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, Home, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import CreateWorkspaceForm from "@/components/create-workspace-form.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";

export default function WorkspaceSwitcher({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const workspaces = useQuery(api.workspaces.listMine, {});
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);

  if (workspaces === undefined) return <Skeleton className="h-9 w-full" />;
  const current = workspaces.find((w) => w._id === workspaceId);
  const label = current?.name ?? "Company";

  return (
    <div className="flex w-full items-center gap-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Switch company (${label})`}
          className="flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-md border bg-background px-2.5 text-left text-sm text-blue-600 transition hover:bg-sidebar-accent dark:text-[#4d94ff]"
        >
          <span className="truncate font-semibold">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-75" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          {workspaces.map((w) => {
            const isCurrent = w._id === workspaceId;
            return (
              <DropdownMenuItem
                key={w._id}
                onSelect={() => {
                  if (!isCurrent) navigate(`/w/${w._id}`);
                }}
                className={`cursor-pointer text-blue-600 focus:text-blue-600 dark:text-[#4d94ff] dark:focus:text-[#4d94ff] ${
                  isCurrent ? "bg-accent/60 font-semibold" : "font-medium"
                }`}
              >
                <span className="truncate">{w.name}</span>
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => setCreateOpen(true)}
            className="cursor-pointer gap-1.5 font-medium"
          >
            <Plus className="size-3.5" />
            <span>Create new workspace</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Link
        to={`/w/${workspaceId}`}
        title={`Go to ${label} home`}
        aria-label={`Go to ${label} home`}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border bg-background text-blue-600 transition hover:bg-sidebar-accent dark:text-[#4d94ff]"
      >
        <Home className="size-4" />
      </Link>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Create New Workspace</DialogTitle>
            <DialogDescription>
              Set up a separate company, brand, or client workspace with its own CRM, Inbox, and AI team.
            </DialogDescription>
          </DialogHeader>
          <CreateWorkspaceForm onCreated={() => setCreateOpen(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
