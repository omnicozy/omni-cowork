import { useCallback, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Bot, Folder, MessageSquare, Settings } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet.tsx";
import { useMediaQuery } from "@/hooks/use-mobile.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "../../_components/top-bar.tsx";
import ResizableRightPane from "../../_components/resizable-right-pane.tsx";
import RoomViewSwitcher from "@/components/room-view-switcher.tsx";
import ProjectCanvas from "../_components/project-canvas.tsx";
import ProjectAgentFactory from "../_components/project-agent-factory.tsx";
import ProjectChatPanel from "../_components/project-chat-panel.tsx";
import ProjectSettingsView from "../_components/project-settings-view.tsx";

export default function RoomPage() {
  const { workspaceId, roomId } = useParams();
  const [searchParams] = useSearchParams();
  const wsId = workspaceId as Id<"workspaces">;
  const id = roomId as Id<"rooms">;
  const navigate = useNavigate();
  const isMobileOrTablet = useMediaQuery("(max-width: 1023px)");
  const room = useQuery(api.rooms.get, { roomId: id });
  const canvasItems = useQuery(api.projects.listCanvasItems, { roomId: id });
  const threads = useQuery(api.projects.listThreads, { roomId: id });
  const projectAgents = useQuery(api.agents.listByProjectRoom, { roomId: id });
  const setArchived = useMutation(api.rooms.setArchived);
  const updateRoom = useMutation(api.rooms.update);
  const startOrRevisitBrief = useMutation(api.projects.startOrRevisitBrief);
  const setActiveCanvasItem = useMutation(api.projects.setActiveCanvasItem);
  const createCanvasItem = useMutation(api.projects.createCanvasItem);
  const removeCanvasItem = useMutation(api.projects.removeCanvasItem);

  const [threadState, setThreadState] = useState<{
    picked: boolean;
    id: Id<"projectThreads"> | undefined;
  }>({ picked: false, id: undefined });
  const [selectedCanvasId, setSelectedCanvasId] = useState<Id<"projectCanvasItems"> | null>(null);
  const [roomMode, setRoomMode] = useState<"canvas" | "factory">(() =>
    searchParams.get("view") === "factory" ? "factory" : "canvas",
  );
  const [showSettings, setShowSettings] = useState(false);
  const [openingBrief, setOpeningBrief] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [selectedSnippet, setSelectedSnippet] = useState<{ title: string; text: string } | null>(null);
  const flushCanvasRef = useRef<(() => Promise<boolean>) | null>(null);

  const isArchived = room?.status === "archived";
  const participants = room?.participants ?? [];

  const activeThreads = useMemo(
    () => (threads ?? []).filter((t) => t.status === "active"),
    [threads],
  );
  const activeThreadIds = new Set(activeThreads.map((t) => t._id));
  const savedCanvasId =
    room?.lastActiveCanvasItemId &&
    canvasItems?.some((i) => i._id === room.lastActiveCanvasItemId)
      ? room.lastActiveCanvasItemId
      : null;
  const effectiveCanvasId =
    selectedCanvasId && canvasItems?.some((i) => i._id === selectedCanvasId)
      ? selectedCanvasId
      : (savedCanvasId ?? canvasItems?.[0]?._id ?? null);
  const effectiveCanvasItem =
    canvasItems?.find((i) => i._id === effectiveCanvasId) ?? null;

  const linkedThreadId =
    effectiveCanvasItem?.lastThreadId && activeThreadIds.has(effectiveCanvasItem.lastThreadId)
      ? effectiveCanvasItem.lastThreadId
      : undefined;
  const fallbackThreadId =
    linkedThreadId ??
    activeThreads.find((t) => !t.pinned)?._id ??
    activeThreads[0]?._id ??
    undefined;
  const threadId = threadState.picked ? threadState.id : fallbackThreadId;

  const handleSelectThread = useCallback((nextId: Id<"projectThreads"> | undefined) => {
    setThreadState({ picked: true, id: nextId });
  }, []);

  const handleSelectCanvasId = useCallback(
    (nextId: Id<"projectCanvasItems"> | null) => {
      setSelectedCanvasId(nextId);
      if (!nextId) return;
      if (!isArchived) {
        void setActiveCanvasItem({ roomId: id, itemId: nextId });
      }
      const nextItem = canvasItems?.find((i) => i._id === nextId);
      if (nextItem?.lastThreadId && activeThreads.some((t) => t._id === nextItem.lastThreadId)) {
        setThreadState({ picked: true, id: nextItem.lastThreadId });
      }
    },
    [id, isArchived, setActiveCanvasItem, canvasItems, activeThreads],
  );

  const threadMessages = useQuery(api.rooms.listMessages, { roomId: id, threadId });
  const liveAgentMessage = threadMessages?.find(
    (m) => m.senderType === "agent" && (m.status === "pending" || m.status === "streaming"),
  );
  const liveAgentName = liveAgentMessage?.senderName ?? null;

  const registerCanvasFlush = useCallback((fn: (() => Promise<boolean>) | null) => {
    flushCanvasRef.current = fn;
  }, []);

  const handleBeforeSend = useCallback(async () => {
    if (!flushCanvasRef.current) return false;
    return await flushCanvasRef.current();
  }, []);

  const handleOpenProjectBrief = async () => {
    if (!room || isArchived || openingBrief) return;
    setOpeningBrief(true);
    try {
      const res = await startOrRevisitBrief({ roomId: id });
      setShowSettings(false);
      setThreadState({ picked: true, id: res.briefThreadId });
      setSelectedCanvasId(res.briefCanvasItemId ?? null);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not open Project Brief"));
    } finally {
      setOpeningBrief(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!room) return;
    setArchiving(true);
    try {
      const next = !isArchived;
      await setArchived({ roomId: id, archived: next });
      toast.success(next ? "Project archived" : "Project restored");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update project status"));
    } finally {
      setArchiving(false);
    }
  };

  const handleToggleFacilitator = async () => {
    if (!room) return;
    const next = !room.facilitatorMode;
    await updateRoom({
      roomId: room._id,
      name: room.name,
      facilitatorMode: next,
      participantAgentIds: room.participantAgentIds,
    });
    toast.success(next ? "AI Facilitator ON" : "AI Facilitator OFF");
  };

  const canvasVisible = !showSettings && roomMode === "canvas";
  const rightPanel = (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <div className="min-h-0 flex-1">
        <ProjectChatPanel
          workspaceId={wsId}
          roomId={id}
          roomName={room?.name ?? "this project"}
          activeThreadId={threadId}
          onSelectThread={handleSelectThread}
          activeCanvasItemId={canvasVisible ? (effectiveCanvasId ?? undefined) : undefined}
          onBeforeSend={handleBeforeSend}
          selectedSnippet={selectedSnippet}
          onClearSnippet={() => setSelectedSnippet(null)}
          participants={participants}
          participantUserIds={room?.participantUserIds}
          currentPresenter={room?.currentPresenter}
          isArchived={isArchived}
          archiving={archiving}
          onToggleArchive={() => void handleToggleArchive()}
          facilitatorMode={Boolean(room?.facilitatorMode)}
          onToggleFacilitator={() => void handleToggleFacilitator()}
          pageContext={
            canvasVisible
              ? undefined
              : {
                  title: `${room?.name ?? "Project"} · ${showSettings ? "Project Settings" : "Agent Factory"}`,
                  url: typeof window !== "undefined" ? window.location.href : undefined,
                }
          }
        />
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={
            <div className="flex min-w-0 items-center gap-2.5">
              <Link
                to={`/w/${wsId}/rooms`}
                title="Back to Projects"
                aria-label="Back to Projects"
                className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/12 text-primary transition-colors hover:bg-primary/20"
              >
                <Folder className="size-4" />
                <ArrowLeft className="absolute -bottom-0.5 -left-0.5 size-2.5 rounded-full bg-background p-[1px] text-primary" />
              </Link>
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                title="Click to open Project Settings"
                className="inline-flex cursor-pointer items-center truncate rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground transition hover:bg-secondary"
              >
                {room?.name ?? "Project"}
              </button>
              {isArchived && (
                <Badge variant="secondary" className="text-[11px]">
                  Archived
                </Badge>
              )}
              {room && !showSettings && roomMode === "canvas" && (
                <RoomViewSwitcher
                  disabled={isArchived}
                  views={(canvasItems ?? []).map((i) => ({
                    id: i._id,
                    kind: i.kind,
                    title: i.title,
                  }))}
                  activeViewId={effectiveCanvasId}
                  onSelectView={(nextId) => handleSelectCanvasId(nextId as Id<"projectCanvasItems">)}
                  onAddView={(kind) => {
                    const defaultTitle =
                      kind === "board" ? "Interactive Screen" : kind === "web" ? "Browser" : "Untitled Document";
                    void createCanvasItem({ roomId: id, kind, title: defaultTitle }).then((createdId) => {
                      handleSelectCanvasId(createdId);
                    });
                  }}
                  onCloseView={(targetId) => {
                    void removeCanvasItem({ itemId: targetId as Id<"projectCanvasItems"> });
                  }}
                />
              )}
            </div>
          }
        >
          {room && (
            <Button
              size="sm"
              variant={roomMode === "factory" && !showSettings ? "secondary" : "outline"}
              className="h-8 cursor-pointer gap-1.5 text-xs"
              onClick={() => {
                setShowSettings(false);
                setRoomMode((m) => (m === "factory" ? "canvas" : "factory"));
              }}
            >
              <Bot className="size-3.5 text-primary" />
              <span>Agent Factory</span>
              {(projectAgents?.length ?? 0) > 0 && (
                <Badge variant="secondary" className="ml-0.5 h-4 px-1 text-[10px]">
                  {projectAgents!.length}
                </Badge>
              )}
            </Button>
          )}
          <Button
            size="icon"
            variant={showSettings ? "secondary" : "ghost"}
            className="size-8 cursor-pointer"
            aria-label="Project settings"
            aria-pressed={showSettings}
            title="Project settings"
            disabled={!room}
            onClick={() => setShowSettings((v) => !v)}
          >
            <Settings className="size-4" />
          </Button>
          {isMobileOrTablet && (
            <Sheet>
              <SheetTrigger asChild>
                <Button size="sm" variant="secondary" className="cursor-pointer gap-1.5">
                  <MessageSquare className="size-3.5" /> Chat
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
                <SheetTitle className="sr-only">Project Suite chat</SheetTitle>
                <SheetDescription className="sr-only">
                  Chat with your project agents or your Chief of Staff.
                </SheetDescription>
                {rightPanel}
              </SheetContent>
            </Sheet>
          )}
        </TopBar>

        <div className="flex min-h-0 flex-1 flex-col overflow-auto">
          {room === undefined ? (
            <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-8 md:px-8">
              <Skeleton className="h-9 w-64" />
              <Skeleton className="h-48 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : room === null ? (
            <div className="mx-auto max-w-3xl px-4 py-12 text-center text-sm text-muted-foreground">
              Project not found.
            </div>
          ) : showSettings ? (
            <ProjectSettingsView
              workspaceId={wsId}
              room={room}
              archived={isArchived}
              archiving={archiving}
              onToggleArchive={() => void handleToggleArchive()}
              hasBrief={Boolean(room.hasBrief)}
              onOpenProjectBrief={() => void handleOpenProjectBrief()}
              onOpenCanvasItem={(itemId) => {
                handleSelectCanvasId(itemId);
                setShowSettings(false);
              }}
              onDeleted={() => navigate(`/w/${wsId}/rooms`)}
              onClose={() => setShowSettings(false)}
            />
          ) : roomMode === "factory" ? (
            <ProjectAgentFactory
              workspaceId={wsId}
              roomId={id}
              roomName={room.name}
              clientName={room.clientName}
              archived={isArchived}
            />
          ) : (
            <ProjectCanvas
              roomId={id}
              roomName={room.name}
              archived={isArchived}
              selectedId={effectiveCanvasId}
              onSelectId={handleSelectCanvasId}
              onOpenSettings={() => setShowSettings(true)}
              hasBrief={Boolean(room.hasBrief)}
              openingBrief={openingBrief}
              onOpenProjectBrief={() => void handleOpenProjectBrief()}
              liveAgentName={liveAgentName}
              onRegisterFlush={registerCanvasFlush}
              onAskAboutSelection={setSelectedSnippet}
            />
          )}
        </div>
      </div>

      {!isMobileOrTablet && (
        <ResizableRightPane ariaLabel="Project chat and setup helper">
          {rightPanel}
        </ResizableRightPane>
      )}
    </div>
  );
}
