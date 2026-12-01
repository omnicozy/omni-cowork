export type DocBlock =
  | { id: string; type: "h1" | "h2" | "h3"; text: string }
  | { id: string; type: "paragraph"; text: string }
  | { id: string; type: "bullet_list" | "numbered_list"; items: string[] }
  | { id: string; type: "quote"; text: string }
  | { id: string; type: "callout"; text: string }
  | { id: string; type: "table"; rows: string[][] }
  | { id: string; type: "image"; src: string; alt: string };

let nextSeq = 1;
export function newDocBlockId(): string {
  nextSeq += 1;
  return `blk_${Date.now().toString(36)}_${nextSeq}`;
}

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(line.trim());
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function normalizeTableRows(rows: string[][]): string[][] {
  if (rows.length === 0) return [["Column 1", "Column 2"], ["", ""]];
  const cols = Math.max(2, ...rows.map((r) => r.length));
  return rows.map((r) => {
    const padded = [...r];
    while (padded.length < cols) padded.push("");
    return padded.slice(0, cols);
  });
}

/** Parses Markdown (including tables, callouts, quotes, lists, and images) into Notion-style blocks. */
export function markdownToDocBlocks(markdown: string): DocBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: DocBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Image: ![alt](src)
    const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(trimmed);
    if (imgMatch) {
      const src = imgMatch[2].trim();
      if (/^(https?:\/\/|data:image\/)/i.test(src)) {
        blocks.push({ id: newDocBlockId(), type: "image", alt: imgMatch[1].trim(), src });
        i += 1;
        continue;
      }
    }

    // Table: header row + separator row + body rows
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1] ?? "")
    ) {
      const rows: string[][] = [parseTableRow(trimmed)];
      i += 2;
      while (i < lines.length) {
        const rowLine = (lines[i] ?? "").trim();
        if (!rowLine || !rowLine.includes("|")) break;
        rows.push(parseTableRow(rowLine));
        i += 1;
      }
      blocks.push({ id: newDocBlockId(), type: "table", rows: normalizeTableRows(rows) });
      continue;
    }

    // Headings
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1].length;
      const type = level === 1 ? "h1" : level === 2 ? "h2" : "h3";
      blocks.push({ id: newDocBlockId(), type, text: hMatch[2].trim() });
      i += 1;
      continue;
    }

    // Callout: > [!NOTE] ... or > **Callout:** ...
    if (/^>\s*(\[![A-Z]+\]|\*\*Callout:\*\*)/i.test(trimmed)) {
      const cleaned = trimmed
        .replace(/^>\s*(\[![A-Z]+\]\s*|\*\*Callout:\*\*\s*)/i, "")
        .trim();
      const extraLines: string[] = cleaned ? [cleaned] : [];
      i += 1;
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        extraLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ id: newDocBlockId(), type: "callout", text: extraLines.join("\n") });
      continue;
    }

    // Quote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ id: newDocBlockId(), type: "quote", text: quoteLines.join("\n") });
      continue;
    }

    // Bulleted list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push({ id: newDocBlockId(), type: "bullet_list", items });
      continue;
    }

    // Numbered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ id: newDocBlockId(), type: "numbered_list", items });
      continue;
    }

    // Paragraph (collect contiguous non-empty, non-block lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? "").trim();
      if (
        !cur ||
        /^(#{1,3})\s+/.test(cur) ||
        cur.startsWith(">") ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^!\[([^\]]*)\]\(([^)]+)\)$/.test(cur) ||
        (cur.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ id: newDocBlockId(), type: "paragraph", text: paraLines.join("\n") });
    }
  }

  return blocks.length > 0 ? blocks : [{ id: newDocBlockId(), type: "paragraph", text: "" }];
}

/** Serializes Notion-style blocks back to clean Markdown so agents and docs stay in sync. */
export function docBlocksToMarkdown(blocks: DocBlock[]): string {
  return blocks
    .map((b) => {
      if (b.type === "h1") return `# ${b.text}`;
      if (b.type === "h2") return `## ${b.text}`;
      if (b.type === "h3") return `### ${b.text}`;
      if (b.type === "quote") {
        return b.text
          .split("\n")
          .map((l) => `> ${l}`)
          .join("\n");
      }
      if (b.type === "callout") {
        const lines = b.text.split("\n");
        return [`> [!NOTE] ${lines[0] ?? ""}`, ...lines.slice(1).map((l) => `> ${l}`)].join("\n");
      }
      if (b.type === "bullet_list") {
        return b.items.map((item) => `- ${item}`).join("\n");
      }
      if (b.type === "numbered_list") {
        return b.items.map((item, idx) => `${idx + 1}. ${item}`).join("\n");
      }
      if (b.type === "table") {
        const rows = normalizeTableRows(b.rows);
        const header = `| ${rows[0].map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`;
        const sep = `| ${rows[0].map(() => "---").join(" | ")} |`;
        const body = rows
          .slice(1)
          .map((r) => `| ${r.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`);
        return [header, sep, ...body].join("\n");
      }
      if (b.type === "image") {
        return `![${b.alt || "Image"}](${b.src})`;
      }
      if (b.type === "paragraph") {
        return b.text;
      }
      return "";
    })
    .filter((chunk) => chunk.trim().length > 0)
    .join("\n\n");
}
