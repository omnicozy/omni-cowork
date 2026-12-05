import { ConvexError, v } from "convex/values";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { cleanConfig, pickConfig } from "./lib/agent_config";
import { requireAgentAccess, requireEditorRole } from "./lib/auth";
import {
  CHIEF_OF_STAFF_CORE_INSTRUCTIONS,
  GROWTH_ASSISTANT_CORE_INSTRUCTIONS,
  isChiefOfStaff,
  isMarketingStrategist,
} from "./lib/chief_of_staff";
import { createResponse, MODEL_IDS, resolveOpenAiKey } from "./lib/gateway";

export const getSettings = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await requireAgentAccess(ctx, args.agentId);
    const existing = await ctx.db
      .query("autoImproveSettings")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .unique();
    return (
      existing ?? {
        enabled: false,
        requireApproval: true,
        frequency: "Weekly" as const,
        lastAnalyzedAt: undefined,
      }
    );
  },
});

export const updateSettings = mutation({
  args: {
    agentId: v.id("agents"),
    enabled: v.boolean(),
    requireApproval: v.boolean(),
    frequency: v.union(v.literal("Daily"), v.literal("Weekly"), v.literal("Monthly")),
  },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireEditorRole(ctx, agent.workspaceId);
    const existing = await ctx.db
      .query("autoImproveSettings")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .unique();
    if (existing) {
      await ctx.db.patch("autoImproveSettings", existing._id, {
        enabled: args.enabled,
        requireApproval: args.requireApproval,
        frequency: args.frequency,
      });
      return existing._id;
    }
    return await ctx.db.insert("autoImproveSettings", {
      workspaceId: agent.workspaceId,
      agentId: agent._id,
      enabled: args.enabled,
      requireApproval: args.requireApproval,
      frequency: args.frequency,
    });
  },
});

export const listImprovements = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await requireAgentAccess(ctx, args.agentId);
    const rows = await ctx.db
      .query("agentImprovements")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .order("desc")
      .take(30);
    return rows;
  },
});

export const resolveImprovement = mutation({
  args: {
    improvementId: v.id("agentImprovements"),
    decision: v.union(v.literal("approve"), v.literal("dismiss")),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get("agentImprovements", args.improvementId);
    if (!item) throw new ConvexError({ code: "NOT_FOUND", message: "Suggestion not found" });
    const agent = await requireAgentAccess(ctx, item.agentId);
    await requireEditorRole(ctx, agent.workspaceId);
    if (item.status !== "pending") return null;

    const now = new Date().toISOString();
    if (args.decision === "approve") {
      const current = pickConfig(agent);
      let next = current;
      if (item.targetField === "instructions") {
        const addition = `## ${item.title.trim()}\n${item.proposedContent.trim()}`;
        const existing = current.instructions.trim();
        let merged = existing ? `${existing}\n\n---\n\n${addition}` : addition;
        if (isChiefOfStaff(agent) && !merged.includes(CHIEF_OF_STAFF_CORE_INSTRUCTIONS)) {
          merged = `${CHIEF_OF_STAFF_CORE_INSTRUCTIONS}\n\n---\n\n${merged}`;
        } else if (
          isMarketingStrategist(agent) &&
          !merged.includes(GROWTH_ASSISTANT_CORE_INSTRUCTIONS)
        ) {
          merged = `${GROWTH_ASSISTANT_CORE_INSTRUCTIONS}\n\n---\n\n${merged}`;
        }
        next = cleanConfig({ ...current, instructions: merged });
      } else if (item.targetField === "guardrail") {
        next = cleanConfig({
          ...current,
          guardrails: [
            ...(current.guardrails ?? []),
            {
              id: crypto.randomUUID(),
              name: item.title.slice(0, 80),
              rule: item.proposedContent.slice(0, 500),
              enabled: true,
            },
          ],
        });
      } else if (item.targetField === "skill") {
        next = cleanConfig({
          ...current,
          skills: [
            ...(current.skills ?? []),
            {
              id: crypto.randomUUID(),
              name: item.title.slice(0, 60),
              description: (item.skillDescription || item.rationale).slice(0, 300),
              instructions: item.proposedContent.slice(0, 8000),
              enabled: true,
            },
          ],
        });
      }
      await ctx.db.patch("agents", agent._id, next);
      await ctx.db.patch("agentImprovements", item._id, { status: "approved", resolvedAt: now });
    } else {
      await ctx.db.patch("agentImprovements", item._id, { status: "dismissed", resolvedAt: now });
    }
    return null;
  },
});

