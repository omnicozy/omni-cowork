import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  Briefcase,
  CalendarCheck2,
  FileText,
  FolderKanban,
  Kanban,
  LayoutDashboard,
  Link2,
  Megaphone,
  MessageSquare,
  Package,
  Settings,
  TrendingUp,
  Users,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { resolveIndustryEdition, type SalesOpsTabKey } from "@/lib/workspace-editions.ts";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useMediaQuery } from "@/hooks/use-mobile.ts";
import TopBar from "../_components/top-bar.tsx";
import ResizableRightPane from "../_components/resizable-right-pane.tsx";
import { useFreshRoomThread } from "../_lib/use-fresh-room-thread.ts";
import { useRightPane } from "../_lib/use-right-pane.ts";
import { useOptionalWorkspaceEditorBridge } from "../_lib/workspace-editor-bridge-core.ts";
import ProjectChatPanel from "../rooms/_components/project-chat-panel.tsx";
import type { CrmFollowDirectiveItem } from "../rooms/_components/crm-copilot-card.tsx";
import InboxTab, { type InboxCopilotCommand } from "./_components/inbox-tab.tsx";
import PipelineTab from "./_components/pipeline-tab.tsx";
import ContactsTab from "./_components/contacts-tab.tsx";
import LinksTab, {
  type RotatorDesignCopilotDraft,
} from "./_components/links-tab.tsx";
import FormsTab from "./_components/forms-tab.tsx";
import BroadcastsTab, {
  type BroadcastCopilotDraft,
} from "./_components/broadcasts-tab.tsx";
import AutomationsTab from "./_components/automations-tab.tsx";
import BookingsTab from "./_components/bookings-tab.tsx";
import CatalogTab from "./_components/catalog-tab.tsx";
import MarketingOverviewTab from "./_components/marketing-overview-tab.tsx";
import MarketingSuiteTab, { type MarketingFolder } from "./_components/marketing-suite-tab.tsx";
import {
  applyAutomationPatchToDraft,
  createBlankAutomationDraft,
  crmAutomationsApi,
  docToAutomationDraft,
  type AutomationDraftState,
  type CrmAutomationPatchPayload,
} from "./_components/automation-studio-types.ts";
import SettingsTab from "./_components/settings-tab.tsx";

type GrowthTab =
  | "overview"
  | "suite"
  | "inbox"
  | "pipeline"
  | "contacts"
  | "links"
  | "forms"
  | "bookings"
  | "broadcasts"
  | "automations"
  | "catalog"
  | "settings";

const VALID_TABS = new Set<GrowthTab>([
  "overview",
  "suite",
  "inbox",
  "pipeline",
  "contacts",
  "links",
  "forms",
  "bookings",
  "broadcasts",
  "automations",
  "catalog",
  "settings",
]);

const TAB_LABELS: Record<GrowthTab, string> = {
  overview: "Overview",
  suite: "Marketing Suite",
  inbox: "Inbox",
  pipeline: "Pipeline",
  contacts: "Contacts",
  links: "Links",
  forms: "Forms & Quote Studio",
  bookings: "Bookings & Calendar",
  broadcasts: "Broadcasts",
  automations: "Automations",
  catalog: "Catalog",
  settings: "Settings",
};

function parseTab(raw: string | null): GrowthTab {
  if (raw && VALID_TABS.has(raw as GrowthTab)) {
    return raw as GrowthTab;
  }
  return "inbox";
}

