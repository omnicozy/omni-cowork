import { useState } from "react";
import { useParams } from "react-router-dom";
import { Compass } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import DiscoveryDialog from "../../../_components/discovery-dialog.tsx";
import TopBar from "../../../_components/top-bar.tsx";
import DocumentsTab from "./documents-tab.tsx";
import MemoryTab from "./memory-tab.tsx";
import OntologyGraphTab from "./ontology-graph-tab.tsx";
import FrameworksTab from "./frameworks-tab.tsx";

export default function KnowledgePage() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const [discoveryOpen, setDiscoveryOpen] = useState(false);

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Knowledge & Memory">
        <Button
          size="sm"
          variant="outline"
          onClick={() => setDiscoveryOpen(true)}
          className="cursor-pointer gap-1.5"
        >
          <Compass className="size-3.5 text-primary" />
          <span className="hidden sm:inline">Guided Company Discovery</span>
          <span className="sm:hidden">Discovery</span>
        </Button>
      </TopBar>
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
          <p className="text-xs font-medium uppercase tracking-widest text-primary">Workspace configuration</p>
          <h1 className="pt-1 font-serif text-3xl font-semibold tracking-tight">Knowledge & Memory</h1>
          <p className="pt-1 pb-6 text-sm text-muted-foreground">
            What your agents can look up, and what they remember between conversations. Applies to every agent in this
            workspace.
          </p>
          <Tabs defaultValue="documents">
            <TabsList>
              <TabsTrigger value="documents" className="cursor-pointer">
                Documents
              </TabsTrigger>
              <TabsTrigger value="memory" className="cursor-pointer">
                Memory
              </TabsTrigger>
              <TabsTrigger value="graph" className="cursor-pointer">
                Ontology &amp; Graph
              </TabsTrigger>
              <TabsTrigger value="frameworks" className="cursor-pointer">
                Frameworks
              </TabsTrigger>
            </TabsList>
            <TabsContent value="documents" className="pt-4">
              <DocumentsTab workspaceId={wsId} />
            </TabsContent>
            <TabsContent value="memory" className="pt-4">
              <MemoryTab workspaceId={wsId} />
            </TabsContent>
            <TabsContent value="graph" className="pt-4">
              <OntologyGraphTab workspaceId={wsId} />
            </TabsContent>
            <TabsContent value="frameworks" className="pt-4">
              <FrameworksTab />
            </TabsContent>
          </Tabs>
        </div>
      </div>
      <DiscoveryDialog
        workspaceId={wsId}
        mode="company"
        open={discoveryOpen}
        onOpenChange={setDiscoveryOpen}
      />
    </div>
  );
}
