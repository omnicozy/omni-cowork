import { useState } from "react";
import { Quote } from "lucide-react";
import type { ParsedQuotedSnippet } from "@/pages/workspace/_lib/workspace-editor-bridge-core.ts";
import { cn } from "@/lib/utils.ts";

export default function SentMessageQuotes({
  quotes,
  variant = "bubble",
}: {
  quotes: ParsedQuotedSnippet[];
  variant?: "bubble" | "flat";
}) {
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  if (quotes.length === 0) return null;

  const toggle = (index: number) => {
    setExpanded((prev) => ({ ...prev, [index]: !prev[index] }));
  };

  return (
    <div className="space-y-1">
      {quotes.map((q, idx) => {
        const isOpen = Boolean(expanded[idx]);
        return (
          <button
            key={`${q.sourceLabel}-${idx}`}
            type="button"
            onClick={() => toggle(idx)}
            aria-expanded={isOpen}
            title={isOpen ? "Collapse quote" : "Click to view full quote"}
            className={cn(
              "w-full cursor-pointer rounded-md border-l-2 px-2 py-1 text-left text-[11px] leading-snug transition",
              variant === "bubble"
                ? "border-primary-foreground/50 bg-primary-foreground/10 text-primary-foreground/90 hover:bg-primary-foreground/15"
                : "border-primary/50 bg-muted/60 px-2.5 text-muted-foreground hover:bg-muted",
            )}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <Quote className="size-3 shrink-0 opacity-75" />
              <span className="truncate">
                <span className="font-medium">{q.sourceLabel}</span>
                {q.preview ? ` · ${q.preview}` : ""}
              </span>
            </div>
            {isOpen && q.fullText && (
              <p className="mt-1 whitespace-pre-wrap text-[11px] opacity-90">
                {q.fullText}
              </p>
            )}
          </button>
        );
      })}
    </div>
  );
}
