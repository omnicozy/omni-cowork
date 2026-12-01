import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Archive, Building2, Bot, Brain, FolderKanban, FileText, Network, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { GraphNode } from "@/convex/ontology.ts";
import { MEMORY_KIND_LABELS, type MemoryKind } from "@/convex/lib/project_context.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

const NODE_STYLE: Record<
  GraphNode["type"],
  { fill: string; stroke: string; badge: string; label: string }
> = {
  company: { fill: "#2563eb", stroke: "#60a5fa", badge: "Company", label: "Company" },
  project: { fill: "#7c3aed", stroke: "#a78bfa", badge: "Project / Client", label: "Project" },
  agent: { fill: "#059669", stroke: "#34d399", badge: "Agent", label: "Agent" },
  contact: { fill: "#d97706", stroke: "#fbbf24", badge: "Contact", label: "Contact" },
  memory: { fill: "#0284c7", stroke: "#38bdf8", badge: "Memory", label: "Memory" },
  sop: { fill: "#475569", stroke: "#94a3b8", badge: "SOP", label: "SOP" },
};

type PositionedNode = GraphNode & { x: number; y: number };

function layoutGraph(nodes: GraphNode[]): { positioned: PositionedNode[]; width: number; height: number } {
  const width = 820;
  const height = 460;
  const cx = width / 2;
  const cy = height / 2;

  const company = nodes.filter((n) => n.type === "company");
  const inner = nodes.filter((n) => n.type === "project" || n.type === "agent" || n.type === "sop");
  const outer = nodes.filter((n) => n.type === "memory" || n.type === "contact");

  const positioned: PositionedNode[] = [];

  for (const n of company) {
    positioned.push({ ...n, x: cx, y: cy });
  }

  inner.forEach((n, idx) => {
    const angle = (idx / Math.max(1, inner.length)) * Math.PI * 2 - Math.PI / 2;
    positioned.push({
      ...n,
      x: cx + Math.cos(angle) * 145,
      y: cy + Math.sin(angle) * 115,
    });
  });

  outer.forEach((n, idx) => {
    const angle = (idx / Math.max(1, outer.length)) * Math.PI * 2 - Math.PI / 4;
    positioned.push({
      ...n,
      x: cx + Math.cos(angle) * 290,
      y: cy + Math.sin(angle) * 185,
    });
  });

  return { positioned, width, height };
}

function NodeIcon({ type }: { type: GraphNode["type"] }) {
  if (type === "company") return <Building2 className="size-4" />;
  if (type === "project") return <FolderKanban className="size-4" />;
  if (type === "agent") return <Bot className="size-4" />;
  if (type === "contact") return <User className="size-4" />;
  if (type === "sop") return <FileText className="size-4" />;
  return <Brain className="size-4" />;
}

