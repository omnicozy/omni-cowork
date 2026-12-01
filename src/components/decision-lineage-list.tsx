import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";

export type LineageEntry = {
  _id: string;
  action: string;
  outcome: "allowed" | "blocked" | "error" | string;
  actorName: string;
  agentName?: string;
  summary: string;
  resultNote?: string;
  createdAt: string;
};

export const LINEAGE_ACTION_LABELS: Record<string, string> = {
  sop_lookup: "SOP Lookup",
  knowledge_search: "Knowledge Search",
  project_doc_search: "Project Docs",
  project_memory: "Project Memory",
  user_memory: "User Memory",
  agent_memory: "Agent Memory",
  run_competency_check: "Accuracy Check",
  assistant_apply_proposal: "Assistant Proposal",
  canvas_update: "Canvas Update",
  canvas_create: "Canvas Create",
  apply_company_template: "Company Template",
};

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

type Props = {
  entries: LineageEntry[];
  showAgentFilter?: boolean;
  exportPrefix?: string;
};

export default function DecisionLineageList({
  entries,
  showAgentFilter = true,
  exportPrefix = "decision-lineage",
}: Props) {
  const [search, setSearch] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<string>("all");
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [agentFilter, setAgentFilter] = useState<string>("all");

  const { actionOptions, agentOptions, counts } = useMemo(() => {
    const actions = Array.from(new Set(entries.map((e) => e.action))).sort();
    const agents = Array.from(
      new Set(entries.map((e) => e.agentName).filter((x): x is string => Boolean(x))),
    ).sort();
    return {
      actionOptions: actions,
      agentOptions: agents,
      counts: {
        total: entries.length,
        allowed: entries.filter((e) => e.outcome === "allowed").length,
        blocked: entries.filter((e) => e.outcome === "blocked").length,
      },
    };
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (outcomeFilter !== "all" && e.outcome !== outcomeFilter) return false;
      if (actionFilter !== "all" && e.action !== actionFilter) return false;
      if (showAgentFilter && agentFilter !== "all" && (e.agentName ?? "") !== agentFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        e.summary,
        e.resultNote ?? "",
        e.actorName,
        e.agentName ?? "",
        e.action,
        LINEAGE_ACTION_LABELS[e.action] ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [entries, search, outcomeFilter, actionFilter, agentFilter, showAgentFilter]);

  const hasFilters =
    search.trim() !== "" ||
    outcomeFilter !== "all" ||
    actionFilter !== "all" ||
    (showAgentFilter && agentFilter !== "all");

  const handleExportCsv = () => {
    const escape = (val: string) => `"${val.replaceAll('"', '""')}"`;
    const header = ["Timestamp", "Action", "Outcome", "Actor", "Agent", "Summary", "Result Note"];
    const rows = filtered.map((e) => [
      e.createdAt,
      LINEAGE_ACTION_LABELS[e.action] ?? e.action,
      e.outcome,
      e.actorName,
      e.agentName ?? "",
      e.summary,
      e.resultNote ?? "",
    ]);
    const csv = [header, ...rows].map((r) => r.map(escape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportPrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setOutcomeFilter("all")}
            className={`cursor-pointer font-medium ${outcomeFilter === "all" ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            All ({counts.total})
          </button>
          <button
            type="button"
            onClick={() => setOutcomeFilter("allowed")}
            className={`cursor-pointer font-medium ${outcomeFilter === "allowed" ? "text-emerald-500" : "text-muted-foreground hover:text-foreground"}`}
          >
            Allowed ({counts.allowed})
          </button>
          <button
            type="button"
            onClick={() => setOutcomeFilter("blocked")}
            className={`cursor-pointer font-medium ${outcomeFilter === "blocked" ? "text-destructive" : "text-muted-foreground hover:text-foreground"}`}
          >
            Blocked ({counts.blocked})
          </button>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={filtered.length === 0}
          onClick={handleExportCsv}
          className="h-7 cursor-pointer gap-1.5 text-xs"
        >
          <Download className="size-3.5" /> Export CSV
        </Button>
      </div>

      <div className={`grid gap-2 ${showAgentFilter ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search query, person, action, or note..."
            className="h-8 pl-8 text-xs"
          />
        </div>
        <Select value={actionFilter} onValueChange={setActionFilter}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder="All actions" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All actions</SelectItem>
            {actionOptions.map((act) => (
              <SelectItem key={act} value={act}>
                {LINEAGE_ACTION_LABELS[act] ?? act}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {showAgentFilter && (
          <Select value={agentFilter} onValueChange={setAgentFilter}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="All agents" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All agents</SelectItem>
              {agentOptions.map((ag) => (
                <SelectItem key={ag} value={ag}>
                  {ag}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="space-y-2 rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
          <p>No matching audit entries found.</p>
          {hasFilters && (
            <Button
              type="button"
              size="sm"
              variant="link"
              onClick={() => {
                setSearch("");
                setOutcomeFilter("all");
                setActionFilter("all");
                setAgentFilter("all");
              }}
              className="h-auto cursor-pointer p-0 text-xs"
            >
              Clear all filters
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((entry) => (
            <div key={entry._id} className="space-y-1.5 rounded-lg border bg-card p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="text-[10px]">
                    {LINEAGE_ACTION_LABELS[entry.action] ?? entry.action}
                  </Badge>
                  <Badge
                    variant={entry.outcome === "allowed" ? "secondary" : "destructive"}
                    className="text-[10px]"
                  >
                    {entry.outcome === "allowed"
                      ? "Allowed"
                      : entry.outcome === "blocked"
                        ? "Blocked"
                        : "Review"}
                  </Badge>
                  <span className="font-medium">{entry.actorName}</span>
                  {showAgentFilter && entry.agentName && (
                    <span className="text-muted-foreground">via {entry.agentName}</span>
                  )}
                </div>
                <span className="text-[11px] text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
              </div>
              <p className="leading-relaxed text-foreground">{entry.summary}</p>
              {entry.resultNote && (
                <p className="text-[11px] text-muted-foreground">{entry.resultNote}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
