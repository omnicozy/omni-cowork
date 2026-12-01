import { Navigate, useParams } from "react-router-dom";
import { Hourglass } from "lucide-react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { ALL_SECTIONS } from "@/lib/company-nav.ts";
import TopBar from "../_components/top-bar.tsx";
import TeamDirectory from "./_components/team-directory.tsx";
import OrgChart from "./_components/org-chart.tsx";
import SopList from "./_components/sop-list.tsx";
import RuleList from "./_components/rule-list.tsx";
import ValueList from "./_components/value-list.tsx";
import KnowledgePage from "./_components/knowledge/knowledge-page.tsx";
import GovernancePage from "./_components/governance/governance-page.tsx";
import MembersPage from "./_components/members-page.tsx";
import WorkspaceSettingsPage from "./_components/workspace-settings-page.tsx";

export default function CompanySectionPage({ slug }: { slug: string }) {
  const { workspaceId } = useParams();
  const section = ALL_SECTIONS.find((s) => s.slug === slug);
  if (!section) return <Navigate replace to={`/w/${workspaceId}`} />;
  if (slug === "knowledge") return <KnowledgePage />;
  if (slug === "governance") return <GovernancePage />;
  if (slug === "members") return <MembersPage />;
  if (slug === "settings") return <WorkspaceSettingsPage />;
  if (slug === "team") return <TeamDirectory />;
  if (slug === "org-chart") return <OrgChart />;
  if (slug === "sops") return <SopList />;
  if (slug === "rules") return <RuleList />;
  if (slug === "values") return <ValueList />;
  return (
    <div className="flex h-full flex-col">
      <TopBar title={section.label} />
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">{section.label}</h1>
          <p className="pt-1 pb-8 text-sm text-muted-foreground">{section.description}</p>
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Hourglass />
              </EmptyMedia>
              <EmptyTitle>Coming soon</EmptyTitle>
              <EmptyDescription>This section arrives in a future milestone.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      </div>
    </div>
  );
}