export const loadAnalysisContext = internalQuery({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await ctx.db.get("agents", args.agentId);
    if (!agent) return null;
    const [workspaceChecks, waChannel, profiles] = await Promise.all([
      ctx.db
        .query("competencyChecks")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", agent.workspaceId))
        .take(100),
      ctx.db
        .query("whatsappChannels")
        .withIndex("by_agent", (q) => q.eq("agentId", agent._id))
        .unique(),
      ctx.db
        .query("contactProfiles")
        .withIndex("by_agent_and_jid", (q) => q.eq("agentId", agent._id))
        .take(15),
    ]);
    const checks = workspaceChecks.filter((c) => c.agentId === agent._id).slice(0, 15);
    const waMessages = waChannel
      ? await ctx.db
          .query("whatsappMessages")
          .withIndex("by_channel", (q) => q.eq("channelId", waChannel._id))
          .order("desc")
          .take(20)
      : [];

    return {
      workspaceId: agent.workspaceId,
      name: agent.name,
      description: agent.description,
      instructions: agent.instructions,
      failedChecks: checks.filter((c) => c.lastStatus === "fail"),
      waMessages: waMessages.reverse(),
      profiles,
    };
  },
});

export const saveSuggestions = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    suggestions: v.array(
      v.object({
        title: v.string(),
        rationale: v.string(),
        targetField: v.union(v.literal("instructions"), v.literal("guardrail"), v.literal("skill")),
        proposedContent: v.string(),
        skillDescription: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const now = new Date().toISOString();
    for (const s of args.suggestions) {
      await ctx.db.insert("agentImprovements", {
        workspaceId: args.workspaceId,
        agentId: args.agentId,
        title: s.title.slice(0, 100),
        rationale: s.rationale.slice(0, 400),
        targetField: s.targetField,
        proposedContent: s.proposedContent.slice(0, 8000),
        skillDescription: s.skillDescription?.slice(0, 300),
        status: "pending",
        createdAt: now,
      });
    }
    const existing = await ctx.db
      .query("autoImproveSettings")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .unique();
    if (existing) {
      await ctx.db.patch("autoImproveSettings", existing._id, { lastAnalyzedAt: now });
    } else {
      await ctx.db.insert("autoImproveSettings", {
        workspaceId: args.workspaceId,
        agentId: args.agentId,
        enabled: false,
        requireApproval: true,
        frequency: "Weekly",
        lastAnalyzedAt: now,
      });
    }
    return args.suggestions.length;
  },
});

const FREQUENCY_MS: Record<"Daily" | "Weekly" | "Monthly", number> = {
  Daily: 24 * 60 * 60 * 1000,
  Weekly: 7 * 24 * 60 * 60 * 1000,
  Monthly: 30 * 24 * 60 * 60 * 1000,
};

export const listDueAgents = internalQuery({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("autoImproveSettings").take(100);
    const nowMs = Date.now();
    return all
      .filter((s) => {
        if (!s.enabled) return false;
        if (!s.lastAnalyzedAt) return true;
        const lastMs = Date.parse(s.lastAnalyzedAt);
        if (Number.isNaN(lastMs)) return true;
        return nowMs - lastMs >= FREQUENCY_MS[s.frequency];
      })
      .map((s) => s.agentId);
  },
});

