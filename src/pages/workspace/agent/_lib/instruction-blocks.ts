export type InstructionBlock = { id: string; text: string };
export type InstructionDraftMode = "append" | "replace";

export type LabeledInstructionBlock = InstructionBlock & {
  displayTitle: string;
};

const HEADING = /^#{1,2}\s/;
const FENCE = /^\s*```/;

export const newBlockId = () => crypto.randomUUID();

/** Splits markdown into blocks, starting a new block at each top-level heading (outside code fences). */
export function parseBlocks(markdown: string): InstructionBlock[] {
  const blocks: string[][] = [];
  let current: string[] = [];
  let inFence = false;
  const flush = () => {
    if (current.join("\n").trim()) blocks.push(current);
    current = [];
  };
  for (const line of markdown.split("\n")) {
    if (FENCE.test(line)) inFence = !inFence;
    if (!inFence && HEADING.test(line)) flush();
    current.push(line);
  }
  flush();
  return blocks.map((lines) => ({ id: newBlockId(), text: lines.join("\n").trim() }));
}

/** Inverse of parseBlocks. Empty blocks are dropped. */
export function joinBlocks(blocks: InstructionBlock[]): string {
  return blocks
    .map((b) => b.text)
    .filter((t) => t.trim())
    .join("\n\n");
}

function extractBlockTitle(text: string, fallbackIndex: number): string {
  const firstLine =
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) ?? "";
  const cleaned = firstLine.replace(/^#{1,6}\s+/, "").trim();
  return cleaned ? cleaned.slice(0, 80) : `Section ${fallbackIndex + 1}`;
}

/** Labels blocks and disambiguates duplicate headings for clear previewing. */
export function labelBlocksForPreview(blocks: InstructionBlock[]): LabeledInstructionBlock[] {
  const counts = new Map<string, number>();
  return blocks.map((b, idx) => {
    const base = extractBlockTitle(b.text, idx);
    const seen = (counts.get(base) ?? 0) + 1;
    counts.set(base, seen);
    return {
      ...b,
      displayTitle: seen > 1 ? `${base} (${seen})` : base,
    };
  });
}

export type ApplyInstructionDraftResult =
  | {
      ok: true;
      existingBlocks: LabeledInstructionBlock[];
      incomingBlocks: LabeledInstructionBlock[];
      nextBlocks: InstructionBlock[];
      nextMarkdown: string;
    }
  | {
      ok: false;
      error: string;
      existingBlocks: LabeledInstructionBlock[];
      incomingBlocks: LabeledInstructionBlock[];
      nextLength: number;
    };

/** Parses an AI-drafted instruction string and previews/computes the resulting blocks without saving or publishing. */
export function applyInstructionDraft(
  existingMarkdown: string,
  draftMarkdown: string,
  mode: InstructionDraftMode,
  maxLength = 30_000,
): ApplyInstructionDraftResult {
  const existingBlocks = labelBlocksForPreview(parseBlocks(existingMarkdown));
  const incomingRaw = parseBlocks(draftMarkdown);
  const incomingBlocks = labelBlocksForPreview(incomingRaw);

  if (incomingRaw.length === 0) {
    return {
      ok: false,
      error: "Draft content is empty. Nothing to add.",
      existingBlocks,
      incomingBlocks,
      nextLength: existingMarkdown.length,
    };
  }

  const nextBlocks =
    mode === "replace" ? incomingRaw : [...existingBlocks.map(({ id, text }) => ({ id, text })), ...incomingRaw];
  const nextMarkdown = joinBlocks(nextBlocks);

  if (nextMarkdown.length > maxLength) {
    return {
      ok: false,
      error: `Combined instructions exceed the ${maxLength.toLocaleString()} character limit (${nextMarkdown.length.toLocaleString()} characters). Try Replace mode or shorten the draft.`,
      existingBlocks,
      incomingBlocks,
      nextLength: nextMarkdown.length,
    };
  }

  return {
    ok: true,
    existingBlocks,
    incomingBlocks,
    nextBlocks,
    nextMarkdown,
  };
}
