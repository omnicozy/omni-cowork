import { describe, expect, it } from "vitest";
import { computeLineDiff, parseImageMarkdownLine } from "./doc-diff.ts";

describe("computeLineDiff", () => {
  it("marks unchanged, removed, and added lines in order", () => {
    const diff = computeLineDiff(
      "Title\nOld paragraph\nFooter",
      "Title\nNew paragraph\nExtra line\nFooter",
    );
    expect(diff).toEqual([
      { kind: "unchanged", text: "Title" },
      { kind: "removed", text: "Old paragraph" },
      { kind: "added", text: "New paragraph" },
      { kind: "added", text: "Extra line" },
      { kind: "unchanged", text: "Footer" },
    ]);
  });

  it("handles identical documents without removals or additions", () => {
    const diff = computeLineDiff("Same\nLines", "Same\nLines");
    expect(diff.every((s) => s.kind === "unchanged")).toBe(true);
  });
});

describe("parseImageMarkdownLine", () => {
  it("extracts alt and src from markdown image syntax", () => {
    expect(parseImageMarkdownLine("![Chart](data:image/png;base64,abc)")).toEqual({
      alt: "Chart",
      src: "data:image/png;base64,abc",
    });
    expect(parseImageMarkdownLine("Just plain text")).toBeNull();
  });
});