async function runAnalysisForAgent(
  ctx: ActionCtx,
  agentId: Id<"agents">,
): Promise<{ count: number }> {
  const data = await ctx.runQuery(internal.auto_improve.loadAnalysisContext, {
    agentId,
  });
  if (!data) throw new ConvexError({ code: "NOT_FOUND", message: "Agent not found" });

  const summary = [
    `Agent: ${data.name} (${data.description})`,
    `Current Instructions:\n${data.instructions.slice(0, 3000)}`,
    data.failedChecks.length > 0
      ? `Failed Competency Checks:\n${data.failedChecks
          .map((c) => `- Q: ${c.question} | Answer: ${c.lastAnswer ?? "(none)"} | Reason: ${c.lastReason ?? ""}`)
          .join("\n")}`
      : "Failed Competency Checks: none",
    data.waMessages.length > 0
      ? `Recent WhatsApp Messages:\n${data.waMessages
          .map((m) => `- [${m.role}] ${m.content.slice(0, 200)}`)
          .join("\n")}`
      : "Recent WhatsApp Messages: none yet",
    data.profiles.length > 0
      ? `Contact Bonding Profiles:\n${data.profiles
          .map((p) => `- ${p.displayName || p.remoteJid}: ${p.preferredLanguage ?? ""} ${p.communicationStyle ?? ""} — ${p.summary}`)
          .join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const apiKey = await resolveOpenAiKey(ctx);
  const raw = await createResponse({
    modelSpec: MODEL_IDS.lite,
    apiKey,
    instructions: [
      "You are reviewing an AI agent's recent performance, failed checks, and customer conversations.",
      "Propose 1 to 2 concrete, high-impact improvements (either a new Skill, a Guardrail, or a new Instruction block to append) to make the agent more accurate, natural, and better at bonding/retention.",
      "For 'instructions', write only the new section to add — do not repeat or rewrite the whole prompt.",
    ].join(" "),
    input: summary,
    maxOutputTokens: 1200,
    jsonSchema: {
      name: "agent_improvements",
      schema: {
        type: "object",
        properties: {
          suggestions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                rationale: { type: "string" },
                targetField: { type: "string", enum: ["instructions", "guardrail", "skill"] },
                proposedContent: { type: "string" },
                skillDescription: { type: "string" },
              },
              required: ["title", "rationale", "targetField", "proposedContent", "skillDescription"],
              additionalProperties: false,
            },
          },
        },
        required: ["suggestions"],
        additionalProperties: false,
      },
    },
  });

  const parsed = JSON.parse(raw) as {
    suggestions?: {
      title: string;
      rationale: string;
      targetField: "instructions" | "guardrail" | "skill";
      proposedContent: string;
      skillDescription?: string;
    }[];
  };
  const suggestions = (parsed.suggestions ?? []).slice(0, 3);
  if (suggestions.length === 0) return { count: 0 };

  const count: number = await ctx.runMutation(internal.auto_improve.saveSuggestions, {
    workspaceId: data.workspaceId,
    agentId,
    suggestions,
  });
  return { count };
}

export const assertEditorForAgent = internalQuery({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireEditorRole(ctx, agent.workspaceId);
    return agent._id;
  },
});

export const analyzeNow = action({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args): Promise<{ count: number }> => {
    await ctx.runQuery(internal.auto_improve.assertEditorForAgent, {
      agentId: args.agentId,
    });
    return await runAnalysisForAgent(ctx, args.agentId);
  },
});

export const runScheduledImprovements = internalAction({
  args: {},
  handler: async (ctx) => {
    const dueIds = await ctx.runQuery(internal.auto_improve.listDueAgents, {});
    for (const agentId of dueIds.slice(0, 10)) {
      try {
        await runAnalysisForAgent(ctx, agentId);
      } catch {
        // Continue remaining agents if one fails
      }
    }
    return null;
  },
});
