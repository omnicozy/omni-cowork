export type InstructionBlock = { id: string; text: string };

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
