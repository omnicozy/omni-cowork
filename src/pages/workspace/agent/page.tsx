import { useState } from "react";
import { useQuery } from "convex/react";
import { Navigate, useParams } from "react-router-dom";
import { Construction, Crown, FlaskConical } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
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
import DraftActions from "./_components/draft-actions.tsx";
import MoreSection from "./_sections/more.tsx";
import InstructionsSection from "./_sections/instructions.tsx";
import PersonalitySection from "./_sections/personality.tsx";
import ChannelsSection from "./_sections/channels.tsx";
import SkillsSection from "./_sections/skills.tsx";
import IntegrationsSection from "./_sections/integrations.tsx";
import TriggersSection from "./_sections/triggers.tsx";
import FilesSection from "./_sections/files.tsx";
import GuardrailsSection from "./_sections/guardrails.tsx";
import HistorySection from "./_sections/history.tsx";
import AnalyticsSection from "./_sections/analytics.tsx";
import IssuesSection from "./_sections/issues.tsx";
import EvaluateSection from "./_sections/evaluate.tsx";
import AutoImproveSection from "./_sections/auto-improve.tsx";

const SECTION_VIEWS: Record<string, () => React.ReactElement> = {
  history: HistorySection,
  analytics: AnalyticsSection,
  issues: IssuesSection,
  evaluate: EvaluateSection,
  "auto-improve": AutoImproveSection,
  guardrails: GuardrailsSection,
  files: FilesSection,
  triggers: TriggersSection,
  integrations: IntegrationsSection,
  more: MoreSection,
  instructions: InstructionsSection,
  personality: PersonalitySection,
  channels: ChannelsSection,
  skills: SkillsSection,
};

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
  const { workspaceId, agentId, section: sectionSlug } = useParams();
  const agent = useQuery(api.agents.get, { agentId: agentId as Id<"agents"> });
  const workspaceAgents = useQuery(
    api.agents.list,
    workspaceId ? { workspaceId: workspaceId as Id<"workspaces"> } : "skip",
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
  const rightPane = useRightPane();
  const [localTab, setLocalTab] = useState<AgentPaneTab>("test");
  const activeTab = rightPane?.agentTab ?? localTab;
  const setActiveTab = rightPane?.setAgentTab ?? setLocalTab;

  if (!section) {
    return (
      <Navigate replace to={`/w/${workspaceId}/agents/${agentId}/${DEFAULT_SECTION}`} />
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
          <Crown className="size-3.5" /> {cosName}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {activeTab === "test" ? (
          <TestChatPanel
            sessionId={chat.agentId === agent._id ? chat.sessionId : null}
            onSessionChange={(sessionId) => setChat({ agentId: agent._id, sessionId })}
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
            <span className="flex items-center gap-2">
              <AgentAvatar name={agent.name} color={agent.color} size="sm" />
              <span className="truncate">{agent.name}</span>
            </span>
          }
        >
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
                <SheetDescription className="sr-only">Chat with your current draft or get setup help.</SheetDescription>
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
            <ResizableRightPane ariaLabel="Test chat and setup helper">
              {rightPanel}
            </ResizableRightPane>
          )}
        </div>
      </div>
    </AgentDraftProvider>
  );
}
