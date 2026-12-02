import { markdownToDocBlocks, newDocBlockId, type DocBlock } from "@/lib/doc-blocks.ts";

export type MarkdownBlock = {
  id: string;
  text: string;
};

export type MarkdownBlockSelection = {
  blockId: string;
  start: number;
  end: number;
};

export type DocBlockSelection = {
  blockId: string;
  start: number;
  end: number;
  listItemIndex?: number;
};

const TOP_HEADING_RE = /^#{1,2}\s/;
const CODE_FENCE_RE = /^\s*```/;

/**
 * Splits markdown into chunks whenever a `# ` or `## ` heading line appears
 * outside fenced code blocks (` ``` `). Keeps `### ` and deeper sub-headings
 * inside the same chunk and trims empty leading/trailing chunks.
 */
export function splitByTopHeadings(markdown: string): string[] {
  const normalized = markdown.replace(/\r\n/g, "\n");
  if (!normalized.trim()) return [];

  const chunks: string[] = [];
  let current: string[] = [];
  let inFence = false;

  const flush = () => {
    const joined = current.join("\n").trim();
    if (joined) chunks.push(joined);
    current = [];
  };

  for (const line of normalized.split("\n")) {
    if (CODE_FENCE_RE.test(line)) {
      inFence = !inFence;
    } else if (!inFence && TOP_HEADING_RE.test(line)) {
      flush();
    }
    current.push(line);
  }
  flush();

  return chunks;
}

/**
 * Inserts incoming markdown into a list of markdown blocks following the 4 center-pane rules:
 * 1. Cursor in open block (`start === end`): pastes `chunk[0]` at cursor, splices `chunk[1..]` below.
 * 2. Selection in open block (`start < end`): overwrites `[start..end]` with `chunk[0]`, splices `chunk[1..]` below.
 * 3. No block selected (`selection === null`): appends `chunk[0..]` at the bottom.
 * 4. Heading split: splits incoming markdown via `splitByTopHeadings`.
 */
export function insertIntoMarkdownBlocks(
  blocks: MarkdownBlock[],
  selection: MarkdownBlockSelection | null,
  incomingMarkdown: string,
  newId: () => string,
): MarkdownBlock[] {
  const chunks = splitByTopHeadings(incomingMarkdown);
  if (chunks.length === 0) return blocks;

  const blockIndex = selection
    ? blocks.findIndex((b) => b.id === selection.blockId)
    : -1;

  // Rule 3: No active block selected -> append all chunks at bottom
  if (!selection || blockIndex === -1) {
    return [...blocks, ...chunks.map((text) => ({ id: newId(), text }))];
  }

  const target = blocks[blockIndex];
  const safeStart = Math.max(0, Math.min(selection.start, target.text.length));
  const safeEnd = Math.max(safeStart, Math.min(selection.end, target.text.length));
  const before = target.text.slice(0, safeStart);
  const after = target.text.slice(safeEnd);

  if (chunks.length === 1) {
    const inlineText = incomingMarkdown.includes("\n") ? chunks[0] : incomingMarkdown;
    const updatedBlock: MarkdownBlock = {
      ...target,
      text: `${before}${inlineText}${after}`,
    };
    const next = [...blocks];
    next[blockIndex] = updatedBlock;
    return next;
  }

  // Multi-chunk insertion: chunk[0] goes into open block, chunk[1..] splice below.
  // Never lose non-empty trailing text after cursor/selection.
  const firstBlock: MarkdownBlock = {
    ...target,
    text: `${before}${chunks[0]}`,
  };
  const extraChunks = chunks.slice(1);
  if (after.trim().length > 0) {
    const lastIdx = extraChunks.length - 1;
    const separator = after.startsWith("\n") ? "" : "\n\n";
    extraChunks[lastIdx] = `${extraChunks[lastIdx]}${separator}${after.startsWith("\n") ? after : after.trimStart()}`;
  }
  const insertedBlocks: MarkdownBlock[] = extraChunks.map((text) => ({
    id: newId(),
    text,
  }));

  return [
    ...blocks.slice(0, blockIndex),
    firstBlock,
    ...insertedBlocks,
    ...blocks.slice(blockIndex + 1),
  ];
}

/**
 * Inserts incoming markdown into NotionBlockEditor's `DocBlock[]` following the same 4 rules.
 */
export function insertIntoDocBlocks(
  blocks: DocBlock[],
  selection: DocBlockSelection | null,
  incomingMarkdown: string,
): DocBlock[] {
  const chunks = splitByTopHeadings(incomingMarkdown);
  if (chunks.length === 0) return blocks;

  const blockIndex = selection
    ? blocks.findIndex((b) => b.id === selection.blockId)
    : -1;

  // Rule 3: No block selected -> append parsed blocks at bottom
  if (!selection || blockIndex === -1) {
    const parsed = markdownToDocBlocks(chunks.join("\n\n"));
    const isSingleEmptyParagraph =
      blocks.length === 1 &&
      blocks[0].type === "paragraph" &&
      blocks[0].text.trim() === "";
    return isSingleEmptyParagraph ? parsed : [...blocks, ...parsed];
  }

  const active = blocks[blockIndex];
  const tailBlocks =
    chunks.length > 1 ? markdownToDocBlocks(chunks.slice(1).join("\n\n")) : [];

  // Text-based blocks: h1, h2, h3, paragraph, quote, callout
  if ("text" in active) {
    const safeStart = Math.max(0, Math.min(selection.start, active.text.length));
    const safeEnd = Math.max(safeStart, Math.min(selection.end, active.text.length));
    const before = active.text.slice(0, safeStart);
    const after = active.text.slice(safeEnd);

    if (chunks.length === 1) {
      const inlineText = incomingMarkdown.includes("\n") ? chunks[0] : incomingMarkdown;
      const updated: DocBlock = {
        ...active,
        text: `${before}${inlineText}${after}`,
      };
      const next = [...blocks];
      next[blockIndex] = updated;
      return next;
    }

    const updated: DocBlock = {
      ...active,
      text: `${before}${chunks[0]}`,
    };
    const trailing: DocBlock[] =
      after.trim().length > 0
        ? [{ id: newDocBlockId(), type: "paragraph", text: after.trim() }]
        : [];

    return [
      ...blocks.slice(0, blockIndex),
      updated,
      ...tailBlocks,
      ...trailing,
      ...blocks.slice(blockIndex + 1),
    ];
  }

  // List blocks: bullet_list, numbered_list
  if (active.type === "bullet_list" || active.type === "numbered_list") {
    const idx = Math.max(
      0,
      Math.min(selection.listItemIndex ?? active.items.length - 1, active.items.length - 1),
    );
    const itemText = active.items[idx] ?? "";
    const safeStart = Math.max(0, Math.min(selection.start, itemText.length));
    const safeEnd = Math.max(safeStart, Math.min(selection.end, itemText.length));
    const before = itemText.slice(0, safeStart);
    const after = itemText.slice(safeEnd);

    if (chunks.length === 1) {
      const inlineText = incomingMarkdown.includes("\n") ? chunks[0] : incomingMarkdown;
      const nextItems = [...active.items];
      nextItems[idx] = `${before}${inlineText}${after}`;
      const next = [...blocks];
      next[blockIndex] = { ...active, items: nextItems };
      return next;
    }

    const nextItems = [...active.items];
    nextItems[idx] = `${before}${chunks[0]}`;
    const trailing: DocBlock[] =
      after.trim().length > 0
        ? [{ id: newDocBlockId(), type: "paragraph", text: after.trim() }]
        : [];

    return [
      ...blocks.slice(0, blockIndex),
      { ...active, items: nextItems },
      ...tailBlocks,
      ...trailing,
      ...blocks.slice(blockIndex + 1),
    ];
  }

  // Non-text blocks (table, image): splice parsed blocks right below
  const inserted = markdownToDocBlocks(chunks.join("\n\n"));
  return [
    ...blocks.slice(0, blockIndex + 1),
    ...inserted,
    ...blocks.slice(blockIndex + 1),
  ];
}
