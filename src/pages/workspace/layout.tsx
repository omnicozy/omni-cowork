import { useEffect, useRef, useState } from "react";
import { Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";
import BrandMark from "@/components/brand-mark.tsx";
import { useMediaQuery } from "@/hooks/use-mobile.ts";
import WorkspaceSidebar from "./_components/workspace-sidebar.tsx";
import ResizableRightPane from "./_components/resizable-right-pane.tsx";
import WorkspaceOfficeChatPanel from "./_components/workspace-office-chat-panel.tsx";
import AgentUiCursorOverlay from "./_components/agent-ui-cursor-overlay.tsx";
import { RightPaneProvider } from "./_lib/right-pane-context.tsx";
import { useRightPane } from "./_lib/use-right-pane.ts";
import { WorkspaceEditorBridgeProvider } from "./_lib/workspace-editor-bridge.tsx";
import { LoungeMusicProvider } from "./_lib/lounge-music-context.tsx";
import { AgentCursorProvider } from "./_lib/agent-cursor-context.tsx";

function WorkspaceShell() {
  const { workspaceId, agentId, roomId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const isMobileOrTablet = useMediaQuery("(max-width: 1023px)");
  const rightPane = useRightPane();
  const workspaces = useQuery(api.workspaces.listMine);
  const ensureChiefOfStaff = useMutation(api.agents.ensureChiefOfStaff);
  const heartbeat = useMutation(api.meeting.heartbeat);
  const ensuredWsRef = useRef<string | null>(null);
  const autoOnboardedRef = useRef<string | null>(null);
  const tourSeededRef = useRef<string | null>(null);
  const lastTourSeqRef = useRef<number | null>(null);
  const hasAccess = Boolean(
    workspaceId && workspaces?.some((w) => w._id === workspaceId),
  );
  const onboardingState = useQuery(
    api.onboarding.getState,
    workspaceId && hasAccess ? { workspaceId: workspaceId as Id<"workspaces"> } : "skip",
  );
  const startInMeetingRoom = useMutation(api.onboarding.startInMeetingRoom);
  const isMeetingRoom = location.pathname.endsWith("/meeting");
  const isLoungeRoom = location.pathname.endsWith("/lounge");
  const isGrowthApp = location.pathname.endsWith("/omni-growth");
  const hasOwnRightPane = Boolean(agentId || roomId || isMeetingRoom || isLoungeRoom || isGrowthApp);
  const showGlobalAssistant = !hasOwnRightPane && Boolean(rightPane?.open);

  useEffect(() => {
    if (!workspaceId || !hasAccess) return;
    const wsId = workspaceId as Id<"workspaces">;
    void heartbeat({ workspaceId: wsId }).catch(() => {});
    const timer = window.setInterval(() => {
      void heartbeat({ workspaceId: wsId }).catch(() => {});
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [workspaceId, hasAccess, heartbeat]);

  useEffect(() => {
    if (!workspaceId || !hasAccess || ensuredWsRef.current === workspaceId) return;
    ensuredWsRef.current = workspaceId;
    void ensureChiefOfStaff({ workspaceId: workspaceId as Id<"workspaces"> }).catch(() => {
      ensuredWsRef.current = null;
    });
  }, [workspaceId, hasAccess, ensureChiefOfStaff]);

  useEffect(() => {
    if (!workspaceId || !hasAccess || !onboardingState?.shouldAutoStart) return;
    if (autoOnboardedRef.current === workspaceId) return;
    autoOnboardedRef.current = workspaceId;
    const wsId = workspaceId as Id<"workspaces">;
    void startInMeetingRoom({ workspaceId: wsId })
      .then(() => {
        if (!location.pathname.endsWith("/meeting")) {
          navigate(`/w/${wsId}/meeting`, { replace: true });
        }
      })
      .catch(() => {
        autoOnboardedRef.current = null;
      });
  }, [
    workspaceId,
    hasAccess,
    onboardingState?.shouldAutoStart,
    startInMeetingRoom,
    navigate,
    location.pathname,
  ]);

  useEffect(() => {
    if (!workspaceId || !hasAccess || onboardingState === undefined) return;
    const seq = onboardingState.tourNavSeq ?? null;
    if (tourSeededRef.current !== workspaceId) {
      tourSeededRef.current = workspaceId;
      lastTourSeqRef.current = seq;
      return;
    }
    if (seq !== null && seq !== lastTourSeqRef.current) {
      lastTourSeqRef.current = seq;
      rightPane?.setOpen(true);
      navigate(`/w/${workspaceId}${onboardingState.tourRoute ?? ""}`);
    }
  }, [
    workspaceId,
    hasAccess,
    onboardingState,
    onboardingState?.tourNavSeq,
    onboardingState?.tourRoute,
    rightPane,
    navigate,
  ]);

  if (workspaces === undefined) {
    return (
      <div className="flex h-screen">
        <Skeleton className="hidden h-full w-64 rounded-none md:block" />
        <div className="flex-1 space-y-4 p-8">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    );
  }

  if (!hasAccess) {
    return <Navigate to="/" replace />;
  }

  return (
    <SidebarProvider className="h-svh overflow-hidden">
      <WorkspaceSidebar />
      <SidebarInset className="min-w-0 overflow-hidden">
        <div className="flex h-full min-h-0">
          <div id="workspace-main-stage" className="min-w-0 flex-1 overflow-hidden">
            <Outlet />
          </div>
          {!hasOwnRightPane && !isMobileOrTablet && showGlobalAssistant && (
            <ResizableRightPane ariaLabel="Workspace Co-Pilot">
              <WorkspaceOfficeChatPanel />
            </ResizableRightPane>
          )}
        </div>
        {!hasOwnRightPane && isMobileOrTablet && rightPane && (
          <Sheet open={rightPane.open} onOpenChange={rightPane.setOpen}>
            <SheetContent data-right-pane side="right" className="w-full gap-0 p-0 sm:max-w-md">
              <SheetTitle className="sr-only">Workspace Co-Pilot</SheetTitle>
              <SheetDescription className="sr-only">
                Collaborate with Chief of Staff and your invited agents across the workspace.
              </SheetDescription>
              <WorkspaceOfficeChatPanel />
            </SheetContent>
          </Sheet>
        )}
      </SidebarInset>
    </SidebarProvider>
  );
}

function DevQuickSignIn() {
  const { signIn } = useAuthActions();
  const [loadingEmail, setLoadingEmail] = useState<string | null>(null);

  const handleQuick = async (email: string) => {
    setLoadingEmail(email);
    try {
      const formData = new FormData();
      formData.set("email", email);
      formData.set("password", "RightAgent2026!");
      formData.set("flow", "signIn");
      await signIn("password", formData);
    } catch (err) {
      try {
        const formData = new FormData();
        formData.set("email", email);
        formData.set("password", "RightAgent2026!");
        formData.set("flow", "signUp");
        await signIn("password", formData);
      } catch (signUpErr) {
        const msg =
          signUpErr instanceof Error
            ? signUpErr.message
            : err instanceof Error
              ? err.message
              : "Could not sign in";
        toast.error(msg);
      }
    } finally {
      setLoadingEmail(null);
    }
  };

  if (!import.meta.env.DEV) return null;

  return (
    <div className="flex flex-col items-center gap-2 pt-2">
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={loadingEmail !== null}
          onClick={() => void handleQuick("admin@polarisconsulting.co.id")}
          className="text-xs cursor-pointer border-primary/50 text-primary hover:bg-primary/10"
        >
          {loadingEmail === "admin@polarisconsulting.co.id"
            ? "Signing in..."
            : "⚡ Instant Sign In (Admin / Polaris)"}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={loadingEmail !== null}
          onClick={() => void handleQuick("papanyajenta@gmail.com")}
          className="text-xs cursor-pointer border-primary/50 text-primary hover:bg-primary/10"
        >
          {loadingEmail === "papanyajenta@gmail.com"
            ? "Signing in..."
            : "⚡ Instant Sign In (Om Nico)"}
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Password in dev is <code className="rounded bg-muted px-1 py-0.5 font-mono">RightAgent2026!</code>
      </p>
    </div>
  );
}

export default function WorkspaceLayout() {
  return (
    <>
      <AuthLoading>
        <div className="flex h-screen">
          <Skeleton className="hidden h-full w-64 rounded-none md:block" />
          <div className="flex-1 space-y-4 p-8">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-40 w-full" />
          </div>
        </div>
      </AuthLoading>
      <Unauthenticated>
        <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-6 text-center">
          <BrandMark />
          <p className="text-muted-foreground">
            Sign in to open your workspace.
          </p>
          <div className="flex flex-col items-center gap-3">
            <SignInButton />
            <DevQuickSignIn />
          </div>
        </div>
      </Unauthenticated>
      <Authenticated>
        <RightPaneProvider>
          <WorkspaceEditorBridgeProvider>
            <LoungeMusicProvider>
              <AgentCursorProvider>
                <WorkspaceShell />
                <AgentUiCursorOverlay />
              </AgentCursorProvider>
            </LoungeMusicProvider>
          </WorkspaceEditorBridgeProvider>
        </RightPaneProvider>
      </Authenticated>
    </>
  );
}