export default function OntologyGraphTab({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [includeSuperseded, setIncludeSuperseded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const graph = useQuery(api.ontology.getKnowledgeGraph, {
    workspaceId,
    projectId: projectFilter !== "all" ? (projectFilter as Id<"rooms">) : undefined,
    kind: kindFilter !== "all" ? (kindFilter as MemoryKind) : undefined,
    includeSuperseded,
  });
  const supersedeOrDelete = useMutation(api.ontology.supersedeOrDeleteNode);

  const { positioned, posMap, width, height } = useMemo(() => {
    const nodes = graph?.nodes ?? [];
    const layout = layoutGraph(nodes);
    const map = new Map(layout.positioned.map((n) => [n.id, n]));
    return { ...layout, posMap: map };
  }, [graph?.nodes]);

  const selected = useMemo(
    () => positioned.find((n) => n.id === selectedId) ?? null,
    [positioned, selectedId],
  );

  const handleNodeAction = async (mode: "supersede" | "delete") => {
    if (!selected?.rawTable || !selected.rawId) return;
    setBusy(true);
    try {
      await supersedeOrDelete({
        workspaceId,
        rawTable: selected.rawTable,
        rawId: selected.rawId,
        mode,
      });
      toast.success(mode === "supersede" ? "Marked memory as superseded" : "Removed from graph");
      setSelectedId(null);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not update node"));
    } finally {
      setBusy(false);
    }
  };

  if (graph === undefined) {
    return <Skeleton className="h-[480px] w-full rounded-xl" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <SelectTrigger className="h-8 w-44 text-xs" aria-label="Filter by client or project">
              <SelectValue placeholder="All scopes" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All scopes (Workspace)</SelectItem>
              {graph.projects.map((p) => (
                <SelectItem key={p._id} value={p._id}>
                  {p.clientName ? `${p.name} (${p.clientName})` : p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={kindFilter} onValueChange={setKindFilter}>
            <SelectTrigger className="h-8 w-40 text-xs" aria-label="Filter by memory type">
              <SelectValue placeholder="All memory types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All memory types</SelectItem>
              {(Object.keys(MEMORY_KIND_LABELS) as MemoryKind[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {MEMORY_KIND_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2">
          <Switch
            id="show-superseded"
            checked={includeSuperseded}
            onCheckedChange={setIncludeSuperseded}
          />
          <Label htmlFor="show-superseded" className="cursor-pointer text-xs text-muted-foreground">
            Show superseded
          </Label>
        </div>
      </div>

      <div className="grid gap-4">
        <div className="relative min-w-0 overflow-hidden rounded-xl border bg-card/60">
          <div className="flex items-center justify-between border-b px-3 py-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Network className="size-3.5 text-primary" />
              {positioned.length} entities &middot; {graph.edges.length} links
            </span>
            <span>Click any node to inspect</span>
          </div>

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-[420px] w-full select-none"
            role="img"
            aria-label="Visual Knowledge Graph"
          >
            {graph.edges.map((e) => {
              const from = posMap.get(e.from);
              const to = posMap.get(e.to);
              if (!from || !to) return null;
              const active = selectedId === e.from || selectedId === e.to;
              return (
                <g key={e.id}>
                  <line
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={active ? "#60a5fa" : "currentColor"}
                    strokeOpacity={active ? 0.85 : 0.18}
                    strokeWidth={active ? 2 : 1}
                  />
                </g>
              );
            })}

            {positioned.map((n) => {
              const style = NODE_STYLE[n.type];
              const isSelected = selectedId === n.id;
              const radius = n.type === "company" ? 22 : n.type === "project" || n.type === "agent" ? 16 : 11;
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x}, ${n.y})`}
                  onClick={() => setSelectedId(n.id)}
                  className="cursor-pointer"
                >
                  <circle
                    r={radius + (isSelected ? 4 : 0)}
                    fill={style.fill}
                    fillOpacity={n.supersededAt ? 0.35 : 0.92}
                    stroke={isSelected ? "#ffffff" : style.stroke}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                  />
                  <text
                    y={radius + 13}
                    textAnchor="middle"
                    className="fill-foreground text-[10px] font-medium"
                  >
                    {n.label.length > 20 ? `${n.label.slice(0, 19)}…` : n.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <aside className="flex flex-col justify-between rounded-xl border bg-card p-4">
          {selected ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-md bg-primary/15 text-primary">
                  <NodeIcon type={selected.type} />
                </span>
                <div className="min-w-0 flex-1">
                  <Badge variant="secondary" className="text-[10px]">
                    {NODE_STYLE[selected.type].badge}
                  </Badge>
                </div>
              </div>
              <p className="text-sm font-medium leading-snug">{selected.label}</p>
              {selected.subtitle && (
                <p className="text-xs text-muted-foreground">{selected.subtitle}</p>
              )}
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="outline" className="text-[10px] capitalize">
                  Scope: {selected.scope}
                </Badge>
                {selected.memoryKind && (
                  <Badge variant="outline" className="text-[10px]">
                    {MEMORY_KIND_LABELS[selected.memoryKind]}
                  </Badge>
                )}
                {selected.supersededAt && (
                  <Badge variant="destructive" className="text-[10px]">
                    Superseded
                  </Badge>
                )}
              </div>

              {selected.rawTable && selected.rawId && (
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  {(selected.rawTable === "projectMemories" ||
                    selected.rawTable === "userMemories" ||
                    selected.rawTable === "agentMemories") &&
                    !selected.supersededAt && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void handleNodeAction("supersede")}
                        className="h-7 cursor-pointer gap-1 text-xs"
                      >
                        <Archive className="size-3" /> Supersede
                      </Button>
                    )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void handleNodeAction("delete")}
                    className="h-7 cursor-pointer gap-1 text-xs text-destructive hover:text-destructive"
                  >
                    <Trash2 className="size-3" /> Delete
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2 text-xs text-muted-foreground">
              <p className="text-sm font-medium text-foreground">Ontology Inspector</p>
              <p>
                Click any node in the graph to inspect its scope, memory type, and relationships—or archive outdated facts.
              </p>
            </div>
          )}

          <div className="mt-4 space-y-1.5 border-t pt-3 text-[11px] text-muted-foreground">
            <p className="font-medium text-foreground">Legend</p>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(NODE_STYLE) as GraphNode["type"][]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: NODE_STYLE[k].fill }}
                  />
                  {NODE_STYLE[k].label}
                </span>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
