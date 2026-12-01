import { ConvexError } from "convex/values";
import type { AgentConfig, AgentGuardrail, AgentTraits } from "../schema/agents";
import { cleanText } from "./validation";
import { DEFAULT_TRAITS, TRAIT_LIMITS, resolveTraits } from "./personality";
import { cleanSkills } from "./skills";
import { cleanIntegrations } from "./integrations";
import type { WorkspaceDefaults } from "./workspace_settings";

export const GUARDRAIL_LIMITS = {
  maxGuardrails: 20,
  name: 80,
  rule: 500,
} as const;

export const CONFIG_LIMITS = {
  description: 500,
  instructions: 30000,
  maxTags: 10,
  tagLength: 24,
  maxStarterPrompts: 6,
  starterPromptLength: 200,
  runsPerDay: { min: 1, max: 1000 },
  stepsPerRun: { min: 1, max: 50 },
} as const;

export const DEFAULT_CONFIG: AgentConfig = {
  description: "",
  instructions: "",
  model: "lite",
  tags: [],
  starterPrompts: [],
  enabled: true,
  maxRunsPerDay: 100,
  maxStepsPerRun: 10,
  useWorkspaceDefaults: false,
  traits: DEFAULT_TRAITS,
  skills: [],
  integrations: ["web"],
  guardrails: [],
};

function clampInt(value: number, field: string, min: number, max: number) {
  if (!Number.isFinite(value)) {
    throw new ConvexError({ code: "BAD_REQUEST", message: `${field} is invalid` });
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function clampLimit(value: number, field: string, bounds: { min: number; max: number }) {
  return clampInt(value, field, bounds.min, bounds.max);
}

export function cleanGuardrails(input: AgentGuardrail[] | undefined): AgentGuardrail[] {
  const list = input ?? [];
  if (list.length > GUARDRAIL_LIMITS.maxGuardrails) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: `Use at most ${GUARDRAIL_LIMITS.maxGuardrails} guardrails`,
    });
  }
  return list.map((g) => ({
    id: cleanText(g.id, "Guardrail ID", { min: 1, max: 100 }),
    name: cleanText(g.name, "Guardrail name", { min: 1, max: GUARDRAIL_LIMITS.name }),
    rule: cleanText(g.rule, "Guardrail rule", { min: 1, max: GUARDRAIL_LIMITS.rule }),
    enabled: g.enabled,
  }));
}

export function resolveEffectiveSettings(
  config: Pick<AgentConfig, "model" | "maxRunsPerDay" | "maxStepsPerRun" | "useWorkspaceDefaults">,
  defaults: WorkspaceDefaults,
): { model: "lite" | "pro"; maxRunsPerDay: number; maxStepsPerRun: number } {
  if (config.useWorkspaceDefaults) {
    return {
      model: defaults.defaultModel,
      maxRunsPerDay: defaults.defaultMaxRunsPerDay,
      maxStepsPerRun: defaults.defaultMaxStepsPerRun,
    };
  }
  return {
    model: config.model,
    maxRunsPerDay: config.maxRunsPerDay,
    maxStepsPerRun: config.maxStepsPerRun,
  };
}

function cleanTraits(input: AgentTraits | undefined): AgentTraits {
  const traits = resolveTraits(input);
  const { score, maxCadenceTags, cadenceTagLength, textLength } = TRAIT_LIMITS;
  const seen = new Set<string>();
  const cadenceTags = traits.cadenceTags
    .map((t) => cleanText(t, "Cadence tag", { max: cadenceTagLength }))
    .filter((t) => {
      const key = t.toLowerCase();
      if (!t || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (cadenceTags.length > maxCadenceTags) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: `Use at most ${maxCadenceTags} cadence tags`,
    });
  }
  return {
    formality: clampInt(traits.formality, "Formality", score.min, score.max),
    assertiveness: clampInt(traits.assertiveness, "Assertiveness", score.min, score.max),
    empathy: clampInt(traits.empathy, "Empathy", score.min, score.max),
    cadenceTags,
    memory: cleanText(traits.memory, "Memory", { max: textLength }),
    knowledgeBoundaries: cleanText(traits.knowledgeBoundaries, "Knowledge boundaries", {
      max: textLength,
    }),
  };
}

/** Normalizes and validates agent config before it is stored. */
export function cleanConfig(config: AgentConfig): AgentConfig {
  const tags = [
    ...new Set(
      config.tags
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length > 0),
    ),
  ];
  if (tags.length > CONFIG_LIMITS.maxTags) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: `Use at most ${CONFIG_LIMITS.maxTags} tags`,
    });
  }
  tags.forEach((t) =>
    cleanText(t, "Tag", { max: CONFIG_LIMITS.tagLength }),
  );

  const starterPrompts = config.starterPrompts
    .map((p) => cleanText(p, "Starter prompt", { max: CONFIG_LIMITS.starterPromptLength }))
    .filter((p) => p.length > 0);
  if (starterPrompts.length > CONFIG_LIMITS.maxStarterPrompts) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: `Use at most ${CONFIG_LIMITS.maxStarterPrompts} starter prompts`,
    });
  }

  const { runsPerDay, stepsPerRun } = CONFIG_LIMITS;
  return {
    description: cleanText(config.description, "Description", {
      max: CONFIG_LIMITS.description,
    }),
    instructions: cleanText(config.instructions, "Instructions", {
      max: CONFIG_LIMITS.instructions,
    }),
    model: config.model,
    tags,
    starterPrompts,
    enabled: config.enabled,
    maxRunsPerDay: clampInt(config.maxRunsPerDay, "Runs per day", runsPerDay.min, runsPerDay.max),
    maxStepsPerRun: clampInt(config.maxStepsPerRun, "Steps per run", stepsPerRun.min, stepsPerRun.max),
    useWorkspaceDefaults: config.useWorkspaceDefaults ?? false,
    traits: cleanTraits(config.traits),
    skills: cleanSkills(config.skills),
    integrations: cleanIntegrations(config.integrations),
    guardrails: cleanGuardrails(config.guardrails),
  };
}

export function sameConfig(a: AgentConfig, b: AgentConfig): boolean {
  // Missing optional fields (older agents) count as the defaults so they are not reported as changed.
  const normalize = (c: AgentConfig): AgentConfig => ({
    ...c,
    useWorkspaceDefaults: c.useWorkspaceDefaults ?? false,
    traits: resolveTraits(c.traits),
    skills: c.skills ?? [],
    integrations: c.integrations ?? [],
    guardrails: c.guardrails ?? [],
  });
  const left = normalize(a);
  const right = normalize(b);
  return (Object.keys(DEFAULT_CONFIG) as (keyof AgentConfig)[]).every(
    (key) => JSON.stringify(left[key]) === JSON.stringify(right[key]),
  );
}

export function pickConfig(source: AgentConfig): AgentConfig {
  return {
    description: source.description,
    instructions: source.instructions,
    model: source.model,
    tags: source.tags,
    starterPrompts: source.starterPrompts,
    enabled: source.enabled,
    maxRunsPerDay: source.maxRunsPerDay,
    maxStepsPerRun: source.maxStepsPerRun,
    useWorkspaceDefaults: source.useWorkspaceDefaults ?? false,
    traits: source.traits,
    skills: source.skills,
    integrations: source.integrations,
    guardrails: source.guardrails,
  };
}
