import { useQuery } from "convex/react";
import { useNavigate, useParams } from "react-router-dom";
import { Check, ChevronsUpDown, LayoutGrid } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import AgentAvatar from "@/components/agent-avatar.tsx";
import { DEFAULT_SECTION } from "@/lib/agent-nav.ts";

export default function AgentSwitcher({
  workspaceId,
  agentId,
  roomId,
}: {
  workspaceId: Id<"workspaces">;
  agentId: Id<"agents">;
  roomId?: Id<"rooms">;
}) {
  const workspaceAgents = useQuery(api.agents.list, roomId ? "skip" : { workspaceId });
  const projectAgents = useQuery(api.agents.listByProjectRoom, roomId ? { roomId } : "skip");
  const agents = roomId ? projectAgents : workspaceAgents;
  const navigate = useNavigate();
  const { section } = useParams();

  if (agents === undefined) return <Skeleton className="h-10 w-full" />;
  const current = agents.find((a) => a._id === agentId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-sm hover:bg-sidebar-accent">
        {current && (
          <AgentAvatar name={current.name} color={current.color} size="sm" />
        )}
        <span className="flex-1 truncate font-medium">
          {current?.name ?? "Select agent"}
        </span>
        <ChevronsUpDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        {agents.map((a) => (
          <DropdownMenuItem
            key={a._id}
            className="cursor-pointer"
            onSelect={() =>
              navigate(
                roomId
                  ? `/w/${workspaceId}/rooms/${roomId}/agents/${a._id}/${section ?? DEFAULT_SECTION}`
                  : `/w/${workspaceId}/agents/${a._id}/${section ?? DEFAULT_SECTION}`,
              )
            }
          >
            <AgentAvatar name={a.name} color={a.color} size="sm" />
            <span className="flex-1 truncate">{a.name}</span>
            {a._id === agentId && <Check className="size-4" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="cursor-pointer"
          onSelect={() =>
            navigate(roomId ? `/w/${workspaceId}/rooms/${roomId}?view=factory` : `/w/${workspaceId}`)
          }
        >
          <LayoutGrid className="size-4" /> {roomId ? "All project agents" : "Agents Roster"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
