import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { History } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import DecisionLineageList from "@/components/decision-lineage-list.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";

export default function HistorySection() {
  const { agent } = useAgentDraft();
  const entries = useQuery(api.governance.listLineage, {
    workspaceId: agent.workspaceId,
    agentId: agent._id,
  });

  if (entries === undefined) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          Live audit trail of SOP lookups, memory updates, and accuracy checks by {agent.name}.
        </p>
        <Link
          to={`/w/${agent.workspaceId}/governance`}
          className="shrink-0 text-xs font-medium text-primary hover:underline"
        >
          Company governance
        </Link>
      </div>

      {entries.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <History />
            </EmptyMedia>
            <EmptyTitle>No activity recorded yet</EmptyTitle>
            <EmptyDescription>
              Entries appear automatically when {agent.name} looks up SOPs, searches docs, updates memory, or runs accuracy checks.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Link
              to={`/w/${agent.workspaceId}/governance`}
              className="text-xs font-medium text-primary hover:underline"
            >
              Open Company Governance &amp; Checks
            </Link>
          </EmptyContent>
        </Empty>
      ) : (
        <DecisionLineageList
          entries={entries}
          showAgentFilter={false}
          exportPrefix={`${agent.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-history`}
        />
      )}
    </div>
  );
}
