import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getCurrentUser, requireAdminRole, requireMember, requireUser } from "./lib/auth";
import { clampLimit, cleanConfig, CONFIG_LIMITS, DEFAULT_CONFIG } from "./lib/agent_config";
import { assertWithinLimit } from "./lib/billing";
import { RULE_LIMITS } from "./lib/company_rules";
import { VALUE_LIMITS } from "./lib/company_values";
import { findCompanyTemplate } from "./lib/templates";
import { loadWorkspaceSettings } from "./lib/workspace_settings";
import { cleanText } from "./lib/validation";
import { agentModel } from "./schema/agents";
import { ensureChiefOfStaffForWorkspace } from "./agents";
import { isChiefOfStaff } from "./lib/chief_of_staff";

async function seedCompanyTemplate(
  ctx: MutationCtx,
  {
    workspaceId,
    templateId,
  }: {
    workspaceId: Id<"workspaces">;
    templateId: string;
  },
) {
  const template = findCompanyTemplate(templateId);
  if (!template) {
    throw new ConvexError({ code: "BAD_REQUEST", message: "Unknown company template" });
  }

  const [existingValues, existingSops, existingRules, existingAgents, settings] = await Promise.all([
    ctx.db.query("companyValues").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(50),
    ctx.db.query("sops").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(200),
    ctx.db.query("companyRules").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(100),
    ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(200),
    loadWorkspaceSettings(ctx, workspaceId),
  ]);

  const valueNames = new Set(existingValues.map((x) => x.name.trim().toLowerCase()));
  const sopTitles = new Set(existingSops.map((x) => x.title.trim().toLowerCase()));
  const ruleTitles = new Set(existingRules.map((x) => x.title.trim().toLowerCase()));
  const agentNames = new Set(existingAgents.map((x) => x.name.trim().toLowerCase()));

  let addedValues = 0;
  let valueCount = existingValues.length;
  for (const val of template.values) {
    if (valueCount >= VALUE_LIMITS.maxValues) break;
    if (valueNames.has(val.name.trim().toLowerCase())) continue;
    await ctx.db.insert("companyValues", {
      workspaceId,
      name: cleanText(val.name, "Name", { min: 1, max: VALUE_LIMITS.name }),
      description: cleanText(val.description, "Description", { min: 1, max: VALUE_LIMITS.description }),
    });
    valueNames.add(val.name.trim().toLowerCase());
    valueCount += 1;
    addedValues += 1;
  }

  let addedSops = 0;
  for (const sop of template.sops) {
    if (sopTitles.has(sop.title.trim().toLowerCase())) continue;
    await ctx.db.insert("sops", {
      workspaceId,
      title: cleanText(sop.title, "Title", { min: 1, max: 120 }),
      department: cleanText(sop.department, "Department", { max: 100 }) || undefined,
      status: "draft",
      body: cleanText(sop.body, "Procedure", { max: 20000 }),
    });
    sopTitles.add(sop.title.trim().toLowerCase());
    addedSops += 1;
  }

  let addedRules = 0;
  let ruleCount = existingRules.length;
  for (const rule of template.rules) {
    if (ruleCount >= RULE_LIMITS.maxRules) break;
    if (ruleTitles.has(rule.title.trim().toLowerCase())) continue;
    await ctx.db.insert("companyRules", {
      workspaceId,
      title: cleanText(rule.title, "Title", { min: 1, max: RULE_LIMITS.title }),
      text: cleanText(rule.text, "Rule", { min: 1, max: RULE_LIMITS.text }),
      enabled: true,
    });
    ruleTitles.add(rule.title.trim().toLowerCase());
    ruleCount += 1;
    addedRules += 1;
  }

  let addedAgents = 0;
  let agentCount = existingAgents.filter((a) => !isChiefOfStaff(a)).length;
  for (const agentSpec of template.agents) {
    if (agentNames.has(agentSpec.name.trim().toLowerCase())) continue;
    await assertWithinLimit(ctx, workspaceId, "agents", agentCount);
    const config = cleanConfig({
      ...DEFAULT_CONFIG,
      useWorkspaceDefaults: true,
      model: settings.defaultModel,
      maxRunsPerDay: settings.defaultMaxRunsPerDay,
      maxStepsPerRun: settings.defaultMaxStepsPerRun,
      description: agentSpec.description,
      instructions: agentSpec.instructions,
      starterPrompts: agentSpec.starterPrompts,
      tags: agentSpec.tags,
    });
    await ctx.db.insert("agents", {
      workspaceId,
      name: cleanText(agentSpec.name, "Agent name", { min: 1, max: 60 }),
      color: agentSpec.color,
      ...config,
    });
    agentNames.add(agentSpec.name.trim().toLowerCase());
    agentCount += 1;
    addedAgents += 1;
  }

  return { templateName: template.name, addedValues, addedSops, addedRules, addedAgents };
}

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const memberships = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(50);
    const workspaces = await Promise.all(
      memberships.map(async (m) => {
        const ws = await ctx.db.get("workspaces", m.workspaceId);
        return ws ? { _id: ws._id, name: ws.name, role: m.role } : null;
      }),
    );
    return workspaces.filter((w) => w !== null);
  },
});

