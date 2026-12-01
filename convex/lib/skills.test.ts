import { describe, expect, it } from "vitest";
import {
  buildMatchedAppSkillsBlock,
  buildSkillsBlock,
  cleanSkills,
  normalizeAppUrl,
  runLoadSkill,
  SKILL_LIMITS,
  skillMatchesUrl,
  toSkillBodies,
} from "./skills";
import { buildSystemPrompt } from "./prompt";
import { cleanConfig, DEFAULT_CONFIG, sameConfig } from "./agent_config";

const skill = (over: Partial<Parameters<typeof cleanSkills>[0] extends (infer S)[] | undefined ? S : never> = {}) => ({
  id: "a",
  name: "Teardown",
  description: "Compare competitors",
  instructions: "Step 1. Do the thing.",
  enabled: true,
  ...over,
});

describe("cleanSkills", () => {
  it("trims fields and rejects duplicate names ignoring case", () => {
    expect(cleanSkills([skill({ name: "  Teardown " })])[0].name).toBe("Teardown");
    expect(() => cleanSkills([skill(), skill({ id: "b", name: "teardown" })])).toThrow();
  });

  it("rejects blank fields and too many skills", () => {
    expect(() => cleanSkills([skill({ instructions: "  " })])).toThrow();
    const many = Array.from({ length: SKILL_LIMITS.maxSkills + 1 }, (_, i) =>
      skill({ id: `${i}`, name: `S${i}` }),
    );
    expect(() => cleanSkills(many)).toThrow();
  });
});

describe("skills in the prompt", () => {
  it("lists only names and descriptions of enabled skills, never the full text", () => {
    const skills = [skill(), skill({ id: "b", name: "Off", enabled: false })];
    const block = buildSkillsBlock(skills) ?? "";
    expect(block).toContain("Teardown: Compare competitors");
    expect(block).not.toContain("Step 1");
    expect(block).not.toContain("Off");
    expect(buildSkillsBlock([])).toBeNull();
    const prompt = buildSystemPrompt({ agentName: "A", config: { ...DEFAULT_CONFIG, skills } });
    expect(prompt).toContain("## Skills");
  });
});

describe("runLoadSkill", () => {
  const bodies = toSkillBodies([skill()]);
  it("returns the full instructions, matching name case-insensitively", () => {
    expect(runLoadSkill(bodies, JSON.stringify({ name: "teardown" }))).toContain("Step 1");
  });
  it("answers unknown names and bad JSON without throwing", () => {
    expect(runLoadSkill(bodies, JSON.stringify({ name: "Nope" }))).toContain("No skill named");
    expect(runLoadSkill(bodies, "{oops")).toContain("Available skills: Teardown");
  });
});

describe("sameConfig with skills", () => {
  it("treats missing skills as an empty list", () => {
    const { skills: _skills, ...legacy } = DEFAULT_CONFIG;
    expect(sameConfig(legacy, cleanConfig(DEFAULT_CONFIG))).toBe(true);
    expect(sameConfig(legacy, { ...DEFAULT_CONFIG, skills: [skill()] })).toBe(false);
  });
});

describe("app-aware skills", () => {
  it("normalizes appUrl and auto-loads matching skills for the open tab", () => {
    expect(normalizeAppUrl("https://www.docs.google.com/")).toBe("docs.google.com");
    const docsSkill = skill({
      name: "Google Docs Sales Quote",
      appUrl: "https://docs.google.com/",
      instructions: "Use Ctrl+H to replace placeholders.",
    });
    const crmSkill = skill({
      id: "s2",
      name: "CRM Lead Mover",
      appUrl: "app.growthteam.id",
      instructions: "Drag cards to Won.",
    });

    expect(skillMatchesUrl(docsSkill, "https://docs.google.com/document/d/123/edit")).toBe(true);
    expect(skillMatchesUrl(crmSkill, "https://docs.google.com/document/d/123/edit")).toBe(false);

    const block = buildMatchedAppSkillsBlock([docsSkill, crmSkill], "https://docs.google.com/document/d/123/edit");
    expect(block).toContain("Google Docs Sales Quote");
    expect(block).toContain("Use Ctrl+H to replace placeholders.");
    expect(block).not.toContain("CRM Lead Mover");
  });
});
