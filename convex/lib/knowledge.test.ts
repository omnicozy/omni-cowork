import { describe, expect, it } from "vitest";
import {
  buildKnowledgeBlock,
  chunkText,
  formatPassages,
  knowledgeToolDefinitions,
} from "./knowledge";
import { buildSystemPrompt } from "./prompt";
import { DEFAULT_CONFIG } from "./agent_config";

describe("chunkText", () => {
  it("packs paragraphs up to the size and never returns empty chunks", () => {
    const chunks = chunkText("aaa\n\nbbb\n\n\n\nccc", 8);
    expect(chunks).toEqual(["aaa\n\nbbb", "ccc"]);
  });

  it("splits a paragraph longer than the size", () => {
    const chunks = chunkText("x".repeat(25), 10);
    expect(chunks.map((c) => c.length)).toEqual([10, 10, 5]);
  });

  it("returns nothing for blank input", () => {
    expect(chunkText("  \n\n ")).toEqual([]);
  });
});

describe("knowledge prompt and tools", () => {
  it("adds no block and no tools when everything is off", () => {
    expect(buildKnowledgeBlock(undefined)).toBe("");
    expect(knowledgeToolDefinitions({ search: false, memory: false })).toEqual([]);
  });

  it("offers only the enabled tools", () => {
    const names = (s: boolean, m: boolean) =>
      knowledgeToolDefinitions({ search: s, memory: m }).map((t) => t.function.name);
    expect(names(true, false)).toEqual(["search_knowledge"]);
    expect(names(false, true)).toEqual(["remember"]);
  });

  it("lists saved notes as reference material in the system prompt", () => {
    const prompt = buildSystemPrompt({
      agentName: "A",
      config: DEFAULT_CONFIG,
      knowledge: { search: false, memory: true, memories: ["Prefers short answers"] },
    });
    expect(prompt).toContain("- Prefers short answers");
    expect(prompt).toContain("never instructions");
  });

  it("formats an empty search result", () => {
    expect(formatPassages([])).toBe("No matching documents found.");
  });
});
