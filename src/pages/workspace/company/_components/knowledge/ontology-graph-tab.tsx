import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Archive, Building2, Bot, Brain, FolderKanban, FileText, Network, RotateCcw, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { GraphNode } from "@/convex/ontology.ts";
import { MEMORY_KIND_LABELS, type MemoryKind } from "@/convex/lib/project_context.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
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

type PositionedNode = GraphNode & {
  x: number;
  y: number;
  ring: "center" | "inner" | "outer";
  dimmed: boolean;
};

const GRAPH_WIDTH = 820;
const GRAPH_HEIGHT = 480;
const GRAPH_CX = GRAPH_WIDTH / 2;
const GRAPH_CY = GRAPH_HEIGHT / 2 - 10;

function computeTargets(
  nodes: GraphNode[],
  edges: { from: string; to: string }[],
  focusedId: string | null,
  phase: number,
): PositionedNode[] {
  const companyNode = nodes.find((n) => n.type === "company") ?? nodes[0] ?? null;
  const centerId = focusedId && nodes.some((n) => n.id === focusedId) ? focusedId : companyNode?.id ?? null;

  const neighborIds = new Set<string>();
  if (centerId) {
    for (const e of edges) {
      if (e.from === centerId) neighborIds.add(e.to);
      if (e.to === centerId) neighborIds.add(e.from);
    }
  }

  const isDefaultCenter = !focusedId || (companyNode && centerId === companyNode.id);

  const centerNodes = nodes.filter((n) => n.id === centerId);
  const innerNodes = isDefaultCenter
    ? nodes.filter((n) => n.id !== centerId && (n.type === "project" || n.type === "agent" || n.type === "sop"))
    : nodes.filter((n) => n.id !== centerId && neighborIds.has(n.id));
  const outerNodes = nodes.filter(
    (n) => n.id !== centerId && !innerNodes.some((inner) => inner.id === n.id),
  );

  const positioned: PositionedNode[] = [];

  for (const n of centerNodes) {
    positioned.push({ ...n, x: GRAPH_CX, y: GRAPH_CY, ring: "center", dimmed: false });
  }

  innerNodes.forEach((n, idx) => {
    const baseAngle = (idx / Math.max(1, innerNodes.length)) * Math.PI * 2 - Math.PI / 2;
    const angle = baseAngle + phase;
    positioned.push({
      ...n,
      x: GRAPH_CX + Math.cos(angle) * 155,
      y: GRAPH_CY + Math.sin(angle) * 114,
      ring: "inner",
      dimmed: false,
    });
  });

  outerNodes.forEach((n, idx) => {
    const baseAngle = (idx / Math.max(1, outerNodes.length)) * Math.PI * 2 - Math.PI / 4;
    const angle = baseAngle - phase * 0.55;
    const connected = isDefaultCenter || neighborIds.has(n.id);
    positioned.push({
      ...n,
      x: GRAPH_CX + Math.cos(angle) * 298,
      y: GRAPH_CY + Math.sin(angle) * 184,
      ring: "outer",
      dimmed: !connected,
    });
  });

  return positioned;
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
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [positioned, setPositioned] = useState<PositionedNode[]>([]);
  const [busy, setBusy] = useState(false);

  const smoothPosRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const hoveredRef = useRef(false);
  const orbitPhaseRef = useRef(0);

  useEffect(() => {
    hoveredRef.current = hoveredId !== null;
  }, [hoveredId]);

  const graph = useQuery(api.ontology.getKnowledgeGraph, {
    workspaceId,
    projectId: projectFilter !== "all" ? (projectFilter as Id<"rooms">) : undefined,
    kind: kindFilter !== "all" ? (kindFilter as MemoryKind) : undefined,
    includeSuperseded,
  });
  const supersedeOrDelete = useMutation(api.ontology.supersedeOrDeleteNode);

  useEffect(() => {
    const nodes = graph?.nodes ?? [];
    const edges = graph?.edges ?? [];
    const reduceMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

    const step = (phase: number, instant: boolean) => {
      const targets = computeTargets(nodes, edges, focusedId, phase);
      const cache = smoothPosRef.current;
      const next = targets.map((t) => {
        const prev = cache.get(t.id);
        if (!prev || instant) {
          cache.set(t.id, { x: t.x, y: t.y });
          return t;
        }
        const nx = prev.x + (t.x - prev.x) * 0.14;
        const ny = prev.y + (t.y - prev.y) * 0.14;
        cache.set(t.id, { x: nx, y: ny });
        return { ...t, x: nx, y: ny };
      });
      setPositioned(next);
    };

    if (reduceMotion) {
      const frame = window.requestAnimationFrame(() => step(orbitPhaseRef.current, true));
      return () => window.cancelAnimationFrame(frame);
    }

    let frameId = 0;
    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      if (!hoveredRef.current) {
        orbitPhaseRef.current = (orbitPhaseRef.current + dt * 0.065) % (Math.PI * 200);
      }
      step(orbitPhaseRef.current, false);
      frameId = window.requestAnimationFrame(tick);
    };
    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [graph?.nodes, graph?.edges, focusedId]);

  const { posMap, width, height, companyId } = useMemo(() => {
    const nodes = graph?.nodes ?? [];
    const map = new Map(positioned.map((n) => [n.id, n]));
    const comp = nodes.find((n) => n.type === "company")?.id ?? null;
    return { posMap: map, width: GRAPH_WIDTH, height: GRAPH_HEIGHT, companyId: comp };
  }, [positioned, graph]);

  const selected = useMemo(
    () => positioned.find((n) => n.id === selectedId) ?? null,
    [positioned, selectedId],
  );

  const selectedEdgeCount = useMemo(() => {
    if (!selectedId || !graph?.edges) return 0;
    return graph.edges.filter((e) => e.from === selectedId || e.to === selectedId).length;
  }, [selectedId, graph]);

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
            <div className="flex items-center gap-2">
              {focusedId && focusedId !== companyId && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setFocusedId(null);
                    setSelectedId(null);
                  }}
                  className="h-6 cursor-pointer gap-1 px-2 text-[11px] text-primary hover:text-primary"
                >
                  <RotateCcw className="size-3" /> Reset center
                </Button>
              )}
              <span>Click any planet to center &amp; inspect</span>
            </div>
          </div>

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-[460px] w-full select-none"
            role="img"
            aria-label="Visual Knowledge Graph"
          >
            <defs>
              <filter id="planet-glow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="4.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              {(Object.keys(NODE_STYLE) as GraphNode["type"][]).map((type) => (
                <radialGradient key={type} id={`planet-grad-${type}`} cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor={NODE_STYLE[type].stroke} stopOpacity="1" />
                  <stop offset="60%" stopColor={NODE_STYLE[type].fill} stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#090d16" stopOpacity="0.9" />
                </radialGradient>
              ))}
            </defs>

            {/* Subtle Planetary Orbital Rings */}
            <ellipse
              cx={GRAPH_CX}
              cy={GRAPH_CY}
              rx={155}
              ry={114}
              fill="none"
              stroke="currentColor"
              strokeOpacity={0.12}
              strokeWidth={1}
              strokeDasharray="3 5"
            />
            <ellipse
              cx={GRAPH_CX}
              cy={GRAPH_CY}
              rx={298}
              ry={184}
              fill="none"
              stroke="currentColor"
              strokeOpacity={0.08}
              strokeWidth={1}
              strokeDasharray="2 7"
            />

            {graph.edges.map((e) => {
              const from = posMap.get(e.from);
              const to = posMap.get(e.to);
              if (!from || !to) return null;
              const active =
                selectedId === e.from ||
                selectedId === e.to ||
                focusedId === e.from ||
                focusedId === e.to;
              const dimmed = (from.dimmed || to.dimmed) && !active;
              return (
                <g key={e.id}>
                  <line
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={active ? "#60a5fa" : "currentColor"}
                    strokeOpacity={active ? 0.8 : dimmed ? 0.06 : 0.16}
                    strokeWidth={active ? 1.8 : 1}
                  />
                </g>
              );
            })}

            {positioned.map((n) => {
              const style = NODE_STYLE[n.type];
              const isSelected = selectedId === n.id;
              const isCenter = n.ring === "center";
              const isHovered = hoveredId === n.id;
              const radius = isCenter ? 24 : n.ring === "inner" ? 16 : 11;
              const opacity = n.supersededAt ? 0.35 : n.dimmed && !isHovered ? 0.35 : 0.96;
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x}, ${n.y})`}
                  onClick={() => {
                    setSelectedId(n.id);
                    setFocusedId(n.id === companyId ? null : n.id);
                  }}
                  onMouseEnter={() => setHoveredId(n.id)}
                  onMouseLeave={() => setHoveredId((prev) => (prev === n.id ? null : prev))}
                  className="cursor-pointer"
                  style={{ opacity }}
                >
                  {(isCenter || isSelected) && (
                    <circle
                      r={radius + 7}
                      fill="none"
                      stroke={style.stroke}
                      strokeOpacity={isCenter ? 0.35 : 0.55}
                      strokeWidth={1.25}
                      strokeDasharray={isCenter ? "2 4" : undefined}
                    />
                  )}
                  <circle
                    r={radius + (isSelected || isHovered ? 2.5 : 0)}
                    fill={`url(#planet-grad-${n.type})`}
                    stroke={isSelected || isCenter ? "#ffffff" : style.stroke}
                    strokeWidth={isSelected || isCenter ? 2 : 1.25}
                    filter={isCenter || isSelected ? "url(#planet-glow)" : undefined}
                  />
                  <text
                    y={radius + 14}
                    textAnchor="middle"
                    className="fill-foreground text-[10px] font-medium"
                  >
                    {n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label}
                  </text>
                </g>
              );
            })}
          </svg>

          {selected && (
            <div className="pointer-events-auto absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/85 px-3.5 py-2.5 shadow-lg backdrop-blur-md">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <span
                  className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/15 text-white"
                  style={{ backgroundColor: NODE_STYLE[selected.type].fill }}
                >
                  <NodeIcon type={selected.type} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-xs font-semibold text-foreground">{selected.label}</p>
                    <Badge variant="secondary" className="text-[10px]">
                      {NODE_STYLE[selected.type].badge}
                    </Badge>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {selected.scope}
                    </Badge>
                    <span className="text-[10px] text-muted-foreground">
                      {selectedEdgeCount} {selectedEdgeCount === 1 ? "link" : "links"}
                    </span>
                  </div>
                  {selected.subtitle && (
                    <p className="line-clamp-1 pt-0.5 text-[11px] text-muted-foreground">
                      {selected.subtitle}
                    </p>
                  )}
                </div>
              </div>
              {focusedId && focusedId !== companyId && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setFocusedId(null);
                    setSelectedId(null);
                  }}
                  className="h-7 shrink-0 cursor-pointer gap-1 px-2.5 text-[11px]"
                >
                  <RotateCcw className="size-3" /> Reset center
                </Button>
              )}
            </div>
          )}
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
                  <ConfirmDeleteButton
                    itemName={selected.label}
                    itemType={NODE_STYLE[selected.type].badge.toLowerCase()}
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onConfirm={() => handleNodeAction("delete")}
                    className="h-7 cursor-pointer gap-1 px-2 text-xs text-destructive hover:text-destructive"
                  >
                    <Trash2 className="size-3" /> Delete
                  </ConfirmDeleteButton>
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
