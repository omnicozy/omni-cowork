import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, Home } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";

export default function WorkspaceSwitcher({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const workspaces = useQuery(api.workspaces.listMine, {});

  if (workspaces === undefined) return <Skeleton className="h-9 w-full" />;
  const current = workspaces.find((w) => w._id === workspaceId);
  const label = current?.name ?? "Company";

  return (
    <div className="flex w-full items-center gap-1.5">
      <Link
        to={`/w/${workspaceId}`}
        title={`Go to ${label} home`}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md border bg-background px-2.5 py-1.5 text-left text-sm transition hover:bg-sidebar-accent hover:text-foreground"
      >
        <span className="flex size-5 shrink-0 items-center justify-center rounded bg-foreground text-background">
          <Home className="size-3.5" />
        </span>
        <span className="flex-1 truncate font-medium">{label}</span>
      </Link>
      {workspaces.length > 1 && (
        <Link
          to="/"
          title="All companies"
          aria-label="All companies"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground transition hover:bg-sidebar-accent hover:text-foreground"
        >
          <ArrowLeftRight className="size-3.5" />
        </Link>
      )}
    </div>
  );
}
