import { describe, expect, it } from "vitest";
import { applyInstructionDraft, joinBlocks, parseBlocks } from "./instruction-blocks.ts";

describe("instruction blocks", () => {
  it("splits at top-level headings and keeps a leading preamble", () => {
    const blocks = parseBlocks("Intro\n\n# ONE\nbody\n\n## TWO\nmore");
    expect(blocks.map((b) => b.text)).toEqual(["Intro", "# ONE\nbody", "## TWO\nmore"]);
  });

  it("does not split on headings inside code fences", () => {
    const blocks = parseBlocks("# A\n```\n# not a heading\n```\n# B");
    expect(blocks).toHaveLength(2);
  });

  it("round-trips and drops empty blocks", () => {
    const md = "# A\none\n\n# B\ntwo";
    const blocks = parseBlocks(md);
    expect(joinBlocks(blocks)).toBe(md);
    expect(joinBlocks([...blocks, { id: "x", text: "  " }])).toBe(md);
  });

  it("returns no blocks for empty input", () => {
    expect(parseBlocks("  \n ")).toEqual([]);
  });

  it("places a draft without headings into a single block and preserves lists", () => {
    const draft = "Always greet customers warmly.\n- Verify identity\n- Never share internal keys";
    const res = applyInstructionDraft("", draft, "append");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.incomingBlocks).toHaveLength(1);
      expect(res.nextMarkdown).toBe(draft);
    }
  });

  it("supports append vs replace modes without mutating or dropping existing blocks on append", () => {
    const existing = "# Role\nExisting role text";
    const draft = "# Tone\n- Friendly\n\n## Escalation\nEscalate billing issues.";

    const appended = applyInstructionDraft(existing, draft, "append");
    expect(appended.ok).toBe(true);
    if (appended.ok) {
      expect(appended.existingBlocks).toHaveLength(1);
      expect(appended.incomingBlocks).toHaveLength(2);
      expect(appended.nextBlocks).toHaveLength(3);
      expect(appended.nextMarkdown).toBe(`${existing}\n\n# Tone\n- Friendly\n\n## Escalation\nEscalate billing issues.`);
    }

    const replaced = applyInstructionDraft(existing, draft, "replace");
    expect(replaced.ok).toBe(true);
    if (replaced.ok) {
      expect(replaced.nextBlocks).toHaveLength(2);
      expect(replaced.nextMarkdown).toBe("# Tone\n- Friendly\n\n## Escalation\nEscalate billing issues.");
    }
  });

  it("handles duplicate headings, unclosed fences, empty drafts, and max length errors gracefully", () => {
    const dupes = applyInstructionDraft("", "# Rule\nFirst\n\n# Rule\nSecond", "replace");
    expect(dupes.ok).toBe(true);
    if (dupes.ok) {
      expect(dupes.incomingBlocks.map((b) => b.displayTitle)).toEqual(["Rule", "Rule (2)"]);
    }

    const unclosedFence = applyInstructionDraft("", "# Start\n```\n# inside unclosed fence", "replace");
    expect(unclosedFence.ok).toBe(true);
    if (unclosedFence.ok) {
      expect(unclosedFence.incomingBlocks).toHaveLength(1);
    }

    const empty = applyInstructionDraft("# Keep", "   \n  ", "append");
    expect(empty.ok).toBe(false);

    const tooLong = applyInstructionDraft("# A\n" + "x".repeat(20), "# B\n" + "y".repeat(20), "append", 30);
    expect(tooLong.ok).toBe(false);
  });
});
