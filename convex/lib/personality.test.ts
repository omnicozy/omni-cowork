import { describe, expect, it } from "vitest";
import { buildPersonaBlock, DEFAULT_TRAITS } from "./personality";
import { buildSystemPrompt } from "./prompt";
import { cleanConfig, DEFAULT_CONFIG, sameConfig } from "./agent_config";

describe("buildPersonaBlock", () => {
  it("maps score bands to the right register", () => {
    const casual = buildPersonaBlock({ ...DEFAULT_TRAITS, formality: 10, assertiveness: 90, empathy: 80 });
    expect(casual).toContain("Formality: casual");
    expect(casual).toContain("Assertiveness: high");
    expect(casual).toContain("Empathy: supportive");
    const formal = buildPersonaBlock({ ...DEFAULT_TRAITS, formality: 80, assertiveness: 20, empathy: 10 });
    expect(formal).toContain("Formality: formal");
    expect(formal).toContain("Assertiveness: low");
    expect(formal).toContain("Empathy: analytical");
  });

  it("treats band edges consistently", () => {
    expect(buildPersonaBlock({ ...DEFAULT_TRAITS, formality: 25 })).toContain("Formality: casual");
    expect(buildPersonaBlock({ ...DEFAULT_TRAITS, formality: 26 })).toContain("Formality: balanced");
    expect(buildPersonaBlock({ ...DEFAULT_TRAITS, formality: 75 })).toContain("Formality: formal");
  });

  it("expands preset cadence tags and passes custom ones through", () => {
    const block = buildPersonaBlock({
      ...DEFAULT_TRAITS,
      cadenceTags: ["prefers short bullet points", "Ends with a next step"],
    });
    expect(block).toContain("Answer in short bullet points");
    expect(block).toContain("Ends with a next step");
  });

  it("adds memory and an out-of-scope rule only when provided", () => {
    expect(buildPersonaBlock(DEFAULT_TRAITS)).not.toContain("Knowledge boundaries");
    const block = buildPersonaBlock({
      ...DEFAULT_TRAITS,
      memory: "Audience is CFOs",
      knowledgeBoundaries: "Marketing only",
    });
    expect(block).toContain("Audience is CFOs");
    expect(block).toContain("outside my experience");
  });

  it("states that personality never overrides rules", () => {
    expect(buildPersonaBlock(undefined)).toContain("never override safety rules");
  });
});

describe("traits in config", () => {
  it("clamps scores, dedupes tags and enforces the tag limit", () => {
    const cleaned = cleanConfig({
      ...DEFAULT_CONFIG,
      traits: { ...DEFAULT_TRAITS, formality: 250, empathy: -4, cadenceTags: ["A", "a", " "] },
    });
    expect(cleaned.traits?.formality).toBe(100);
    expect(cleaned.traits?.empathy).toBe(0);
    expect(cleaned.traits?.cadenceTags).toEqual(["A"]);
    const tooMany = Array.from({ length: 9 }, (_, i) => `t${i}`);
    expect(() =>
      cleanConfig({ ...DEFAULT_CONFIG, traits: { ...DEFAULT_TRAITS, cadenceTags: tooMany } }),
    ).toThrow(/at most/);
  });

  it("does not flag agents without traits as changed", () => {
    expect(sameConfig({ ...DEFAULT_CONFIG, traits: undefined }, DEFAULT_CONFIG)).toBe(true);
    expect(
      sameConfig(DEFAULT_CONFIG, { ...DEFAULT_CONFIG, traits: { ...DEFAULT_TRAITS, empathy: 90 } }),
    ).toBe(false);
  });

  it("puts the persona after the instructions in the system prompt", () => {
    const prompt = buildSystemPrompt({
      agentName: "Ana",
      config: { ...DEFAULT_CONFIG, instructions: "Write ads.", traits: { ...DEFAULT_TRAITS, formality: 5 } },
    });
    expect(prompt.indexOf("Write ads.")).toBeLessThan(prompt.indexOf("## Personality"));
    expect(prompt).toContain("Formality: casual");
  });
});
