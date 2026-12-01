import { Badge } from "@/components/ui/badge.tsx";

const FRAMEWORKS = [
  {
    name: "Zep",
    kind: "Memory service",
    description: "Long-term memory that builds a timeline of facts from conversations.",
  },
  {
    name: "Graphiti",
    kind: "Knowledge graph",
    description: "Temporal knowledge graph that tracks how facts and relationships change over time.",
  },
  {
    name: "Mem0",
    kind: "Memory layer",
    description: "Extracts and ranks personal memories per user and per agent.",
  },
  {
    name: "Letta",
    kind: "Agent memory",
    description: "Agents manage their own core and archival memory, based on the MemGPT design.",
  },
];

export default function FrameworksTab() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Agents currently use the built-in document search and notes. Connecting an external memory framework is planned.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {FRAMEWORKS.map((f) => (
          <div key={f.name} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">{f.name}</p>
              <Badge variant="secondary">Coming soon</Badge>
            </div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{f.kind}</p>
            <p className="text-sm text-muted-foreground">{f.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
