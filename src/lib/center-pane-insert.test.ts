import { describe, expect, it } from "vitest";
import {
  insertIntoDocBlocks,
  insertIntoMarkdownBlocks,
  splitByTopHeadings,
  type MarkdownBlock,
} from "./center-pane-insert.ts";
import type { DocBlock } from "./doc-blocks.ts";

describe("splitByTopHeadings", () => {
  it("returns empty array for blank input", () => {
    expect(splitByTopHeadings("")).toEqual([]);
    expect(splitByTopHeadings("   \n\n  ")).toEqual([]);
  });

  it("splits on # and ## headings outside fenced code blocks", () => {
    const md = [
      "# Overview",
      "Intro paragraph.",
      "## Goals",
      "- Goal 1",
      "- Goal 2",
      "# Next Steps",
      "Ship it.",
    ].join("\n");

    expect(splitByTopHeadings(md)).toEqual([
      "# Overview\nIntro paragraph.",
      "## Goals\n- Goal 1\n- Goal 2",
      "# Next Steps\nShip it.",
    ]);
  });

  it("keeps ### and deeper sub-headings inside the same chunk", () => {
    const md = [
      "## Tone",
      "Be warm.",
      "### Examples",
      "- Hello!",
      "#### Edge Case",
      "Stay calm.",
      "## Rules",
      "Never guess.",
    ].join("\n");

    expect(splitByTopHeadings(md)).toEqual([
      "## Tone\nBe warm.\n### Examples\n- Hello!\n#### Edge Case\nStay calm.",
      "## Rules\nNever guess.",
    ]);
  });

  it("ignores # and ## lines inside fenced code blocks", () => {
    const md = [
      "## Script",
      "```bash",
      "# Not a heading",
      "## Also a comment",
      "echo hi",
      "```",
      "After fence.",
      "## Summary",
      "Done.",
    ].join("\n");

    expect(splitByTopHeadings(md)).toEqual([
      "## Script\n```bash\n# Not a heading\n## Also a comment\necho hi\n```\nAfter fence.",
      "## Summary\nDone.",
    ]);
  });

  it("handles leading text before first heading and CRLF newlines", () => {
    const md = "Preamble text\r\n\r\n## Section A\r\nBody A\r\n";
    expect(splitByTopHeadings(md)).toEqual(["Preamble text", "## Section A\nBody A"]);
  });
});

describe("insertIntoMarkdownBlocks", () => {
  const makeIdGen = () => {
    let i = 1;
    return () => `new-${i++}`;
  };

  it("Rule 1: pastes single chunk at cursor position without losing surrounding text", () => {
    const blocks: MarkdownBlock[] = [{ id: "b1", text: "Hello world!" }];
    const result = insertIntoMarkdownBlocks(
      blocks,
      { blockId: "b1", start: 6, end: 6 },
      "wonderful ",
      makeIdGen(),
    );
    expect(result).toEqual([{ id: "b1", text: "Hello wonderful world!" }]);
  });

  it("Rule 2: overwrites selected range [start..end] with single chunk", () => {
    const blocks: MarkdownBlock[] = [{ id: "b1", text: "Tone: formal and stiff." }];
    const result = insertIntoMarkdownBlocks(
      blocks,
      { blockId: "b1", start: 6, end: 22 },
      "warm and concise",
      makeIdGen(),
    );
    expect(result).toEqual([{ id: "b1", text: "Tone: warm and concise." }]);
  });

  it("Rule 3: appends chunks at bottom when selection is null", () => {
    const blocks: MarkdownBlock[] = [{ id: "b1", text: "# Intro\nHi" }];
    const result = insertIntoMarkdownBlocks(
      blocks,
      null,
      "## Part 1\nBody 1\n\n## Part 2\nBody 2",
      makeIdGen(),
    );
    expect(result).toEqual([
      { id: "b1", text: "# Intro\nHi" },
      { id: "new-1", text: "## Part 1\nBody 1" },
      { id: "new-2", text: "## Part 2\nBody 2" },
    ]);
  });

  it("Rule 4 + Rule 1/2: splices extra heading chunks right below open block and preserves trailing text", () => {
    const blocks: MarkdownBlock[] = [
      { id: "b1", text: "Start text. Trailing text." },
      { id: "b2", text: "## Existing Next" },
    ];
    const result = insertIntoMarkdownBlocks(
      blocks,
      { blockId: "b1", start: 11, end: 11 },
      " Added inline.\n\n## New Section\nSection body.",
      makeIdGen(),
    );
    expect(result).toEqual([
      { id: "b1", text: "Start text.Added inline." },
      { id: "new-1", text: "## New Section\nSection body.\n\nTrailing text." },
      { id: "b2", text: "## Existing Next" },
    ]);
  });
});

