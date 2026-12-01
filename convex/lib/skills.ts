import { ConvexError } from "convex/values";
import type { AgentSkill } from "../schema/agents";
import { cleanText } from "./validation";

export const SKILL_LIMITS = {
  maxSkills: 10,
  name: 60,
  description: 300,
  instructions: 8000,
  appUrl: 120,
} as const;

export const LOAD_SKILL_TOOL = "load_skill";

export type SkillBody = { name: string; instructions: string };

function bad(message: string): never {
  throw new ConvexError({ code: "BAD_REQUEST", message });
}

/** Normalizes an optional website/app domain or URL prefix (e.g. `docs.google.com`). */
export function normalizeAppUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "")
    .slice(0, SKILL_LIMITS.appUrl);
  return cleaned || undefined;
}

/** Normalizes and validates skills before they are stored. */
export function cleanSkills(skills: AgentSkill[] | undefined): AgentSkill[] {
  const list = skills ?? [];
  if (list.length > SKILL_LIMITS.maxSkills) {
    bad(`Use at most ${SKILL_LIMITS.maxSkills} skills`);
  }
  const names = new Set<string>();
  const ids = new Set<string>();
  return list.map((s) => {
    const name = cleanText(s.name, "Skill name", { min: 1, max: SKILL_LIMITS.name });
    const key = name.toLowerCase();
    if (names.has(key)) bad(`A skill named "${name}" already exists`);
    names.add(key);
    const id = cleanText(s.id, "Skill id", { min: 1, max: 64 });
    if (ids.has(id)) bad("Duplicate skill id");
    ids.add(id);
    const appUrl = normalizeAppUrl(s.appUrl);
    return {
      id,
      name,
      description: cleanText(s.description, "Skill description", {
        min: 1,
        max: SKILL_LIMITS.description,
      }),
      instructions: cleanText(s.instructions, "Skill instructions", {
        min: 1,
        max: SKILL_LIMITS.instructions,
      }),
      ...(appUrl ? { appUrl } : {}),
      enabled: s.enabled,
    };
  });
}

/** Returns true when a skill's `appUrl` matches the active browser tab URL. */
export function skillMatchesUrl(skill: AgentSkill, pageUrl: string | undefined): boolean {
  const pattern = normalizeAppUrl(skill.appUrl);
  if (!pattern || !pageUrl) return false;
  try {
    const parsed = new URL(pageUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const hostAndPath = `${host}${parsed.pathname.toLowerCase()}`.replace(/\/+$/, "");
    if (pattern.includes("/")) {
      return hostAndPath.startsWith(pattern);
    }
    return host === pattern || host.endsWith(`.${pattern}`);
  } catch {
    return pageUrl.toLowerCase().includes(pattern);
  }
}

/** Auto-loads full instructions for enabled skills whose `appUrl` matches the open browser tab. */
export function buildMatchedAppSkillsBlock(
  skills: AgentSkill[] | undefined,
  pageUrl: string | undefined,
): string | null {
  if (!pageUrl) return null;
  const matched = enabledSkills(skills).filter((s) => skillMatchesUrl(s, pageUrl));
  if (matched.length === 0) return null;
  const sections = matched.map(
    (s) => `### ${s.name} (Auto-loaded for ${s.appUrl})\n${s.instructions}`,
  );
  return [
    "## Active App Playbooks (Matched to Open Tab)",
    "Follow these app-specific instructions while working on the current webpage:",
    ...sections,
  ].join("\n\n");
}

export function enabledSkills(skills: AgentSkill[] | undefined): AgentSkill[] {
  return (skills ?? []).filter((s) => s.enabled);
}

export function toSkillBodies(skills: AgentSkill[] | undefined): SkillBody[] {
  return enabledSkills(skills).map((s) => ({ name: s.name, instructions: s.instructions }));
}

/** Prompt section listing only names and descriptions; full text loads through the tool. */
export function buildSkillsBlock(skills: AgentSkill[] | undefined): string | null {
  const active = enabledSkills(skills);
  if (active.length === 0) return null;
  const list = active.map((s) => `- ${s.name}: ${s.description}`).join("\n");
  return [
    "## Skills",
    `You can follow these skills. Call the ${LOAD_SKILL_TOOL} tool with the skill name to read its full instructions before using it. Only load a skill when the request needs it.`,
    list,
  ].join("\n");
}

export function loadSkillToolDefinition(skills: SkillBody[]) {
  return {
    type: "function" as const,
    function: {
      name: LOAD_SKILL_TOOL,
      description: "Load the full instructions of one of your skills.",
      parameters: {
        type: "object",
        properties: { name: { type: "string", enum: skills.map((s) => s.name) } },
        required: ["name"],
        additionalProperties: false,
      },
    },
  };
}

/** Resolves a load_skill call to the text returned to the model. Never throws on bad model input. */
export function runLoadSkill(skills: SkillBody[], rawArguments: string): string {
  let name = "";
  try {
    const parsed: unknown = JSON.parse(rawArguments || "{}");
    if (typeof parsed === "object" && parsed !== null && "name" in parsed) {
      name = typeof parsed.name === "string" ? parsed.name : "";
    }
  } catch {
    // Fall through to the not-found message below.
  }
  const skill = skills.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());
  if (!skill) {
    return `No skill named "${name}". Available skills: ${skills.map((s) => s.name).join(", ")}.`;
  }
  return `# ${skill.name}\n\n${skill.instructions}`;
}
