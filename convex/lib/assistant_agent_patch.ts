import type { AgentConfig, AgentSkill, AgentTraits } from "../schema/agents";
import type { AssistantProposal } from "../schema/assistant";
import { INTEGRATIONS } from "./integrations";
import { resolveTraits } from "./personality";
import { SKILL_LIMITS } from "./skills";

export type SkillProposalPayload = {
  action: "add" | "update" | "toggle" | "remove";
  targetName?: string;
  name: string;
  description: string;
  instructions: string;
  enabled: boolean;
};

export type PersonalityProposalPayload = Partial<AgentTraits>;

export type SettingsProposalPayload = Partial<
  Pick<
    AgentConfig,
    | "model"
    | "tags"
    | "starterPrompts"
    | "maxRunsPerDay"
    | "maxStepsPerRun"
    | "useWorkspaceDefaults"
    | "enabled"
  >
>;

export function parseDraftSnapshot(raw: string | undefined): Partial<AgentConfig> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    return parsed as Partial<AgentConfig>;
  } catch {
    return null;
  }
}

export function formatPersonalitySummary(traits: AgentTraits): string {
  const lines = [
    `Formality: ${traits.formality}/100 · Assertiveness: ${traits.assertiveness}/100 · Empathy: ${traits.empathy}/100`,
    `Cadence: ${traits.cadenceTags.length > 0 ? traits.cadenceTags.join(", ") : "(none)"}`,
  ];
  if (traits.memory.trim()) lines.push(`Memory: ${traits.memory.trim()}`);
  if (traits.knowledgeBoundaries.trim()) {
    lines.push(`Boundaries: ${traits.knowledgeBoundaries.trim()}`);
  }
  return lines.join("\n");
}

export function formatSettingsSummary(
  cfg: Pick<
    AgentConfig,
    | "model"
    | "tags"
    | "starterPrompts"
    | "maxRunsPerDay"
    | "maxStepsPerRun"
    | "useWorkspaceDefaults"
    | "enabled"
  >,
): string {
  return [
    `Status: ${cfg.enabled ? "Active" : "Paused"}`,
    `Model: ${cfg.useWorkspaceDefaults ? "Workspace default" : cfg.model === "pro" ? "Pro" : "Lite"}`,
    `Limits: ${cfg.maxRunsPerDay}/day, ${cfg.maxStepsPerRun} steps/run`,
    `Tags: ${cfg.tags.length > 0 ? cfg.tags.join(", ") : "(none)"}`,
    `Starter prompts: ${cfg.starterPrompts.length > 0 ? cfg.starterPrompts.join(" | ") : "(none)"}`,
  ].join("\n");
}

export function formatIntegrationsSummary(slugs: string[]): string {
  if (slugs.length === 0) return "(none enabled)";
  return slugs
    .map((s) => INTEGRATIONS.find((i) => i.slug === s)?.name ?? s)
    .join(", ");
}

function applySkillPatch(skills: AgentSkill[], payload: SkillProposalPayload): AgentSkill[] {
  const lookup = (payload.targetName || payload.name).trim().toLowerCase();
  const idx = skills.findIndex((s) => s.name.toLowerCase() === lookup);

  if (payload.action === "remove") {
    return idx >= 0 ? skills.filter((_, i) => i !== idx) : skills;
  }
  if (payload.action === "toggle" && idx >= 0) {
    return skills.map((s, i) => (i === idx ? { ...s, enabled: payload.enabled } : s));
  }
  if (idx >= 0) {
    return skills.map((s, i) =>
      i === idx
        ? {
            ...s,
            name: payload.name || s.name,
            description: payload.description || s.description,
            instructions: payload.instructions || s.instructions,
            enabled: payload.enabled,
          }
        : s,
    );
  }
  if (skills.length >= SKILL_LIMITS.maxSkills) {
    return skills;
  }
  return [
    ...skills,
    {
      id: crypto.randomUUID(),
      name: payload.name,
      description: payload.description,
      instructions: payload.instructions,
      enabled: payload.enabled,
    },
  ];
}

/** Applies an `update_agent` proposal to an in-memory or persisted `AgentConfig`. */
export function applyAgentProposalToConfig(
  current: AgentConfig,
  proposal: Pick<AssistantProposal, "targetField" | "title" | "body" | "payloadJson">,
): AgentConfig {
  const field = proposal.targetField ?? "instructions";

  if (field === "description") {
    return { ...current, description: proposal.body };
  }

  if (field === "instructions") {
    return { ...current, instructions: proposal.body };
  }

  if (field === "guardrail") {
    const existing = current.guardrails ?? [];
    return {
      ...current,
      guardrails: [
        ...existing,
        {
          id: crypto.randomUUID(),
          name: proposal.title,
          rule: proposal.body,
          enabled: true,
        },
      ],
    };
  }

  if (field === "skill" && proposal.payloadJson) {
    const payload = JSON.parse(proposal.payloadJson) as SkillProposalPayload;
    return {
      ...current,
      skills: applySkillPatch(current.skills ?? [], payload),
    };
  }

  if (field === "personality" && proposal.payloadJson) {
    const patch = JSON.parse(proposal.payloadJson) as PersonalityProposalPayload;
    const base = resolveTraits(current.traits);
    return {
      ...current,
      traits: {
        ...base,
        ...patch,
      },
    };
  }

  if (field === "integrations" && proposal.payloadJson) {
    const slugs = JSON.parse(proposal.payloadJson) as string[];
    return {
      ...current,
      integrations: slugs,
    };
  }

  if (field === "settings" && proposal.payloadJson) {
    const patch = JSON.parse(proposal.payloadJson) as SettingsProposalPayload;
    return {
      ...current,
      ...patch,
    };
  }

  return current;
}
