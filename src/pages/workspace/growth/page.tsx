import { useEffect, useRef } from "react";
import { useMutation } from "convex/react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  FileText,
  Kanban,
  Link2,
  Megaphone,
  MessageSquare,
  Settings,
  TrendingUp,
  Users,
} from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import TopBar from "../_components/top-bar.tsx";
import InboxTab from "./_components/inbox-tab.tsx";
import PipelineTab from "./_components/pipeline-tab.tsx";
import ContactsTab from "./_components/contacts-tab.tsx";
import LinksTab from "./_components/links-tab.tsx";
import FormsTab from "./_components/forms-tab.tsx";
import BroadcastsTab from "./_components/broadcasts-tab.tsx";
import SettingsTab from "./_components/settings-tab.tsx";

type GrowthTab =
  | "inbox"
  | "pipeline"
  | "contacts"
  | "links"
  | "forms"
  | "broadcasts"
  | "settings";

const VALID_TABS = new Set<GrowthTab>([
  "inbox",
  "pipeline",
  "contacts",
  "links",
  "forms",
  "broadcasts",
  "settings",
]);

function parseTab(raw: string | null): GrowthTab {
  if (raw && VALID_TABS.has(raw as GrowthTab)) {
    return raw as GrowthTab;
  }
  return "inbox";
}

export default function GrowthCrmPage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const [searchParams, setSearchParams] = useSearchParams();
  const ensureDefaults = useMutation(api.crm.ensureDefaults);
  const ensuredWorkspaceRef = useRef<string | null>(null);

  const activeTab = parseTab(searchParams.get("tab"));
  const selectedContactId = searchParams.get("contactId") as Id<"crmContacts"> | null;

  useEffect(() => {
    if (!wsId || ensuredWorkspaceRef.current === wsId) return;
    ensuredWorkspaceRef.current = wsId;
    void ensureDefaults({ workspaceId: wsId }).catch(() => {
      // Viewers or suspended workspaces may not be able to run ensureDefaults; queries handle fallback.
    });
  }, [wsId, ensureDefaults]);

  const handleTabChange = (next: string) => {
    const tab = parseTab(next);
    const params = new URLSearchParams(searchParams);
    params.set("tab", tab);
    if (tab !== "inbox") {
      params.delete("contactId");
    }
    setSearchParams(params, { replace: true });
  };

  const handleOpenChat = (contactId: Id<"crmContacts">) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", "inbox");
    params.set("contactId", contactId);
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TopBar
        title={
          <span className="flex items-center gap-2">
            <TrendingUp className="size-4 text-primary" />
            <span>Omni-Growth CRM</span>
          </span>
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <div className="flex shrink-0 items-center justify-between border-b bg-background/80 px-4 py-2">
          <TabsList>
            <TabsTrigger value="inbox" className="cursor-pointer gap-1.5">
              <MessageSquare className="size-3.5" />
              <span>Inbox</span>
            </TabsTrigger>
            <TabsTrigger value="pipeline" className="cursor-pointer gap-1.5">
              <Kanban className="size-3.5" />
              <span>Pipeline</span>
            </TabsTrigger>
            <TabsTrigger value="contacts" className="cursor-pointer gap-1.5">
              <Users className="size-3.5" />
              <span>Contacts</span>
            </TabsTrigger>
            <TabsTrigger value="links" className="cursor-pointer gap-1.5">
              <Link2 className="size-3.5" />
              <span>Links</span>
            </TabsTrigger>
            <TabsTrigger value="forms" className="cursor-pointer gap-1.5">
              <FileText className="size-3.5" />
              <span>Forms</span>
            </TabsTrigger>
            <TabsTrigger value="broadcasts" className="cursor-pointer gap-1.5">
              <Megaphone className="size-3.5" />
              <span>Broadcasts</span>
            </TabsTrigger>
            <TabsTrigger value="settings" className="cursor-pointer gap-1.5">
              <Settings className="size-3.5" />
              <span>Settings</span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="inbox" className="mt-0 min-h-0 flex-1 overflow-hidden">
          <InboxTab workspaceId={wsId} initialContactId={selectedContactId} />
        </TabsContent>

        <TabsContent value="pipeline" className="mt-0 min-h-0 flex-1 overflow-hidden">
          <PipelineTab workspaceId={wsId} onOpenChat={handleOpenChat} />
        </TabsContent>

        <TabsContent value="contacts" className="mt-0 min-h-0 flex-1 overflow-hidden">
          <ContactsTab workspaceId={wsId} onOpenChat={handleOpenChat} />
        </TabsContent>

        <TabsContent value="links" className="mt-0 min-h-0 flex-1 overflow-auto">
          <LinksTab workspaceId={wsId} />
        </TabsContent>

        <TabsContent value="forms" className="mt-0 min-h-0 flex-1 overflow-auto">
          <FormsTab workspaceId={wsId} />
        </TabsContent>

        <TabsContent value="broadcasts" className="mt-0 min-h-0 flex-1 overflow-auto">
          <BroadcastsTab workspaceId={wsId} />
        </TabsContent>

        <TabsContent value="settings" className="mt-0 min-h-0 flex-1 overflow-auto">
          <SettingsTab workspaceId={wsId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
