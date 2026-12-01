import { useState } from "react";
import { ChevronRight, Gauge, ScrollText } from "lucide-react";
import type { RunTrace } from "@/convex/schema/test_chat.ts";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { cn } from "@/lib/utils.ts";

function formatMs(ms: number | undefined): string {
  if (ms === undefined) return "–";
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

/** Shows what the model received and how the run performed. */
export default function MessageTrace({ trace }: { trace: RunTrace }) {
  const [open, setOpen] = useState(false);
  const stats = [
    { label: "Model", value: trace.model.replace(/^openai\//, "") },
    { label: "First token", value: formatMs(trace.firstTokenMs) },
    { label: "Total", value: formatMs(trace.latencyMs) },
    {
      label: "Tokens",
      value:
        trace.promptTokens === undefined
          ? "–"
          : `${trace.promptTokens} in / ${trace.completionTokens ?? 0} out`,
    },
    { label: "Context", value: `${trace.contextMessages} msgs` },
  ];

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex cursor-pointer items-center gap-1 rounded text-[11px] text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} />
        <Gauge className="size-3" />
        Trace
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2 pt-2">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-md border bg-muted/40 p-2 text-[11px]">
          {stats.map((s) => (
            <div key={s.label} className="flex min-w-0 justify-between gap-2">
              <dt className="text-muted-foreground">{s.label}</dt>
              <dd className="truncate font-mono tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
        <div className="rounded-md border bg-muted/40">
          <p className="flex items-center gap-1 border-b px-2 py-1 text-[11px] text-muted-foreground">
            <ScrollText className="size-3" /> System prompt
          </p>
          <pre className="max-h-48 overflow-auto p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
            {trace.systemPrompt}
          </pre>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
