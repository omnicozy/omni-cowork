import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useNavigate, useParams } from "react-router-dom";
import {
  MessageSquare,
  Presentation,
  RotateCcw,
  Settings,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet.tsx";
import RoomViewSwitcher from "@/components/room-view-switcher.tsx";
import { useMediaQuery } from "@/hooks/use-mobile.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "../_components/top-bar.tsx";
import ResizableRightPane from "../_components/resizable-right-pane.tsx";
import ProjectCanvas from "../rooms/_components/project-canvas.tsx";
import ProjectChatPanel from "../rooms/_components/project-chat-panel.tsx";
import ProjectSettingsView from "../rooms/_components/project-settings-view.tsx";
import MeetingVaultSheet from "./_components/meeting-vault-sheet.tsx";

export default function MeetingPage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const navigate = useNavigate();
  const isMobileOrTablet = useMediaQuery("(max-width: 1023px)");

  const ensureMeetingRoom = useMutation(api.rooms.ensureMeetingRoom);
  const updateRoom = useMutation(api.rooms.update);
  const resetMeetingRoom = useMutation(api.rooms.resetMeetingRoom);
  const convertToProject = useMutation(api.rooms.convertToProject);
  const createCanvasItem = useMutation(api.projects.createCanvasItem);
  const removeCanvasItem = useMutation(api.projects.removeCanvasItem);
  const setActiveCanvasItem = useMutation(api.projects.setActiveCanvasItem);

  const [meetingRoomId, setMeetingRoomId] = useState<Id<"rooms"> | null>(null);
  const ensuredRef = useRef<string | null>(null);

  useEffect(() => {
    if (!wsId || ensuredRef.current === wsId) return;
    ensuredRef.current = wsId;
    void ensureMeetingRoom({ workspaceId: wsId })
      .then((id) => setMeetingRoomId(id))
      .catch(() => {
        ensuredRef.current = null;
      });
  }, [wsId, ensureMeetingRoom]);

  const room = useQuery(api.rooms.get, meetingRoomId ? { roomId: meetingRoomId } : "skip");
  const canvasItems = useQuery(
    api.projects.listCanvasItems,
    meetingRoomId ? { roomId: meetingRoomId } : "skip",
  );
  const threads = useQuery(
    api.projects.listThreads,
    meetingRoomId ? { roomId: meetingRoomId } : "skip",
  );
  const meetingState = useQuery(api.meeting.getState, { workspaceId: wsId });

  const [showSettings, setShowSettings] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [converting, setConverting] = useState(false);
  const [selectedCanvasId, setSelectedCanvasId] = useState<Id<"projectCanvasItems"> | null>(null);
  const [threadState, setThreadState] = useState<{
    picked: boolean;
    id: Id<"projectThreads"> | undefined;
  }>({ picked: false, id: undefined });
  const [selectedSnippet, setSelectedSnippet] = useState<{ title: string; text: string } | null>(null);
  const flushCanvasRef = useRef<(() => Promise<boolean>) | null>(null);

  const activeThreads = useMemo(
    () => (threads ?? []).filter((t) => t.status === "active"),
    [threads],
  );
  const savedCanvasId =
    room?.lastActiveCanvasItemId &&
    canvasItems?.some((i) => i._id === room.lastActiveCanvasItemId)
      ? room.lastActiveCanvasItemId
      : null;
  const effectiveCanvasId =
    selectedCanvasId && canvasItems?.some((i) => i._id === selectedCanvasId)
      ? selectedCanvasId
      : (savedCanvasId ?? canvasItems?.[0]?._id ?? null);

  const threadId = threadState.picked
    ? threadState.id
    : (activeThreads.find((t) => !t.pinned)?._id ?? activeThreads[0]?._id ?? undefined);

  const handleSelectCanvasId = useCallback(
    (nextId: Id<"projectCanvasItems"> | null) => {
      setSelectedCanvasId(nextId);
      if (nextId && meetingRoomId) {
        void setActiveCanvasItem({ roomId: meetingRoomId, itemId: nextId });
      }
    },
    [meetingRoomId, setActiveCanvasItem],
  );

  const registerCanvasFlush = useCallback((fn: (() => Promise<boolean>) | null) => {
    flushCanvasRef.current = fn;
  }, []);

  const handleBeforeSend = useCallback(async () => {
    if (!flushCanvasRef.current) return false;
    return await flushCanvasRef.current();
  }, []);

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

  const handleReset = async () => {
    if (!room || clearing) return;
    setClearing(true);
    try {
      await resetMeetingRoom({ roomId: room._id });
      setThreadState({ picked: false, id: undefined });
      setSelectedCanvasId(null);
      setResetConfirmOpen(false);
      setShowSettings(false);
      toast.success("Meeting reset — notes & excerpt saved to Vault");
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to reset meeting"));
    } finally {
      setClearing(false);
    }
  };

  const handleConvertToProject = async () => {
    if (!room || converting) return;
    setConverting(true);
    try {
      const newProjectId = await convertToProject({ roomId: room._id });
      toast.success("Converted to Project Suite!");
      navigate(`/w/${wsId}/rooms/${newProjectId}`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not convert to Project Suite"));
    } finally {
      setConverting(false);
    }
  };

  if (!room || !meetingRoomId) {
    return (
      <div className="flex h-full flex-col">
        <TopBar title="Meeting Room" />
        <div className="flex-1 space-y-4 p-6">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const chatPanel = (
    <ProjectChatPanel
      workspaceId={wsId}
      roomId={meetingRoomId}
      roomName={room.name}
      activeThreadId={threadId}
      onSelectThread={(nextId) => setThreadState({ picked: true, id: nextId })}
      activeCanvasItemId={!showSettings ? (effectiveCanvasId ?? undefined) : undefined}
      onBeforeSend={handleBeforeSend}
      selectedSnippet={selectedSnippet}
      onClearSnippet={() => setSelectedSnippet(null)}
      participants={room.participants}
      participantUserIds={room.participantUserIds}
      currentPresenter={room.currentPresenter}
      isArchived={false}
      archiving={false}
      onToggleArchive={() => {}}
      facilitatorMode={Boolean(room.facilitatorMode)}
      onToggleFacilitator={() => void handleToggleFacilitator()}
      isMeeting
      pageContext={
        showSettings
          ? {
              title: `${room.name} · Meeting Settings`,
              url: typeof window !== "undefined" ? window.location.href : undefined,
            }
          : undefined
      }
    />
  );

  return (
    <div className="flex h-full min-h-0">
      {/* Middle Pane (TopBar + Interactive Screen / Settings) */}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={
            <div className="flex min-w-0 items-center gap-2">
              <div className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/12 text-primary">
                <Presentation className="size-4" />
              </div>
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                title="Click to open Meeting Settings"
                className="inline-flex cursor-pointer items-center truncate rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground transition hover:bg-secondary"
              >
                {room.name || "Meeting Room"}
              </button>
              {!showSettings && (
                <RoomViewSwitcher
                  views={(canvasItems ?? []).map((i) => ({
                    id: i._id,
                    kind: i.kind,
                    title: i.title,
                  }))}
                  activeViewId={effectiveCanvasId}
                  onSelectView={(nextId) => handleSelectCanvasId(nextId as Id<"projectCanvasItems">)}
                  onAddView={(kind) => {
                    const defaultTitle =
                      kind === "board"
                        ? "Interactive Screen"
                        : kind === "web"
                          ? "Browser"
                          : "Untitled Document";
                    void createCanvasItem({ roomId: meetingRoomId, kind, title: defaultTitle }).then(
                      (createdId) => handleSelectCanvasId(createdId),
                    );
                  }}
                  onCloseView={(targetId) => {
                    void removeCanvasItem({ itemId: targetId as Id<"projectCanvasItems"> });
                  }}
                />
              )}
            </div>
          }
        >
          <Button
            type="button"
            size="icon"
            variant={showSettings ? "secondary" : "ghost"}
            className="size-8 cursor-pointer"
            onClick={() => setShowSettings((v) => !v)}
            title="Meeting Settings (Overview, Source Docs, Memory)"
            aria-label="Meeting Settings"
          >
            <Settings className="size-4" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            disabled={clearing}
            className="size-8 cursor-pointer text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => setResetConfirmOpen(true)}
            title="Clear / Reset Meeting"
            aria-label="Clear / Reset Meeting"
          >
            <RotateCcw className="size-4" />
          </Button>
          {isMobileOrTablet && (
            <Sheet>
              <SheetTrigger asChild>
                <Button type="button" size="sm" variant="secondary" className="cursor-pointer gap-1.5">
                  <MessageSquare className="size-3.5" /> Chat
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
                <SheetTitle className="sr-only">Team Chat</SheetTitle>
                <SheetDescription className="sr-only">
                  Invite online teammates and AI agents to the Meeting Room.
                </SheetDescription>
                {chatPanel}
              </SheetContent>
            </Sheet>
          )}
        </TopBar>

        <div className="flex min-h-0 flex-1 flex-col overflow-auto">
          {showSettings ? (
            <ProjectSettingsView
              workspaceId={wsId}
              room={room}
              archived={false}
              archiving={false}
              onToggleArchive={() => {}}
              onOpenCanvasItem={(itemId) => {
                handleSelectCanvasId(itemId);
                setShowSettings(false);
              }}
              onDeleted={() => setShowSettings(false)}
              onClose={() => setShowSettings(false)}
              onConvertToProject={() => void handleConvertToProject()}
              converting={converting}
              onResetMeeting={() => setResetConfirmOpen(true)}
              onOpenVault={() => setVaultOpen(true)}
            />
          ) : (
            <ProjectCanvas
              roomId={meetingRoomId}
              roomName={room.name}
              archived={false}
              selectedId={effectiveCanvasId}
              onSelectId={handleSelectCanvasId}
              onOpenSettings={() => setShowSettings(true)}
              onRegisterFlush={registerCanvasFlush}
              onAskAboutSelection={setSelectedSnippet}
            />
          )}
        </div>
      </div>

      {/* Right Pane (Divided cleanly all the way to the top like Project Suites) */}
      {!isMobileOrTablet && (
        <ResizableRightPane ariaLabel="Team Chat Panel">
          {chatPanel}
        </ResizableRightPane>
      )}

      <MeetingVaultSheet
        open={vaultOpen}
        onOpenChange={setVaultOpen}
        vault={meetingState?.vault ?? []}
      />

      <AlertDialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <AlertDialogContent className="bg-background">
          <AlertDialogHeader>
            <AlertDialogTitle>Reset Meeting Room?</AlertDialogTitle>
            <AlertDialogDescription>
              This will clear the current Interactive Screen, documents, source docs, memory, and chat threads, and archive a summary to the <strong>Meeting Room Vault</strong>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={clearing}
              onClick={() => void handleReset()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {clearing ? "Resetting..." : "Reset"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
