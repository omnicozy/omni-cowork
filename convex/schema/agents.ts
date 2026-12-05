import { defineTable } from "convex/server";
import { v, type Infer } from "convex/values";

export const agentModel = v.union(v.literal("lite"), v.literal("pro"));

/** Personality layer. Part of the config so it is drafted, published and versioned with everything else. */
export const agentTraits = v.object({
  formality: v.number(),
  assertiveness: v.number(),
  empathy: v.number(),
  cadenceTags: v.array(v.string()),
  memory: v.string(),
  knowledgeBoundaries: v.string(),
});
export type AgentTraits = Infer<typeof agentTraits>;

/** A reusable ability. Only name and description reach the prompt; the agent loads `instructions` on demand. */
export const agentSkill = v.object({
  id: v.string(),
  name: v.string(),
  description: v.string(),
  instructions: v.string(),
  appUrl: v.optional(v.string()),
  enabled: v.boolean(),
});
export type AgentSkill = Infer<typeof agentSkill>;

/** Role-specific guardrail attached to an individual agent. */
export const agentGuardrail = v.object({
  id: v.string(),
  name: v.string(),
  rule: v.string(),
  enabled: v.boolean(),
});
export type AgentGuardrail = Infer<typeof agentGuardrail>;

/** Editable configuration shared by the draft (agents) and published snapshots (agentVersions). */
export const agentConfigFields = {
  description: v.string(),
  instructions: v.string(),
  model: agentModel,
  tags: v.array(v.string()),
  starterPrompts: v.array(v.string()),
  enabled: v.boolean(),
  maxRunsPerDay: v.number(),
  maxStepsPerRun: v.number(),
  // Optional so agents and versions created before this field existed still validate.
  useWorkspaceDefaults: v.optional(v.boolean()),
  traits: v.optional(agentTraits),
  skills: v.optional(v.array(agentSkill)),
  // Slugs of added integrations (see lib/integrations.ts).
  integrations: v.optional(v.array(v.string())),
  guardrails: v.optional(v.array(agentGuardrail)),
};

export const agentConfig = v.object(agentConfigFields);
export type AgentConfig = Infer<typeof agentConfig>;

export const agentScope = v.union(v.literal("workspace"), v.literal("project"));

export const agentTables = {
  agents: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    color: v.string(),
    systemRole: v.optional(
      v.union(
        v.literal("chief_of_staff"),
        v.literal("lounge_bartender"),
        v.literal("marketing_strategist"),
      ),
    ),
    scope: v.optional(agentScope),
    projectRoomId: v.optional(v.id("rooms")),
    pushedFromAgentId: v.optional(v.id("agents")),
    pushedVersion: v.optional(v.number()),
    latestVersion: v.optional(v.number()),
    ...agentConfigFields,
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_project_room", ["projectRoomId"]),
  agentVersions: defineTable({
    agentId: v.id("agents"),
    version: v.number(),
    config: agentConfig,
    publishedAt: v.string(),
    publishedBy: v.id("users"),
  }).index("by_agent_and_version", ["agentId", "version"]),
  // One counter per agent per UTC day, so run limits are checked without scanning runs.
  agentRunCounters: defineTable({
    agentId: v.id("agents"),
    day: v.string(),
    count: v.number(),
  }).index("by_agent_and_day", ["agentId", "day"]),
  // Portable Push-to-Client handoff bundles with one-time claim tokens.
  agentHandoffs: defineTable({
    sourceWorkspaceId: v.id("workspaces"),
    sourceRoomId: v.optional(v.id("rooms")),
    sourceAgentId: v.id("agents"),
    token: v.string(),
    agentName: v.string(),
    color: v.string(),
    config: agentConfig,
    agentDocs: v.array(
      v.object({
        title: v.string(),
        summary: v.optional(v.string()),
        visibility: v.optional(v.union(v.literal("internal"), v.literal("external"))),
        text: v.string(),
      }),
    ),
    evalCases: v.array(
      v.object({
        question: v.string(),
        expectedKeywords: v.array(v.string()),
        shouldAbstain: v.boolean(),
      }),
    ),
    version: v.number(),
    createdBy: v.id("users"),
    createdAt: v.string(),
    claimedAt: v.optional(v.string()),
    claimedWorkspaceId: v.optional(v.id("workspaces")),
    claimedAgentId: v.optional(v.id("agents")),
  })
    .index("by_token", ["token"])
    .index("by_source_agent", ["sourceAgentId"]),
};
