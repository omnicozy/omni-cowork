import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { DEFAULT_CONFIG, cleanConfig, pickConfig } from "./agent_config";
import { applyAgentProposalToConfig } from "./assistant_agent_patch";
import { assertWithinLimit } from "./billing";
import { isChiefOfStaff } from "./chief_of_staff";
import { RULE_LIMITS } from "./company_rules";
import { cleanText } from "./validation";
import { loadWorkspaceSettings } from "./workspace_settings";
import type { AssistantProposal } from "../schema/assistant";

const AGENT_COLORS = ["vermilion", "teal", "indigo", "amber", "rose", "olive"] as const;
const SOP_LIMITS = { maxSops: 200, title: 120, department: 100, body: 20000 } as const;

/**
 * Applies a pending Workspace Helper proposal (create SOP, create rule,
 * create agent, or update an agent) scoped strictly to workspaceId and
 * writes a Governance Decision Lineage audit record.
 */
export async function applyWorkspaceAssistantProposal(
  ctx: MutationCtx,
  {
    workspaceId,
    user,
    target,
    draftOnly,
    actorAgentName,
    roomId,
    sourceLabel = "Setup Assistant",
  }: {
    workspaceId: Id<"workspaces">;
    user: Doc<"users">;
    target: AssistantProposal;
    draftOnly?: boolean;
    actorAgentName?: string;
    roomId?: Id<"rooms">;
    sourceLabel?: string;
  },
): Promise<{ kind: AssistantProposal["kind"]; createdId: string }> {
  let createdId = "";

  if (target.kind === "create_sop") {
    const department = cleanText(target.subtitle ?? "", "Department", {
      max: SOP_LIMITS.department,
    });
    createdId = await ctx.db.insert("sops", {
      workspaceId,
      title: cleanText(target.title, "Title", { min: 1, max: SOP_LIMITS.title }),
      department: department || undefined,
      status: "draft",
      body: cleanText(target.body, "Procedure", { max: SOP_LIMITS.body }),
    });
  } else if (target.kind === "create_rule") {
    const existing = await ctx.db
      .query("companyRules")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .take(RULE_LIMITS.maxRules);
    if (existing.length >= RULE_LIMITS.maxRules) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `You can have up to ${RULE_LIMITS.maxRules} rules.`,
      });
    }
    createdId = await ctx.db.insert("companyRules", {
      workspaceId,
      title: cleanText(target.title, "Title", { min: 1, max: RULE_LIMITS.title }),
      text: cleanText(target.body, "Rule", { min: 1, max: RULE_LIMITS.text }),
      enabled: true,
    });
  } else if (target.kind === "create_agent") {
    const existing = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .take(200);
    const customCount = existing.filter((a) => !isChiefOfStaff(a)).length;
    await assertWithinLimit(ctx, workspaceId, "agents", customCount);
    const settings = await loadWorkspaceSettings(ctx, workspaceId);
    const name = cleanText(target.title, "Agent name", { min: 1, max: 60 });
    let blueprint: {
      skills?: Array<{ name: string; description: string; instructions: string }>;
      guardrails?: Array<{ name: string; rule: string }>;
      personality?: Partial<typeof DEFAULT_CONFIG.traits>;
      starterPrompts?: string[];
      tags?: string[];
    } = {};
    if (target.payloadJson) {
      try {
        blueprint = JSON.parse(target.payloadJson) as typeof blueprint;
      } catch {
        blueprint = {};
      }
    }
    const config = cleanConfig({
      ...DEFAULT_CONFIG,
      useWorkspaceDefaults: true,
      model: settings.defaultModel,
      maxRunsPerDay: settings.defaultMaxRunsPerDay,
      maxStepsPerRun: settings.defaultMaxStepsPerRun,
      description: target.subtitle ?? "",
      instructions: target.body,
      ...(blueprint.personality
        ? {
            traits: {
              formality: 50,
              assertiveness: 50,
              empathy: 50,
              cadenceTags: [],
              memory: "",
              knowledgeBoundaries: "",
              ...DEFAULT_CONFIG.traits,
              ...blueprint.personality,
            },
          }
        : {}),
      ...(blueprint.skills
        ? {
            skills: blueprint.skills.map((s) => ({
              id: crypto.randomUUID(),
              name: s.name,
              description: s.description,
              instructions: s.instructions,
              enabled: true,
            })),
          }
        : {}),
      ...(blueprint.guardrails
        ? {
            guardrails: blueprint.guardrails.map((g) => ({
              id: crypto.randomUUID(),
              name: g.name,
              rule: g.rule,
              enabled: true,
            })),
          }
        : {}),
      ...(blueprint.starterPrompts ? { starterPrompts: blueprint.starterPrompts } : {}),
      ...(blueprint.tags ? { tags: blueprint.tags } : {}),
    });
    const color = AGENT_COLORS[Math.floor(Math.random() * AGENT_COLORS.length)];
    createdId = await ctx.db.insert("agents", {
      workspaceId,
      name,
      color,
      ...config,
    });
  } else if (target.kind === "update_agent") {
    if (!target.agentId) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Missing target agent" });
    }
    const agent = await ctx.db.get("agents", target.agentId);
    if (!agent || agent.workspaceId !== workspaceId) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Agent not found in this company",
      });
    }
    if (!draftOnly) {
      const current = pickConfig(agent);
      const nextConfig = cleanConfig(applyAgentProposalToConfig(current, target));
      await ctx.db.patch("agents", agent._id, nextConfig);
    }
    createdId = agent._id;
  }

  const userSettings = await ctx.db
    .query("userSettings")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .unique();
  const actorName =
    userSettings?.displayName?.trim() ||
    user.name?.trim() ||
    user.email?.trim() ||
    "Team Member";

  await ctx.db.insert("decisionLineage", {
    workspaceId,
    userId: user._id,
    actorName,
    ...(target.kind === "update_agent" && target.agentId
      ? { agentId: target.agentId }
      : {}),
    ...(roomId ? { roomId } : {}),
    agentName:
      actorAgentName ??
      (target.kind === "update_agent" ? target.title : sourceLabel),
    action: "assistant_apply_proposal",
    summary: `${target.kind}: ${target.title}`.slice(0, 240),
    outcome: "allowed",
    resultNote: `Approved and saved by user from ${sourceLabel}.`,
    createdAt: new Date().toISOString(),
  });

  return { kind: target.kind, createdId };
}
