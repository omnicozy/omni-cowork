import { Navigate, useParams } from "react-router-dom";
import { Hourglass } from "lucide-react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { ALL_SECTIONS } from "@/lib/company-nav.ts";
import TopBar from "../_components/top-bar.tsx";
import PlaybooksRulesPage from "./_components/playbooks-rules-page.tsx";
import KnowledgePage from "./_components/knowledge/knowledge-page.tsx";
import GovernancePage from "./_components/governance/governance-page.tsx";
import MembersPage from "./_components/members-page.tsx";
import WorkspaceSettingsPage from "./_components/workspace-settings-page.tsx";
import BillingPage from "./_components/billing/billing-page.tsx";
import GrowthCrmPage from "../growth/page.tsx";

export default function CompanySectionPage({ slug }: { slug: string }) {
  const { workspaceId } = useParams();
  const section = ALL_SECTIONS.find((s) => s.slug === slug);
  if (!section) return <Navigate replace to={`/w/${workspaceId}`} />;
  if (slug === "marketing") return <GrowthCrmPage sectionMode="marketing" />;
  if (slug === "sales-ops") return <GrowthCrmPage sectionMode="sales_ops" />;
  if (slug === "omni-growth") return <GrowthCrmPage sectionMode="all" />;
  if (slug === "omni-erp") return <Navigate replace to={`/w/${workspaceId}/back-office`} />;
  if (slug === "knowledge") return <KnowledgePage />;
  if (slug === "governance") return <GovernancePage />;
  if (slug === "members") return <MembersPage />;
  if (slug === "settings") return <WorkspaceSettingsPage />;
  if (slug === "billing") return <BillingPage />;
  if (slug === "sops") return <PlaybooksRulesPage />;
  const SectionIcon = section.icon ?? Hourglass;
  return (
    <div className="flex h-full flex-col">
      <TopBar title={section.label} />
      <div className="flex flex-1 items-center justify-center overflow-auto p-6">
        <div className="mx-auto max-w-md text-center">
          <Empty className="border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SectionIcon />
              </EmptyMedia>
              <EmptyTitle>{section.label} · Coming soon</EmptyTitle>
              <EmptyDescription>{section.description}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      </div>
    </div>
  );
}