describe("insertIntoDocBlocks", () => {
  it("Rule 1: inserts inline text at cursor inside a paragraph block", () => {
    const blocks: DocBlock[] = [{ id: "d1", type: "paragraph", text: "We ship fast." }];
    const result = insertIntoDocBlocks(
      blocks,
      { blockId: "d1", start: 8, end: 8 },
      "very ",
    );
    expect(result).toEqual([{ id: "d1", type: "paragraph", text: "We ship very fast." }]);
  });

  it("Rule 2: replaces selected text in a heading block", () => {
    const blocks: DocBlock[] = [{ id: "d1", type: "h2", text: "Old Title Here" }];
    const result = insertIntoDocBlocks(
      blocks,
      { blockId: "d1", start: 0, end: 9 },
      "New Plan",
    );
    expect(result).toEqual([{ id: "d1", type: "h2", text: "New Plan Here" }]);
  });

  it("Rule 3: appends parsed DocBlocks when selection is null", () => {
    const blocks: DocBlock[] = [{ id: "d1", type: "h1", text: "Doc" }];
    const result = insertIntoDocBlocks(blocks, null, "## Goals\n\n- Alpha\n- Beta");
    expect(result.length).toBe(3);
    expect(result[0]).toEqual({ id: "d1", type: "h1", text: "Doc" });
    expect(result[1]).toMatchObject({ type: "h2", text: "Goals" });
    expect(result[2]).toMatchObject({ type: "bullet_list", items: ["Alpha", "Beta"] });
  });

  it("Rule 3 replaces a single empty placeholder paragraph instead of leaving it blank", () => {
    const blocks: DocBlock[] = [{ id: "d1", type: "paragraph", text: "" }];
    const result = insertIntoDocBlocks(blocks, null, "# Title\n\nBody");
    expect(result.length).toBe(2);
    expect(result[0]).toMatchObject({ type: "h1", text: "Title" });
    expect(result[1]).toMatchObject({ type: "paragraph", text: "Body" });
  });

  it("Rule 4: splits multi-heading markdown and splices new DocBlocks right below active block", () => {
    const blocks: DocBlock[] = [
      { id: "d1", type: "paragraph", text: "Before. After." },
      { id: "d2", type: "paragraph", text: "Footer" },
    ];
    const result = insertIntoDocBlocks(
      blocks,
      { blockId: "d1", start: 7, end: 7 },
      " First chunk\n\n## Second\nDetails here.",
    );
    expect(result[0]).toEqual({ id: "d1", type: "paragraph", text: "Before.First chunk" });
    expect(result[1]).toMatchObject({ type: "h2", text: "Second" });
    expect(result[2]).toMatchObject({ type: "paragraph", text: "Details here." });
    expect(result[3]).toMatchObject({ type: "paragraph", text: "After." });
    expect(result[4]).toEqual({ id: "d2", type: "paragraph", text: "Footer" });
  });

  it("supports inline replacement inside a bullet_list item", () => {
    const blocks: DocBlock[] = [
      { id: "l1", type: "bullet_list", items: ["First item", "Second item"] },
    ];
    const result = insertIntoDocBlocks(
      blocks,
      { blockId: "l1", start: 0, end: 6, listItemIndex: 1 },
      "Updated",
    );
    expect(result).toEqual([
      { id: "l1", type: "bullet_list", items: ["First item", "Updated item"] },
    ]);
  });
});