export default function GrowthCrmPage({
  sectionMode = "all",
}: {
  sectionMode?: "marketing" | "sales_ops" | "all";
}) {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const [searchParams, setSearchParams] = useSearchParams();
  const isMobileOrTablet = useMediaQuery("(max-width: 1023px)");
  const workspace = useQuery(api.workspaces.get, { workspaceId: wsId });

  const { edition, visibleTabs: salesOpsVisibleTabs, getLabel: getSalesOpsLabel } =
    useMemo(
      () =>
        resolveIndustryEdition(workspace?.industry, workspace?.enabledModules),
      [workspace?.industry, workspace?.enabledModules],
    );

  const allowedTabs = useMemo<Set<GrowthTab>>(() => {
    if (sectionMode === "marketing") {
      return new Set<GrowthTab>(["overview", "suite", "forms", "links", "broadcasts"]);
    }
    if (sectionMode === "sales_ops") {
      return new Set<GrowthTab>(salesOpsVisibleTabs);
    }
    return VALID_TABS;
  }, [sectionMode, salesOpsVisibleTabs]);

  const ensureDefaults = useMutation(api.crm.ensureDefaults);
  const ensureAppRoom = useMutation(api.rooms.ensureAppRoom);
  const ensureMarketingRoom = useMutation(api.marketing.ensureMarketingRoom);
  const markFollowDirectiveApplied = useMutation(
    api.crm_copilot.markFollowDirectiveApplied,
  );

  const [suiteSelection, setSuiteSelection] = useState<{
    seq: number;
    folder?: MarketingFolder;
    title?: string;
    campaignId?: Id<"marketingCampaigns">;
  } | null>(null);

  const ensuredWorkspaceRef = useRef<string | null>(null);
  const ensuredRoomRef = useRef<string | null>(null);
  const [appRoomId, setAppRoomId] = useState<Id<"rooms"> | null>(null);

  const rightPane = useRightPane();
  const bridge = useOptionalWorkspaceEditorBridge();
  const followMeEnabled = rightPane?.actEnabled ?? true;
  const followMeRef = useRef(followMeEnabled);
  useEffect(() => {
    followMeRef.current = followMeEnabled;
  }, [followMeEnabled]);

  const [inboxContext, setInboxContext] = useState<string | undefined>(undefined);
  const [linkStudioContext, setLinkStudioContext] = useState<string | undefined>(
    undefined,
  );
  const [formStudioContext, setFormStudioContext] = useState<string | undefined>(
    undefined,
  );
  const [automationStudioContext, setAutomationStudioContext] = useState<
    string | undefined
  >(undefined);
  const [inboxCommand, setInboxCommand] = useState<InboxCopilotCommand | null>(
    null,
  );
  const [highlightContactId, setHighlightContactId] = useState<string | null>(null);
  const [highlightLabel, setHighlightLabel] = useState<string | null>(null);
  const [contactsSearch, setContactsSearch] = useState<{
    id: string;
    query: string;
  } | null>(null);
  const [broadcastDraft, setBroadcastDraft] =
    useState<BroadcastCopilotDraft | null>(null);
  const [rotatorDesignDraft, setRotatorDesignDraft] =
    useState<RotatorDesignCopilotDraft | null>(null);

  const [automationView, setAutomationView] = useState<"overview" | "editor">(
    "overview",
  );
  const [automationDraft, setAutomationDraft] =
    useState<AutomationDraftState | null>(null);
  const [automationDirty, setAutomationDirty] = useState(false);
  const [automationAiNotice, setAutomationAiNotice] = useState<string | null>(null);
  const [queuedChatPrompt, setQueuedChatPrompt] = useState<{
    id: string;
    text: string;
    startNewChat?: boolean;
  } | null>(null);
  const [focusComposerSignal, setFocusComposerSignal] = useState(0);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);

  const savedAutomations = useQuery(
    crmAutomationsApi.list,
    wsId ? { workspaceId: wsId } : "skip",
  );
  const workspaceAgents = useQuery(
    api.agents.list,
    wsId ? { workspaceId: wsId } : "skip",
  );

  const activeTab = parseTab(searchParams.get("tab"));
  const selectedContactId = searchParams.get("contactId") as Id<"crmContacts"> | null;

  const activeTabRef = useRef(activeTab);
  const automationViewRef = useRef(automationView);
  const automationDraftRef = useRef(automationDraft);
  const savedAutomationsRef = useRef(savedAutomations);
  const defaultAgentIdRef = useRef("");
  const appliedAutoPushIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    activeTabRef.current = activeTab;
    automationViewRef.current = automationView;
    automationDraftRef.current = automationDraft;
    savedAutomationsRef.current = savedAutomations;
    const cosOrFirst =
      workspaceAgents?.find((a) => a.systemRole === "chief_of_staff") ??
      workspaceAgents?.[0];
    defaultAgentIdRef.current = cosOrFirst?._id ?? "";
  });

  useEffect(() => {
    if (!highlightContactId && !highlightLabel) return;
    const t = window.setTimeout(() => {
      setHighlightContactId(null);
      setHighlightLabel(null);
    }, 7500);
    return () => window.clearTimeout(t);
  }, [highlightContactId, highlightLabel]);

  useEffect(() => {
    if (!wsId || ensuredWorkspaceRef.current === wsId) return;
    ensuredWorkspaceRef.current = wsId;
    void ensureDefaults({ workspaceId: wsId }).catch(() => {
      // Viewers or suspended workspaces may not be able to run ensureDefaults; queries handle fallback.
    });
  }, [wsId, ensureDefaults]);

  useEffect(() => {
    const roomKey = `${wsId}:${sectionMode}`;
    if (!wsId || ensuredRoomRef.current === roomKey) return;
    ensuredRoomRef.current = roomKey;
    const promise =
      sectionMode === "marketing"
        ? ensureMarketingRoom({ workspaceId: wsId })
        : ensureAppRoom({
            workspaceId: wsId,
            appSlug: "omni-growth",
            name: "Omni-Growth CRM",
          });
    void promise
      .then((id) => setAppRoomId(id))
      .catch(() => {
        ensuredRoomRef.current = null;
      });
  }, [wsId, sectionMode, ensureAppRoom, ensureMarketingRoom]);

  const room = useQuery(api.rooms.get, appRoomId ? { roomId: appRoomId } : "skip");
  const { threadId, selectThread: handleSelectThread } = useFreshRoomThread(appRoomId);

  const handleTabChange = useCallback(
    (next: string) => {
      const tab = parseTab(next);
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set("tab", tab);
          if (tab !== "inbox") {
            params.delete("contactId");
          }
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const handleOpenChat = useCallback(
    (contactId: Id<"crmContacts">) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set("tab", "inbox");
          params.set("contactId", contactId);
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const applyCrmDirective = useCallback(
    (directive: CrmFollowDirectiveItem) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set("tab", directive.tab);
          if (directive.tab === "inbox" && directive.contactId) {
            params.set("contactId", directive.contactId);
          } else if (directive.tab !== "inbox") {
            params.delete("contactId");
          }
          return params;
        },
        { replace: true },
      );

      if (directive.contactId) {
        setHighlightContactId(directive.contactId);
      }
      if (directive.highlightLabel) {
        setHighlightLabel(directive.highlightLabel);
      }
      if (directive.tab === "inbox") {
        setInboxCommand({
          id: directive.id,
          conversationId: directive.conversationId,
          contactId: directive.contactId,
          search: directive.search,
          draftReply: directive.draftReply,
        });
        if (directive.draftReply) {
          toast.success("AI placed an unsent draft reply in Inbox composer");
        }
      } else if (directive.tab === "contacts" && directive.search !== undefined) {
        setContactsSearch({ id: directive.id, query: directive.search });
      } else if (directive.tab === "broadcasts" && directive.broadcastDraft) {
        setBroadcastDraft({
          id: directive.id,
          ...directive.broadcastDraft,
        });
      } else if (directive.tab === "links" && directive.rotatorDesignDraft) {
        setRotatorDesignDraft({
          id: directive.id,
          ...directive.rotatorDesignDraft,
        });
        toast.success("AI updated the live widget preview — click Save when happy!");
      }
    },
    [setSearchParams],
  );

  const handlePendingCrmDirective = useCallback(
    (directive: CrmFollowDirectiveItem, messageId: Id<"roomMessages">) => {
      void markFollowDirectiveApplied({
        messageId,
        directiveId: directive.id,
      }).catch(() => {});

      if (followMeRef.current) {
        applyCrmDirective(directive);
      } else {
        toast.info("Follow-Me paused — click Focus in chat to jump to AI's target.");
      }
    },
    [markFollowDirectiveApplied, applyCrmDirective],
  );

  const applyAutomationPatchObject = useCallback(
    (rawPatch: Record<string, unknown>) => {
      const patch = rawPatch as CrmAutomationPatchPayload;
      const prevView = automationViewRef.current;
      const prevDraft = automationDraftRef.current;

      let baseDraft = prevDraft;
      if (
        patch.automationId &&
        (!baseDraft || baseDraft.automationId !== patch.automationId)
      ) {
        const matched = savedAutomationsRef.current?.find(
          (a) => a._id === patch.automationId,
        );
        if (matched) {
          baseDraft = docToAutomationDraft(matched);
        }
      }
      if (!baseDraft) {
        baseDraft = createBlankAutomationDraft(defaultAgentIdRef.current);
      }

      const nextDraft = applyAutomationPatchToDraft(baseDraft, patch);
      const isSaved = patch.action === "save" && Boolean(nextDraft.automationId);
      setAutomationDraft(nextDraft);
      setAutomationView("editor");
      setAutomationDirty(!isSaved);
      setAutomationAiNotice(
        patch.summary?.trim() ||
          (isSaved
            ? "Saved automation from Right-Pane Chat."
            : "AI updated your automation draft."),
      );

      if (activeTabRef.current !== "automations") {
        if (followMeRef.current) {
          setSearchParams(
            (prev) => {
              const params = new URLSearchParams(prev);
              params.set("tab", "automations");
              params.delete("contactId");
              return params;
            },
            { replace: true },
          );
        } else {
          toast.info("Automation draft updated in Automations tab");
        }
      }

      return () => {
        setAutomationDraft(prevDraft);
        setAutomationView(prevView);
        setAutomationDirty(Boolean(prevDraft));
      };
    },
    [setSearchParams],
  );

  // Register "crm-automations" build target whenever FormsTab isn't active
  useEffect(() => {
    if (!bridge || !wsId || activeTab === "forms") return;
    return bridge.registerBuildTarget({
      id: `crm-automations-${wsId}`,
      tab: "crm-automations",
      label: "CRM Automations",
      applyPatch: applyAutomationPatchObject,
    });
  }, [bridge, wsId, activeTab, applyAutomationPatchObject]);

  // Fallback handler when another tab (e.g. FormsTab) owns the active buildTarget
  const handleExternalBuildPatch = useCallback(
    (payload: { pushId: string; patchJson: string; targetTab?: string }): boolean => {
      if (payload.targetTab !== "crm-automations") return false;
      if (appliedAutoPushIdsRef.current.has(payload.pushId)) return false;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(payload.patchJson) as Record<string, unknown>;
      } catch {
        return false;
      }
      appliedAutoPushIdsRef.current.add(payload.pushId);
      const undo = applyAutomationPatchObject(parsed);
      toast.success("Updated CRM Automations (unsaved draft)", {
        action: {
          label: "Undo",
          onClick: () => undo(),
        },
      });
      return true;
    },
    [applyAutomationPatchObject],
  );

  const handleStartAutomationInChat = useCallback(
    (opts?: {
      prompt?: string;
      startNewChat?: boolean;
      openEditor?: boolean;
    }) => {
      if (opts?.openEditor) {
        if (!automationDraftRef.current) {
          setAutomationDraft(
            createBlankAutomationDraft(defaultAgentIdRef.current),
          );
        }
        setAutomationView("editor");
      }
      if (isMobileOrTablet) {
        setMobileChatOpen(true);
      } else {
        rightPane?.setOpen(true);
      }
      if (opts?.prompt) {
        setQueuedChatPrompt({
          id: `auto-prompt-${Date.now()}`,
          text: opts.prompt,
          startNewChat: opts.startNewChat,
        });
      } else {
        setFocusComposerSignal((n) => n + 1);
      }
    },
    [isMobileOrTablet, rightPane],
  );

  const crmPageContext = useMemo(() => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    const title = `Omni-Growth CRM · ${TAB_LABELS[activeTab]}`;
    if (activeTab === "automations" && automationStudioContext) {
      return {
        title,
        url,
        text: automationStudioContext,
      };
    }
    if (activeTab === "links" && linkStudioContext) {
      return {
        title,
        url,
        text: linkStudioContext,
      };
    }
    if (activeTab === "forms" && formStudioContext) {
      return {
        title,
        url,
        text: formStudioContext,
      };
    }
    if (activeTab === "inbox" && inboxContext) {
      return {
        title,
        url,
        text: inboxContext,
      };
    }
    return {
      title,
      url,
      text: `Currently viewing Omni-Growth CRM -> ${TAB_LABELS[activeTab]} tab. Follow-Me Mode is ${followMeEnabled ? "ON" : "PAUSED"}.`,
    };
  }, [
    activeTab,
    automationStudioContext,
    linkStudioContext,
    formStudioContext,
    inboxContext,
    followMeEnabled,
  ]);

  const chatPanel =
    appRoomId && room ? (
      <ProjectChatPanel
        workspaceId={wsId}
        roomId={appRoomId}
        roomName={room.name}
        activeThreadId={threadId}
        onSelectThread={handleSelectThread}
        participants={room.participants}
        participantUserIds={room.participantUserIds}
        currentPresenter={room.currentPresenter}
        isArchived={room.status === "archived"}
        archiving={false}
        onToggleArchive={() => {}}
        isApp
        onPendingCrmDirective={handlePendingCrmDirective}
        onJumpToCrmDirective={applyCrmDirective}
        onExternalBuildPatch={handleExternalBuildPatch}
        queuedPrompt={queuedChatPrompt}
        onQueuedPromptConsumed={() => setQueuedChatPrompt(null)}
        focusComposerSignal={focusComposerSignal}
        pageContext={crmPageContext}
      />
    ) : (
      <div className="space-y-3 p-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          hideGlobalToggle={isMobileOrTablet}
          title={
            <span className="flex items-center gap-2">
              {sectionMode === "marketing" ? (
                <>
                  <Megaphone className="size-4 text-primary" />
                  <span>Marketing</span>
                  {workspace?.customerType && (
                    <Badge variant="outline" className="text-[10px] uppercase">
                      {workspace.customerType === "both" ? "B2B & B2C" : workspace.customerType}
                    </Badge>
                  )}
                </>
              ) : sectionMode === "sales_ops" ? (
                <>
                  <Briefcase className="size-4 text-primary" />
                  <span>Sales &amp; Operations</span>
                  <Badge variant="outline" className="text-[10px]">
                    {edition.label}
                  </Badge>
                </>
              ) : (
                <>
                  <TrendingUp className="size-4 text-primary" />
                  <span>Omni-Growth CRM</span>
                </>
              )}
            </span>
          }
        >
          {isMobileOrTablet && (
            <Sheet open={mobileChatOpen} onOpenChange={setMobileChatOpen}>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="cursor-pointer gap-1.5"
                >
                  <MessageSquare className="size-3.5" />
                  <span>Team Chat</span>
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
                <SheetTitle className="sr-only">Omni-Growth Team Chat</SheetTitle>
                <SheetDescription className="sr-only">
                  Collaborate with your AI team alongside the live CRM workspace.
                </SheetDescription>
                {chatPanel}
              </SheetContent>
            </Sheet>
          )}
        </TopBar>

        <Tabs
          value={
            allowedTabs.has(activeTab)
              ? activeTab
              : sectionMode === "marketing"
                ? "overview"
                : salesOpsVisibleTabs[0] ?? "inbox"
          }
          onValueChange={handleTabChange}
          className="flex min-h-0 flex-1 flex-col gap-0"
        >
          <div className="flex shrink-0 items-center justify-between border-b bg-background/80 px-4 py-2">
            <TabsList>
              {allowedTabs.has("overview") && (
                <TabsTrigger value="overview" className="cursor-pointer gap-1.5">
                  <LayoutDashboard className="size-3.5" />
                  <span>Overview</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("suite") && (
                <TabsTrigger value="suite" className="cursor-pointer gap-1.5">
                  <FolderKanban className="size-3.5" />
                  <span>Marketing Suite</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("inbox") && (
                <TabsTrigger value="inbox" className="cursor-pointer gap-1.5">
                  <MessageSquare className="size-3.5" />
                  <span>{getSalesOpsLabel("inbox")}</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("pipeline") && (
                <TabsTrigger value="pipeline" className="cursor-pointer gap-1.5">
                  <Kanban className="size-3.5" />
                  <span>{getSalesOpsLabel("pipeline")}</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("contacts") && (
                <TabsTrigger value="contacts" className="cursor-pointer gap-1.5">
                  <Users className="size-3.5" />
                  <span>{getSalesOpsLabel("contacts")}</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("links") && (
                <TabsTrigger value="links" className="cursor-pointer gap-1.5">
                  <Link2 className="size-3.5" />
                  <span>Links</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("forms") && (
                <TabsTrigger value="forms" className="cursor-pointer gap-1.5">
                  <FileText className="size-3.5" />
                  <span>Forms</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("bookings") && (
                <TabsTrigger value="bookings" className="cursor-pointer gap-1.5">
                  <CalendarCheck2 className="size-3.5" />
                  <span>{getSalesOpsLabel("bookings")}</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("broadcasts") && (
                <TabsTrigger value="broadcasts" className="cursor-pointer gap-1.5">
                  <Megaphone className="size-3.5" />
                  <span>Broadcasts &amp; ROI</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("automations") && (
                <TabsTrigger value="automations" className="cursor-pointer gap-1.5">
                  <Zap className="size-3.5" />
                  <span>{getSalesOpsLabel("automations")}</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("catalog") && (
                <TabsTrigger value="catalog" className="cursor-pointer gap-1.5">
                  <Package className="size-3.5" />
                  <span>{getSalesOpsLabel("catalog")}</span>
                </TabsTrigger>
              )}
              {allowedTabs.has("settings") && (
                <TabsTrigger value="settings" className="cursor-pointer gap-1.5">
                  <Settings className="size-3.5" />
                  <span>{getSalesOpsLabel("settings" as SalesOpsTabKey)}</span>
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          <TabsContent value="overview" className="mt-0 min-h-0 flex-1 overflow-hidden">
            <MarketingOverviewTab
              workspaceId={wsId}
              onRunDiagnostic={() => {
                if (isMobileOrTablet) setMobileChatOpen(true);
                else rightPane?.setOpen(true);
                setQueuedChatPrompt({
                  id: `diag-${Date.now()}`,
                  text: "Run a Marketing Diagnostic for this workspace. Review what we already have in Company Brain and Marketing Brain, identify gaps across Positioning, ICP, Core Offer, and Channels, and propose our priority deliverables.",
                });
                setFocusComposerSignal((n) => n + 1);
              }}
              onStartCampaignPrompt={() => {
                if (isMobileOrTablet) setMobileChatOpen(true);
                else rightPane?.setOpen(true);
                setQueuedChatPrompt({
                  id: `camp-${Date.now()}`,
                  text: "Let's start a new marketing campaign! Ask me for the campaign goal and offer, then create the campaign folder and suggest deliverables.",
                });
                setFocusComposerSignal((n) => n + 1);
              }}
              onOpenSuite={(opts) => {
                if (opts) {
                  setSuiteSelection({ seq: Date.now(), ...opts });
                }
                handleTabChange("suite");
              }}
            />
          </TabsContent>

          <TabsContent value="suite" className="mt-0 min-h-0 flex-1 overflow-hidden">
            <MarketingSuiteTab
              workspaceId={wsId}
              initialSelection={suiteSelection}
              onQuoteToStrategist={(quoteText) => {
                if (isMobileOrTablet) setMobileChatOpen(true);
                else rightPane?.setOpen(true);
                setQueuedChatPrompt({
                  id: `quote-${Date.now()}`,
                  text: quoteText,
                });
                setFocusComposerSignal((n) => n + 1);
              }}
            />
          </TabsContent>

          <TabsContent value="inbox" className="mt-0 min-h-0 flex-1 overflow-hidden">
            <InboxTab
              workspaceId={wsId}
              initialContactId={selectedContactId}
              copilotCommand={inboxCommand}
              onContextChange={setInboxContext}
            />
          </TabsContent>

          <TabsContent value="pipeline" className="mt-0 min-h-0 flex-1 overflow-hidden">
            <PipelineTab
              workspaceId={wsId}
              onOpenChat={handleOpenChat}
              highlightContactId={highlightContactId}
            />
          </TabsContent>

          <TabsContent value="contacts" className="mt-0 min-h-0 flex-1 overflow-hidden">
            <ContactsTab
              workspaceId={wsId}
              onOpenChat={handleOpenChat}
              highlightContactId={highlightContactId}
              copilotSearch={contactsSearch}
            />
          </TabsContent>

          <TabsContent value="links" className="mt-0 min-h-0 flex-1 overflow-auto">
            <LinksTab
              workspaceId={wsId}
              highlightLabel={highlightLabel}
              copilotDesignDraft={rotatorDesignDraft}
              onStudioContextChange={setLinkStudioContext}
              onFocusCopilot={() => {
                if (isMobileOrTablet) {
                  setMobileChatOpen(true);
                } else {
                  rightPane?.setOpen(true);
                }
                setFocusComposerSignal((n) => n + 1);
              }}
            />
          </TabsContent>

          <TabsContent value="forms" className="mt-0 min-h-0 flex-1 overflow-hidden">
            <FormsTab
              workspaceId={wsId}
              onStudioContextChange={setFormStudioContext}
            />
          </TabsContent>

          <TabsContent value="bookings" className="mt-0 min-h-0 flex-1 overflow-hidden">
            <BookingsTab workspaceId={wsId} />
          </TabsContent>

          <TabsContent value="broadcasts" className="mt-0 min-h-0 flex-1 overflow-auto">
            <BroadcastsTab
              workspaceId={wsId}
              copilotDraft={broadcastDraft}
              highlightLabel={highlightLabel}
            />
          </TabsContent>

          <TabsContent value="automations" className="mt-0 min-h-0 flex-1 overflow-auto">
            <AutomationsTab
              workspaceId={wsId}
              view={automationView}
              onViewChange={setAutomationView}
              draft={automationDraft}
              onDraftChange={setAutomationDraft}
              dirty={automationDirty}
              onDirtyChange={setAutomationDirty}
              aiNotice={automationAiNotice}
              onAiNoticeChange={setAutomationAiNotice}
              onStartInChat={handleStartAutomationInChat}
              onStudioContextChange={setAutomationStudioContext}
            />
          </TabsContent>

          <TabsContent value="catalog" className="mt-0 min-h-0 flex-1 overflow-hidden">
            <CatalogTab workspaceId={wsId} />
          </TabsContent>

          <TabsContent value="settings" className="mt-0 min-h-0 flex-1 overflow-auto">
            <SettingsTab workspaceId={wsId} />
          </TabsContent>
        </Tabs>
      </div>

      {!isMobileOrTablet && rightPane?.open !== false && (
        <ResizableRightPane ariaLabel="CRM Team Chat">
          {chatPanel}
        </ResizableRightPane>
      )}
    </div>
  );
}
