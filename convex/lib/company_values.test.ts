import { describe, expect, it } from "vitest";
import { buildValuesBlock } from "./company_values";
import { buildSystemPrompt } from "./prompt";
import { DEFAULT_CONFIG } from "./agent_config";

describe("company values", () => {
  it("returns nothing without values", () => {
    expect(buildValuesBlock(undefined)).toBe("");
    expect(buildValuesBlock([])).toBe("");
  });

  it("lists each value in the system prompt", () => {
    const prompt = buildSystemPrompt({
      agentName: "A",
      config: DEFAULT_CONFIG,
      companyValues: [{ name: "Customer first", description: "Solve the problem." }],
    });
    expect(prompt).toContain("- Customer first: Solve the problem.");
  });
});
