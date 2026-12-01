import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { RunTrace } from "./schema/test_chat";
import { checkStatus, lineageOutcome } from "./schema/governance";
import { pickConfig, resolveEffectiveSettings } from "./lib/agent_config";
import { loadWorkspaceSettings } from "./lib/workspace_settings";
import { requireMember } from "./lib/auth";
import { loadCompanyContextForRun } from "./lib/company_context";
import { loadCompanyRules } from "./lib/company_rules";
import { loadCompanyValues } from "./lib/company_values";
import { evaluateCompetencyAnswer } from "./lib/competency";
import { MODEL_IDS } from "./lib/gateway";
import { hasWeb } from "./lib/integrations";
import { knowledgeTools } from "./lib/knowledge_runner";
import { loadKnowledgeForRun } from "./lib/knowledge_store";
import { buildSystemPrompt } from "./lib/prompt";
import { toSkillBodies } from "./lib/skills";
import { newStreamState, streamReply } from "./lib/stream_run";
import { cleanText } from "./lib/validation";

const MAX_LINEAGE_ITEMS = 100;
const MAX_CHECKS = 50;

export const recordLineage = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.optional(v.id("users")),
    actorName: v.optional(v.string()),
    agentId: v.optional(v.id("agents")),
    agentName: v.optional(v.string()),
    roomId: v.optional(v.id("rooms")),
    action: v.string(),
    summary: v.string(),
    outcome: lineageOutcome,
    resultNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let actorName = args.actorName?.trim();
    if (!actorName && args.userId) {
      const user = await ctx.db.get("users", args.userId);
      const settings = await ctx.db
        .query("userSettings")
        .withIndex("by_user", (q) => q.eq("userId", args.userId!))
        .unique();
      actorName = settings?.displayName?.trim() || user?.name?.trim() || user?.email?.trim() || "Team Member";
    }
    let agentName = args.agentName?.trim();
    if (!agentName && args.agentId) {
      const agent = await ctx.db.get("agents", args.agentId);
      agentName = agent?.name;
    }
    return await ctx.db.insert("decisionLineage", {
      workspaceId: args.workspaceId,
      userId: args.userId,
      actorName: actorName || "System",
      agentId: args.agentId,
      agentName: agentName || undefined,
      roomId: args.roomId,
      action: args.action.trim().slice(0, 60),
      summary: args.summary.trim().slice(0, 240),
      outcome: args.outcome,
      resultNote: args.resultNote?.trim().slice(0, 240) || undefined,
      createdAt: new Date().toISOString(),
    });
  },
});

export const listLineage = query({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const entries = await ctx.db
      .query("decisionLineage")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(MAX_LINEAGE_ITEMS);
    if (!args.agentId) return entries;
    const agent = await ctx.db.get("agents", args.agentId);
    const agentName = agent?.name;
    return entries.filter(
      (e) => e.agentId === args.agentId || (e.agentId === undefined && agentName !== undefined && e.agentName === agentName),
    );
  },
});

export const listChecks = query({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const [checks, agents] = await Promise.all([
      ctx.db
        .query("competencyChecks")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .order("desc")
        .take(MAX_CHECKS),
      ctx.db
        .query("agents")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(100),
    ]);
    const filtered = args.agentId ? checks.filter((c) => c.agentId === args.agentId) : checks;
    const agentById = new Map(agents.map((a) => [a._id, a]));
    return filtered.map((c) => {
      const agent = agentById.get(c.agentId);
      return {
        ...c,
        agentName: agent?.name ?? "Unknown agent",
        agentColor: agent?.color ?? "vermilion",
      };
    });
  },
});

export const createCheck = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    question: v.string(),
    expectedKeywords: v.array(v.string()),
    shouldAbstain: v.boolean(),
  },
  handler: async (ctx, args): Promise<Id<"competencyChecks">> => {
    await requireMember(ctx, args.workspaceId);
    const agent = await ctx.db.get("agents", args.agentId);
    if (!agent || agent.workspaceId !== args.workspaceId) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Agent not found in this company" });
    }
    const existing = await ctx.db
      .query("competencyChecks")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(MAX_CHECKS);
    if (existing.length >= MAX_CHECKS) {
      throw new ConvexError({ code: "BAD_REQUEST", message: `Limit of ${MAX_CHECKS} accuracy checks reached` });
    }
    const question = cleanText(args.question, "Question", { min: 3, max: 400 });
    const expectedKeywords = args.shouldAbstain
      ? []
      : args.expectedKeywords
          .map((k) => k.trim().slice(0, 80))
          .filter((k) => k.length > 0)
          .slice(0, 10);
    return await ctx.db.insert("competencyChecks", {
      workspaceId: args.workspaceId,
      agentId: agent._id,
      question,
      expectedKeywords,
      shouldAbstain: args.shouldAbstain,
    });
  },
});

export const removeCheck = mutation({
  args: { checkId: v.id("competencyChecks") },
  handler: async (ctx, args) => {
    const check = await ctx.db.get("competencyChecks", args.checkId);
    if (!check) throw new ConvexError({ code: "NOT_FOUND", message: "Check not found" });
    await requireMember(ctx, check.workspaceId);
    await ctx.db.delete("competencyChecks", args.checkId);
    return null;
  },
});

