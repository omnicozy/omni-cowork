import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils.ts";

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures in restricted contexts.
    }
  };
  return (
    <div className="group relative max-w-full overflow-hidden rounded-lg border border-border bg-muted/70">
      <button
        type="button"
        onClick={() => void copy()}
        title="Copy block"
        className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded border border-border bg-background/85 px-1.5 py-0.5 text-[10px] text-muted-foreground opacity-80 transition hover:text-foreground group-hover:opacity-100"
      >
        {copied ? <Check className="size-2.5 text-emerald-500" /> : <Copy className="size-2.5" />}
        {copied ? "Copied" : "Copy"}
      </button>
      <pre className="max-w-full p-2.5 pr-14 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap">
        <code className="break-words">{code}</code>
      </pre>
    </div>
  );
}

type MarkdownContentProps = {
  text: string;
  compact?: boolean;
  highlightNames?: string[];
  className?: string;
  streaming?: boolean;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isSafeHref(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function renderMentions(text: string, highlightNames?: string[]): React.ReactNode {
  if (!highlightNames || highlightNames.length === 0) return text;
  const valid = highlightNames.map((n) => n.trim()).filter(Boolean);
  if (valid.length === 0) return text;
  const escaped = [...valid].sort((a, b) => b.length - a.length).map(escapeRegExp);
  const parts = text.split(new RegExp(`(@(?:${escaped.join("|")})(?![\\w]))`, "gi"));
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="rounded bg-primary/15 px-1 font-medium text-primary">
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    ),
  );
}

/** Renders inline markdown: `code`, **bold**, *italic*, [links](https://...), and @mentions. */
function renderInline(text: string, highlightNames?: string[]): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe =
    /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|(?<!\*)\*[^*\n]+\*(?!\*))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <React.Fragment key={key++}>
          {renderMentions(text.slice(lastIndex, match.index), highlightNames)}
        </React.Fragment>,
      );
    }
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em] text-foreground"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(
        <strong key={key++} className="font-semibold text-foreground">
          {renderMentions(token.slice(2, -2), highlightNames)}
        </strong>,
      );
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (linkMatch && isSafeHref(linkMatch[2])) {
        nodes.push(
          <a
            key={key++}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-blue-500 underline underline-offset-2 hover:text-blue-400"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(<React.Fragment key={key++}>{token}</React.Fragment>);
      }
    } else if (token.startsWith("*")) {
      nodes.push(
        <em key={key++} className="italic">
          {renderMentions(token.slice(1, -1), highlightNames)}
        </em>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(
      <React.Fragment key={key++}>
        {renderMentions(text.slice(lastIndex), highlightNames)}
      </React.Fragment>,
    );
  }
  return nodes;
}

function isTableDivider(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = trimmed
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|");
  return cells.length > 0 && cells.every((c) => /^\s*:?-{2,}:?\s*$/.test(c));
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/** Safe, lightweight rich-text Markdown renderer for agent & project chat replies. */
export default function MarkdownContent({
  text,
  compact = false,
  highlightNames,
  className,
  streaming = false,
}: MarkdownContentProps) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(<CodeBlock key={key++} code={codeLines.join("\n")} />);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push(<hr key={key++} className="my-1.5 border-border" />);
      i += 1;
      continue;
    }

    // Headings (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2], highlightNames);
      const sizeClass =
        level === 1
          ? compact
            ? "text-sm font-bold"
            : "text-base font-bold"
          : level === 2
            ? compact
              ? "text-[13px] font-semibold"
              : "text-[15px] font-semibold"
            : compact
              ? "text-xs font-semibold"
              : "text-sm font-semibold";
      blocks.push(
        <h3 key={key++} className={cn("pt-1 text-foreground", sizeClass)}>
          {content}
        </h3>,
      );
      i += 1;
      continue;
    }

    // Markdown table
    if (trimmed.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={key++} className="overflow-x-auto rounded-lg border border-border">
          <table className={cn("w-full border-collapse text-left", compact ? "text-[11px]" : "text-xs")}>
            <thead className="bg-muted/60">
              <tr>
                {headers.map((h, idx) => (
                  <th key={idx} className="border-b border-border px-2.5 py-1.5 font-semibold text-foreground">
                    {renderInline(h, highlightNames)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-border/60 last:border-0">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 align-top text-foreground/90">
                      {renderInline(row[cIdx] ?? "", highlightNames)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("> ")) {
        quoteLines.push(lines[i].trim().slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="border-l-2 border-primary/50 pl-3 text-muted-foreground italic"
        >
          {renderInline(quoteLines.join(" "), highlightNames)}
        </blockquote>,
      );
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={key++} className="list-disc space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item, highlightNames)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list (1. 2. ...)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={key++} className="list-decimal space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item, highlightNames)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith("> ") &&
      !(lines[i].trim().includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={key++} className="leading-relaxed">
        {paraLines.map((pLine, pIdx) => (
          <React.Fragment key={pIdx}>
            {pIdx > 0 && <br />}
            {renderInline(pLine, highlightNames)}
          </React.Fragment>
        ))}
      </p>,
    );
  }

  return (
    <div
      className={cn(
        "min-w-0 max-w-full space-y-2 break-words text-foreground",
        compact ? "text-xs" : "text-sm",
        className,
      )}
    >
      {blocks}
      {streaming && (
        <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-foreground/60 align-middle" />
      )}
    </div>
  );
}