export const get = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const ws = await ctx.db.get("workspaces", args.workspaceId);
    if (!ws) return null;
    return { _id: ws._id, name: ws.name, role: membership.role };
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    templateId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const name = cleanText(args.name, "Workspace name", { min: 1, max: 60 });
    const workspaceId = await ctx.db.insert("workspaces", {
      name,
      ownerId: user._id,
    });
    await ctx.db.insert("workspaceMembers", {
      workspaceId,
      userId: user._id,
      role: "owner",
    });
    await ensureChiefOfStaffForWorkspace(ctx, workspaceId, user._id);
    if (args.templateId && args.templateId !== "blank") {
      await seedCompanyTemplate(ctx, { workspaceId, templateId: args.templateId });
    }
    return workspaceId;
  },
});

export const rename = mutation({
  args: { workspaceId: v.id("workspaces"), name: v.string() },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    const name = cleanText(args.name, "Company name", { min: 1, max: 60 });
    await ctx.db.patch("workspaces", args.workspaceId, { name });
    return name;
  },
});

export const stripWorkspaceSuffixes = internalMutation({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("workspaces").collect();
    const updated: Array<{ id: string; from: string; to: string }> = [];
    for (const ws of all) {
      const cleaned = ws.name.replace(/\s+workspace$/i, "").trim();
      if (cleaned && cleaned !== ws.name) {
        await ctx.db.patch("workspaces", ws._id, { name: cleaned });
        updated.push({ id: ws._id, from: ws.name, to: cleaned });
      }
    }
    return updated;
  },
});

export const applyTemplate = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    templateId: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const result = await seedCompanyTemplate(ctx, {
      workspaceId: args.workspaceId,
      templateId: args.templateId,
    });
    const userSettings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    const actorName =
      userSettings?.displayName?.trim() || user.name?.trim() || user.email?.trim() || "Team Member";
    await ctx.db.insert("decisionLineage", {
      workspaceId: args.workspaceId,
      userId: user._id,
      actorName,
      action: "apply_company_template",
      summary: `Applied ${result.templateName} starter pack (${result.addedAgents} agents, ${result.addedSops} SOPs, ${result.addedRules} rules, ${result.addedValues} values).`.slice(0, 240),
      outcome: "allowed",
      createdAt: new Date().toISOString(),
    });
    return result;
  },
});

export const getDefaults = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await loadWorkspaceSettings(ctx, args.workspaceId);
  },
});

export const saveDefaults = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    defaultModel: agentModel,
    defaultMaxRunsPerDay: v.number(),
    defaultMaxStepsPerRun: v.number(),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const next = {
      defaultModel: args.defaultModel,
      defaultMaxRunsPerDay: clampLimit(
        args.defaultMaxRunsPerDay,
        "Default runs per day",
        CONFIG_LIMITS.runsPerDay,
      ),
      defaultMaxStepsPerRun: clampLimit(
        args.defaultMaxStepsPerRun,
        "Default steps per run",
        CONFIG_LIMITS.stepsPerRun,
      ),
    };
    const existing = await ctx.db
      .query("workspaceSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    if (existing) {
      await ctx.db.patch("workspaceSettings", existing._id, next);
    } else {
      await ctx.db.insert("workspaceSettings", {
        workspaceId: args.workspaceId,
        ...next,
      });
    }
    return next;
  },
});