export const getCheckRunData = internalQuery({
  args: { checkId: v.id("competencyChecks"), userId: v.id("users") },
  handler: async (
    ctx,
    args,
  ): Promise<{
    workspaceId: Id<"workspaces">;
    agentName: string;
    question: string;
    expectedKeywords: string[];
    shouldAbstain: boolean;
    trace: RunTrace;
  } | null> => {
    const check = await ctx.db.get("competencyChecks", args.checkId);
    if (!check) return null;
    const membership = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", check.workspaceId).eq("userId", args.userId),
      )
      .unique();
    if (!membership) return null;
    const agent = await ctx.db.get("agents", check.agentId);
    if (!agent || agent.workspaceId !== check.workspaceId) return null;

    const config = pickConfig(agent);
    const [companyRules, companyValues, companyCtx, knowledge, workspaceDefaults] = await Promise.all([
      loadCompanyRules(ctx, check.workspaceId),
      loadCompanyValues(ctx, check.workspaceId),
      loadCompanyContextForRun(ctx, check.workspaceId, args.userId),
      loadKnowledgeForRun(ctx, check.workspaceId, agent._id),
      loadWorkspaceSettings(ctx, check.workspaceId),
    ]);
    const effective = resolveEffectiveSettings(config, workspaceDefaults);
    if (!companyCtx.trace.canEditSharedMemory && knowledge.prompt && knowledge.trace) {
      knowledge.prompt = { ...knowledge.prompt, memory: false };
      knowledge.trace = { ...knowledge.trace, memory: false };
    }
    const systemPrompt = buildSystemPrompt({
      agentName: agent.name,
      config,
      companyRules,
      companyValues,
      companyContext: companyCtx.promptBlock,
      knowledge: knowledge.prompt,
    });
    return {
      workspaceId: check.workspaceId,
      agentName: agent.name,
      question: check.question,
      expectedKeywords: check.expectedKeywords,
      shouldAbstain: check.shouldAbstain,
      trace: {
        model: MODEL_IDS[effective.model],
        systemPrompt,
        contextMessages: 0,
        skills: toSkillBodies(config.skills),
        webEnabled: hasWeb(config.integrations),
        knowledge: knowledge.trace,
        company: companyCtx.trace,
      },
    };
  },
});

export const saveCheckResult = internalMutation({
  args: {
    checkId: v.id("competencyChecks"),
    status: checkStatus,
    answer: v.optional(v.string()),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const check = await ctx.db.get("competencyChecks", args.checkId);
    if (!check) return null;
    await ctx.db.patch("competencyChecks", args.checkId, {
      lastStatus: args.status,
      ...(args.answer !== undefined ? { lastAnswer: args.answer.slice(0, 4000) } : {}),
      ...(args.reason !== undefined ? { lastReason: args.reason.slice(0, 300) } : {}),
      lastCheckedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const runCheck = action({
  args: { checkId: v.id("competencyChecks") },
  handler: async (ctx, args): Promise<{ status: "pass" | "fail"; reason: string; answer: string }> => {
    const user = await ctx.runQuery(api.users.getCurrentUser, {});
    if (!user) {
      throw new ConvexError({ code: "UNAUTHENTICATED", message: "You need to sign in first" });
    }
    const data = await ctx.runQuery(internal.governance.getCheckRunData, {
      checkId: args.checkId,
      userId: user._id,
    });
    if (!data) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Accuracy check not found or access denied" });
    }

    await ctx.runMutation(internal.governance.saveCheckResult, {
      checkId: args.checkId,
      status: "running",
      reason: "Running live verification against active SOPs and knowledge...",
    });

    const state = newStreamState();
    try {
      await streamReply({
        state,
        model: data.trace.model,
        messages: [
          { role: "system", content: data.trace.systemPrompt },
          { role: "user", content: data.question },
        ],
        onFlush: async () => true,
        skills: data.trace.skills,
        webEnabled: data.trace.webEnabled,
        knowledge: knowledgeTools(ctx, data.trace),
      });
    } catch (error) {
      const reason = error instanceof Error ? `Run error: ${error.message}` : "AI check run failed";
      await ctx.runMutation(internal.governance.saveCheckResult, {
        checkId: args.checkId,
        status: "fail",
        answer: state.content,
        reason,
      });
      await ctx.runMutation(internal.governance.recordLineage, {
        workspaceId: data.workspaceId,
        userId: user._id,
        agentName: data.agentName,
        action: "run_competency_check",
        summary: data.question,
        outcome: "error",
        resultNote: reason,
      });
      return { status: "fail", reason, answer: state.content };
    }

    const evaluation = evaluateCompetencyAnswer({
      answer: state.content,
      expectedKeywords: data.expectedKeywords,
      shouldAbstain: data.shouldAbstain,
    });
    await ctx.runMutation(internal.governance.saveCheckResult, {
      checkId: args.checkId,
      status: evaluation.status,
      answer: state.content,
      reason: evaluation.reason,
    });
    await ctx.runMutation(internal.governance.recordLineage, {
      workspaceId: data.workspaceId,
      userId: user._id,
      agentName: data.agentName,
      action: "run_competency_check",
      summary: data.question,
      outcome: evaluation.status === "pass" ? "allowed" : "error",
      resultNote: evaluation.reason,
    });
    return { status: evaluation.status, reason: evaluation.reason, answer: state.content };
  },
});
