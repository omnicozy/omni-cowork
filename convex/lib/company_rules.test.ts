import { describe, expect, it } from "vitest";
import { buildRulesBlock } from "./company_rules";
import { buildSystemPrompt } from "./prompt";
import { DEFAULT_CONFIG } from "./agent_config";

describe("company rules", () => {
  it("returns nothing without rules", () => {
    expect(buildRulesBlock(undefined)).toBe("");
    expect(buildRulesBlock([])).toBe("");
  });

  it("lists each rule in the system prompt as a mandatory guardrail", () => {
    const prompt = buildSystemPrompt({
      agentName: "A",
      config: DEFAULT_CONFIG,
      companyRules: [{ title: "No legal advice", text: "Refer to legal." }],
    });
    expect(prompt).toContain("Company Rules & Guardrails");
    expect(prompt).toContain("MUST follow them");
    expect(prompt).toContain("- No legal advice: Refer to legal.");
  });

  it("includes enabled role-specific agent guardrails in the system prompt", () => {
    const prompt = buildSystemPrompt({
      agentName: "A",
      config: {
        ...DEFAULT_CONFIG,
        guardrails: [
          { id: "g1", name: "No refund promises", rule: "Never promise refunds.", enabled: true },
          { id: "g2", name: "Disabled rule", rule: "Should not appear.", enabled: false },
        ],
      },
    });
    expect(prompt).toContain("Role-Specific Guardrails");
    expect(prompt).toContain("- No refund promises: Never promise refunds.");
    expect(prompt).not.toContain("Disabled rule");
  });
});
