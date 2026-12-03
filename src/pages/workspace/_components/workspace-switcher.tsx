import { useQuery } from "convex/react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronDown, Home } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
    </div>
  );
}
