import { useState } from "react";
import { useQuery } from "convex/react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowLeft, Construction, FlaskConical, GraduationCap, MessageSquare, Rocket } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet.tsx";
import { useMediaQuery } from "@/hooks/use-mobile.ts";
import TestChatPanel from "./_components/test-chat/test-chat-panel.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import AgentAvatar from "@/components/agent-avatar.tsx";
import { DEFAULT_SECTION, findSection } from "@/lib/agent-nav.ts";
import TopBar from "../_components/top-bar.tsx";
import OnboardingAssistantPanel from "../_components/onboarding-assistant-panel.tsx";
import ResizableRightPane from "../_components/resizable-right-pane.tsx";
import { useRightPane, type AgentPaneTab } from "../_lib/use-right-pane.ts";
import { AgentDraftProvider } from "./_lib/agent-draft.tsx";
import { SECTION_VIEWS } from "./_lib/section-registry.ts";
import DraftActions from "./_components/draft-actions.tsx";
import PushToClientDialog from "./_components/push-to-client-dialog.tsx";
import ProjectChatPanel from "../rooms/_components/project-chat-panel.tsx";

function ComingSoon() {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Construction />
        </EmptyMedia>
        <EmptyTitle>Coming soon</EmptyTitle>
        <EmptyDescription>This section arrives in a future milestone.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export default function AgentPage() {
  const { workspaceId, roomId, agentId, section: sectionSlug } = useParams();
  const isProjectBuild = Boolean(roomId);
  const wsId = workspaceId as Id<"workspaces">;
  const rId = roomId as Id<"rooms"> | undefined;
  const agent = useQuery(api.agents.get, { agentId: agentId as Id<"agents"> });
  const projectRoom = useQuery(api.rooms.get, rId ? { roomId: rId } : "skip");
  const projectThreads = useQuery(api.projects.listThreads, rId ? { roomId: rId } : "skip");
  const workspaceAgents = useQuery(
    api.agents.list,
    workspaceId && !isProjectBuild ? { workspaceId: workspaceId as Id<"workspaces"> } : "skip",
  );
  const cosName =
    workspaceAgents?.find((a) => a.systemRole === "chief_of_staff")?.name ?? "Chief of Staff";
  const section = findSection(sectionSlug);
  // Only one panel instance mounts at a time, so the chat isn't subscribed twice.
  const isMobileOrTablet = useMediaQuery("(max-width: 1023px)");
  // Lives above the section views so the open session survives section switches; tied to the agent it belongs to.
  const [chat, setChat] = useState<{ agentId: string; sessionId: Id<"testSessions"> | null }>({
    agentId: "",
    sessionId: null,
  });
  const [threadId, setThreadId] = useState<Id<"projectThreads"> | undefined>(undefined);
  const [pushOpen, setPushOpen] = useState(false);
  const rightPane = useRightPane();
  const [localTab, setLocalTab] = useState<AgentPaneTab>("test");
  const activeTab = rightPane?.agentTab ?? localTab;
  const setActiveTab = rightPane?.setAgentTab ?? setLocalTab;

  const activeThreads = (projectThreads ?? []).filter((t) => t.status === "active");
  const effectiveThreadId =
    threadId && activeThreads.some((t) => t._id === threadId)
      ? threadId
      : (activeThreads.find((t) => !t.pinned)?._id ?? activeThreads[0]?._id);

  if (!section) {
    return (
      <Navigate
        replace
        to={
          rId
            ? `/w/${workspaceId}/rooms/${rId}/agents/${agentId}/${DEFAULT_SECTION}`
            : `/w/${workspaceId}/agents/${agentId}/${DEFAULT_SECTION}`
        }
      />
    );
  }

  if (agent === undefined) {
    return (
      <div className="flex h-full flex-col">
        <TopBar title={<Skeleton className="h-5 w-32" />} />
        <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-8 md:px-8">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    );
  }

  const View = SECTION_VIEWS[section.slug] ?? ComingSoon;
  const rightPanel = (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <div className="grid shrink-0 grid-cols-2 gap-1 border-b bg-background/60 p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab("test")}
          className={
            activeTab === "test"
              ? "flex cursor-pointer items-center justify-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
              : "flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          }
        >
          <FlaskConical className="size-3.5" /> Test chat
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("assistant")}
          className={
            activeTab === "assistant"
              ? "flex cursor-pointer items-center justify-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
              : "flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          }
        >
          {isProjectBuild ? (
            <>
              <MessageSquare className="size-3.5" /> Project Chat
            </>
          ) : (
            <>
              <GraduationCap className="size-3.5" /> {cosName}
            </>
          )}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {activeTab === "test" ? (
          <TestChatPanel
            sessionId={chat.agentId === agent._id ? chat.sessionId : null}
            onSessionChange={(sessionId) => setChat({ agentId: agent._id, sessionId })}
          />
        ) : isProjectBuild && rId ? (
          <ProjectChatPanel
            workspaceId={wsId}
            roomId={rId}
            roomName={projectRoom?.name ?? "Project"}
            activeThreadId={effectiveThreadId}
            onSelectThread={setThreadId}
            participants={projectRoom?.participants ?? []}
            participantUserIds={projectRoom?.participantUserIds}
            currentPresenter={projectRoom?.currentPresenter}
            isArchived={projectRoom?.status === "archived"}
            archiving={false}
            onToggleArchive={() => {}}
            pageContext={{
              title: `Project Build · ${agent.name} · ${section.label}`,
              url: typeof window !== "undefined" ? window.location.href : undefined,
            }}
          />
        ) : (
          <OnboardingAssistantPanel agentId={agent._id} agentName={agent.name} compactHeader />
        )}
      </div>
    </div>
  );

  return (
    // Keyed by agent so switching agents resets the local draft.
    <AgentDraftProvider key={agent._id} agent={agent}>
      <div className="flex h-full flex-col">
        <TopBar
          title={
            <span className="flex min-w-0 items-center gap-2">
              {rId && (
                <Link
                  to={`/w/${wsId}/rooms/${rId}?view=factory`}
                  title="Back to Project Factory"
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border bg-secondary/70 text-foreground transition-colors hover:bg-secondary"
                >
                  <ArrowLeft className="size-3.5" />
                </Link>
              )}
              <AgentAvatar name={agent.name} color={agent.color} size="sm" />
              <span className="truncate">{agent.name}</span>
              {isProjectBuild && (
                <Badge
                  variant="outline"
                  className="shrink-0 border-amber-500/40 bg-amber-500/15 font-semibold text-amber-600 dark:text-amber-400"
                >
                  PROJECT BUILD
                </Badge>
              )}
            </span>
          }
        >
          {isProjectBuild && (
            <Button
              size="sm"
              variant="outline"
              className="cursor-pointer gap-1.5"
              onClick={() => setPushOpen(true)}
            >
              <Rocket className="size-3.5 text-primary" /> Push to Client
            </Button>
          )}
          <DraftActions />
          {isMobileOrTablet && (
            <Sheet>
              <SheetTrigger asChild>
                <Button size="sm" variant="secondary">
                  <FlaskConical className="size-3.5" /> Test &amp; Help
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
                <SheetTitle className="sr-only">Agent assistant and test chat</SheetTitle>
                <SheetDescription className="sr-only">Chat with your current draft or ask your Chief of Staff.</SheetDescription>
                {rightPanel}
              </SheetContent>
            </Sheet>
          )}
        </TopBar>
        <div className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1 overflow-auto">
            <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
              <div className="flex items-center gap-2">
                <section.icon className="size-5 text-primary" />
                <h1 className="font-serif text-2xl font-semibold tracking-tight">
                  {section.label}
                </h1>
              </div>
              <p className="pt-1 pb-6 text-sm text-muted-foreground">
                {section.description}
              </p>
              <View />
            </div>
          </div>
          {!isMobileOrTablet && (
            <ResizableRightPane ariaLabel="Test chat and Chief of Staff">
              {rightPanel}
            </ResizableRightPane>
          )}
        </div>
      </div>
      {isProjectBuild && (
        <PushToClientDialog
          open={pushOpen}
          onOpenChange={setPushOpen}
          agentId={agent._id}
          agentName={agent.name}
          sourceWorkspaceId={agent.workspaceId}
        />
      )}
    </AgentDraftProvider>
  );
}
