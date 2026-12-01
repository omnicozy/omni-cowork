import { describe, expect, it } from "vitest";
import { joinBlocks, parseBlocks } from "./instruction-blocks.ts";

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
});
