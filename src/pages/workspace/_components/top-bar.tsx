import { useLocation, useParams } from "react-router-dom";
import { useQuery } from "convex/react";
import { Crown } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { SidebarTrigger } from "@/components/ui/sidebar.tsx";
import { Separator } from "@/components/ui/separator.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useRightPane } from "../_lib/use-right-pane.ts";

export default function TopBar({
  title,
  children,
  hideGlobalToggle = false,
}: {
  title: React.ReactNode;
  children?: React.ReactNode;
  hideGlobalToggle?: boolean;
}) {
  const { workspaceId } = useParams();
  const location = useLocation();
  const rightPane = useRightPane();
  const isLounge = location.pathname.endsWith("/lounge");
  const showReopenToggle = !hideGlobalToggle && !isLounge && Boolean(rightPane && !rightPane.open);
  const agents = useQuery(
    api.agents.list,
    showReopenToggle && workspaceId ? { workspaceId: workspaceId as Id<"workspaces"> } : "skip",
  );
  const cos = agents?.find((a) => a.systemRole === "chief_of_staff");
  const cosName = cos?.name ?? "Chief of Staff";

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
      <SidebarTrigger className="cursor-pointer" />
      <Separator orientation="vertical" className="h-4!" />
      <div className="min-w-0 flex-1 truncate text-sm font-medium">{title}</div>
      {children}
      {showReopenToggle && rightPane && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => rightPane.setOpen(true)}
          aria-pressed={rightPane.open}
          aria-label={`Open ${cosName}`}
          className="cursor-pointer gap-1.5"
        >
          <span className="relative flex items-center justify-center">
            <Crown className="size-3.5 text-primary" />
            <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-emerald-500" />
          </span>
          <span className="hidden max-w-[140px] truncate sm:inline">{cosName}</span>
        </Button>
      )}
    </header>
  );
}
