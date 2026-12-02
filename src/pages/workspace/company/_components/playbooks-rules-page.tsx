import { useSearchParams } from "react-router-dom";
import { FileText, ShieldAlert } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import TopBar from "../../_components/top-bar.tsx";
import SopList from "./sop-list.tsx";
import RuleList from "./rule-list.tsx";

export default function PlaybooksRulesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") === "rules" ? "rules" : "sops";

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Playbooks & Rules" />
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">
            Playbooks & Rules
          </h1>
          <p className="pt-1 pb-6 text-sm text-muted-foreground">
            Standard operating procedures, brand voice, and safety boundaries synced into your agents.
          </p>
          <Tabs
            value={activeTab}
            onValueChange={(next) =>
              setSearchParams(next === "rules" ? { tab: "rules" } : {}, { replace: true })
            }
          >
            <TabsList>
              <TabsTrigger value="sops" className="cursor-pointer gap-1.5">
                <FileText className="size-3.5" />
                Playbooks &amp; SOPs
              </TabsTrigger>
              <TabsTrigger value="rules" className="cursor-pointer gap-1.5">
                <ShieldAlert className="size-3.5" />
                Rules &amp; Guardrails
              </TabsTrigger>
            </TabsList>
            <TabsContent value="sops" className="pt-4">
              <SopList embedded />
            </TabsContent>
            <TabsContent value="rules" className="pt-4">
              <RuleList embedded />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
