import { describe, expect, it } from "vitest";
import { docBlocksToMarkdown, markdownToDocBlocks } from "./doc-blocks.ts";

describe("notion doc blocks markdown round-trip", () => {
  it("parses headings, lists, callouts, quotes, tables, and images cleanly", () => {
    const md = [
      "# Project Brief — DAIMARU",
      "",
      "## Scope & Deliverables",
      "",
      "> [!NOTE] Client confirmed phase 1 timeline.",
      "",
      "| Deliverable | Owner | Status |",
      "| --- | --- | --- |",
      "| Brand Audit | COZ | In Progress |",
      "| Visual Identity | Team | Planned |",
      "",
      "- Phase 1 discovery",
      "- Phase 2 rollout",
      "",
      "![Wireframe](https://example.com/wireframe.png)",
    ].join("\n");

    const blocks = markdownToDocBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual([
      "h1",
      "h2",
      "callout",
      "table",
      "bullet_list",
      "image",
    ]);
    const table = blocks[3];
    expect(table?.type).toBe("table");
    if (table?.type === "table") {
      expect(table.rows).toHaveLength(3);
      expect(table.rows[1]).toEqual(["Brand Audit", "COZ", "In Progress"]);
    }

    const serialized = docBlocksToMarkdown(blocks);
    expect(serialized).toContain("# Project Brief — DAIMARU");
    expect(serialized).toContain("> [!NOTE] Client confirmed phase 1 timeline.");
    expect(serialized).toContain("| Brand Audit | COZ | In Progress |");
    expect(serialized).toContain("![Wireframe](https://example.com/wireframe.png)");
  });
});
