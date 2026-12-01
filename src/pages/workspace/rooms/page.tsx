import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { Archive, Brain, Building2, FileText, FolderKanban, Plus, UserCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { ProjectOwnerType } from "@/convex/lib/project_context.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import TopBar from "../_components/top-bar.tsx";
import RoomDialog from "./_components/room-dialog.tsx";

export default function RoomsPage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const rooms = useQuery(api.rooms.list, { workspaceId: wsId });
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<"active" | "archived">("active");
  const [ownerFilter, setOwnerFilter] = useState<"all" | ProjectOwnerType>("all");

  const { activeRooms, archivedRooms } = useMemo(() => {
    const all = rooms ?? [];
    return {
      activeRooms: all.filter((r) => (r.status ?? "active") === "active"),
      archivedRooms: all.filter((r) => r.status === "archived"),
    };
  }, [rooms]);

  const statusFiltered = tab === "active" ? activeRooms : archivedRooms;
  const visible = useMemo(
    () =>
      ownerFilter === "all"
        ? statusFiltered
        : statusFiltered.filter((r) => (r.ownerType ?? "client") === ownerFilter),
    [statusFiltered, ownerFilter],
  );

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Project Suites">
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="size-4" /> New Project Suite
        </Button>
      </TopBar>
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
          <p className="text-xs font-medium tracking-widest text-primary uppercase">Workspace Delivery</p>
          <h1 className="pt-1 font-serif text-3xl font-semibold tracking-tight">Project Suites</h1>
          <p className="pt-1 pb-6 text-sm text-muted-foreground">
            Each project suite has its own AI team, isolated source documents, project memory, and chat history — ready to bring into Chrome.
          </p>

          <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant={tab === "active" ? "secondary" : "ghost"}
                onClick={() => setTab("active")}
              >
                Active ({activeRooms.length})
              </Button>
              <Button
                size="sm"
                variant={tab === "archived" ? "secondary" : "ghost"}
                onClick={() => setTab("archived")}
              >
                <Archive className="size-3.5" />
                Archived ({archivedRooms.length})
              </Button>
            </div>
            <div className="flex items-center gap-1 rounded-md border bg-background p-0.5">
              <Button
                size="sm"
                variant={ownerFilter === "all" ? "secondary" : "ghost"}
                className="h-7 cursor-pointer px-2.5 text-xs"
                onClick={() => setOwnerFilter("all")}
              >
                All ({statusFiltered.length})
              </Button>
              <Button
                size="sm"
                variant={ownerFilter === "client" ? "secondary" : "ghost"}
                className="h-7 cursor-pointer gap-1 px-2.5 text-xs"
                onClick={() => setOwnerFilter("client")}
              >
                <UserCheck className="size-3" /> Clients (
                {statusFiltered.filter((r) => (r.ownerType ?? "client") === "client").length})
              </Button>
              <Button
                size="sm"
                variant={ownerFilter === "internal" ? "secondary" : "ghost"}
                className="h-7 cursor-pointer gap-1 px-2.5 text-xs"
                onClick={() => setOwnerFilter("internal")}
              >
                <Building2 className="size-3" /> Internal / Dept (
                {statusFiltered.filter((r) => r.ownerType === "internal").length})
              </Button>
            </div>
          </div>

          {rooms === undefined ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-18 w-full" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  {tab === "active" ? <FolderKanban /> : <Archive />}
                </EmptyMedia>
                <EmptyTitle>
                  {tab === "active" ? "No active project suites yet" : "No archived project suites"}
                </EmptyTitle>
                <EmptyDescription>
                  {tab === "active"
                    ? "Create a project suite for a client or initiative, assign agents, and add project source docs."
                    : "Project suites you archive stay preserved here read-only and are hidden from Chrome."}
                </EmptyDescription>
              </EmptyHeader>
              {tab === "active" && (
                <EmptyContent>
                  <Button size="sm" onClick={() => setCreating(true)}>
                    <Plus className="size-4" /> Create project suite
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          ) : (
            <ul className="space-y-2">
              {visible.map((room) => (
                <li key={room._id}>
                  <Link
                    to={`/w/${wsId}/rooms/${room._id}`}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <FolderKanban className="mt-0.5 size-5 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-medium">{room.name}</p>
                        <Badge variant="outline" className="shrink-0 text-[10px]">
                          {room.ownerType === "internal"
                            ? `Internal${room.department ? ` · ${room.department}` : ""}`
                            : `Client${room.clientName ? ` · ${room.clientName}` : ""}`}
                        </Badge>
                        {room.status === "archived" && (
                          <Badge variant="secondary" className="text-[11px]">
                            Archived
                          </Badge>
                        )}
                      </div>
                      {room.description && (
                        <p className="line-clamp-1 text-xs text-muted-foreground">{room.description}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          {room.participantAgentIds.length} agent{room.participantAgentIds.length === 1 ? "" : "s"}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <FileText className="size-3" />
                          {room.docCount} {room.docCount === 1 ? "doc" : "docs"}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Brain className="size-3" />
                          {room.memoryCount} {room.memoryCount === 1 ? "memory" : "memories"}
                        </span>
                        <span>
                          active {formatDistanceToNow(new Date(room.lastMessageAt), { addSuffix: true })}
                        </span>
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {creating && (
        <RoomDialog
          workspaceId={wsId}
          open
          onOpenChange={setCreating}
          onSaved={(id) => navigate(`/w/${wsId}/rooms/${id}`)}
        />
      )}
    </div>
  );
}
