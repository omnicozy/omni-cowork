import type { ReactNode } from "react";
import { cn } from "@/lib/utils.ts";

// Minimal, dependency-free markdown renderer. It builds React elements only (never raw HTML),
// so untrusted text cannot inject markup.

const INLINE = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;

function renderInline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}

type Node =
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "code"; text: string }
  | { kind: "paragraph"; lines: string[] };

const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s+(.*)$/;

function parse(markdown: string): Node[] {
  const nodes: Node[] = [];
  const lines = markdown.split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = LIST_ITEM.exec(line);
    if (!line.trim()) {
      i++;
    } else if (/^\s*```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i++;
      nodes.push({ kind: "code", text: body.join("\n") });
    } else if (heading) {
      nodes.push({ kind: "heading", level: heading[1].length, text: heading[2] });
      i++;
    } else if (item) {
      const ordered = /\d/.test(item[1]);
      const items: string[] = [];
      while (i < lines.length) {
        const m = LIST_ITEM.exec(lines[i]);
        if (!m || /\d/.test(m[1]) !== ordered) break;
        items.push(m[2]);
        i++;
      }
      nodes.push({ kind: "list", ordered, items });
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```)/.test(lines[i]) && !LIST_ITEM.test(lines[i])) {
        para.push(lines[i++]);
      }
      nodes.push({ kind: "paragraph", lines: para });
    }
  }
  return nodes;
}

const HEADING_CLASS = [
  "",
  "text-2xl font-extrabold uppercase tracking-tight",
  "text-xl font-bold uppercase tracking-tight",
  "text-lg font-bold",
  "text-base font-semibold",
  "text-sm font-semibold",
  "text-sm font-semibold",
];

export default function MarkdownView({ markdown, className }: { markdown: string; className?: string }) {
  return (
    <div className={cn("space-y-3 text-[15px] leading-relaxed text-foreground/85", className)}>
      {parse(markdown).map((node, i) => {
        if (node.kind === "heading") {
          const Tag = `h${Math.min(node.level, 6)}` as "h1";
          return (
            <Tag key={i} className={cn("text-foreground", HEADING_CLASS[node.level])}>
              {renderInline(node.text)}
            </Tag>
          );
        }
        if (node.kind === "code") {
          return (
            <pre key={i} className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">
              {node.text}
            </pre>
          );
        }
        if (node.kind === "list") {
          const List = node.ordered ? "ol" : "ul";
          return (
            <List key={i} className={cn("space-y-1 pl-6", node.ordered ? "list-decimal" : "list-disc marker:text-muted-foreground/50")}>
              {node.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </List>
          );
        }
        return (
          <p key={i}>
            {node.lines.map((l, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {renderInline(l)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
