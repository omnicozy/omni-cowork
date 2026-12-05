import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getCurrentUser, requireAdminRole, requireEditorRole, requireMember, requireOwner, requireUser } from "./lib/auth";
import { clampLimit, cleanConfig, CONFIG_LIMITS, DEFAULT_CONFIG } from "./lib/agent_config";
import { assertWithinLimit } from "./lib/billing";
import { RULE_LIMITS } from "./lib/company_rules";
import { findCompanyTemplate } from "./lib/templates";
import { loadWorkspaceSettings } from "./lib/workspace_settings";
import { cleanText } from "./lib/validation";
import { agentModel } from "./schema/agents";
import { ensureChiefOfStaffForWorkspace } from "./agents";
import { isChiefOfStaff, isSystemAgent } from "./lib/chief_of_staff";
import { ensureMarketingStrategist } from "./marketing";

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

  const [existingSops, existingRules, existingAgents, settings] = await Promise.all([
    ctx.db.query("sops").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(200),
    ctx.db.query("companyRules").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(100),
    ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(200),
    loadWorkspaceSettings(ctx, workspaceId),
  ]);

  const sopTitles = new Set(existingSops.map((x) => x.title.trim().toLowerCase()));
  const ruleTitles = new Set(existingRules.map((x) => x.title.trim().toLowerCase()));
  const agentNames = new Set(existingAgents.map((x) => x.name.trim().toLowerCase()));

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
  let agentCount = existingAgents.filter((a) => !isSystemAgent(a)).length;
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

  return { templateName: template.name, addedSops, addedRules, addedAgents };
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
    return {
      _id: ws._id,
      name: ws.name,
      role: membership.role,
      industry: ws.industry ?? "agency",
      customerType: ws.customerType ?? "both",
      enabledModules: ws.enabledModules,
    };
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    templateId: v.optional(v.string()),
    customerType: v.optional(v.union(v.literal("b2c"), v.literal("b2b"), v.literal("both"))),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const name = cleanText(args.name, "Workspace name", { min: 1, max: 60 });
    const workspaceId = await ctx.db.insert("workspaces", {
      name,
      ownerId: user._id,
      industry: args.templateId ?? "blank",
      customerType: args.customerType ?? "both",
    });
    await ctx.db.insert("workspaceMembers", {
      workspaceId,
      userId: user._id,
      role: "owner",
    });
    await ensureChiefOfStaffForWorkspace(ctx, workspaceId, user._id);
    await ensureMarketingStrategist(ctx, workspaceId);
    if (args.templateId && args.templateId !== "blank") {
      await seedCompanyTemplate(ctx, { workspaceId, templateId: args.templateId });
    }
    return workspaceId;
  },
});

export const updateProfile = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    industry: v.optional(v.string()),
    customerType: v.optional(v.union(v.literal("b2c"), v.literal("b2b"), v.literal("both"))),
    enabledModules: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    await ctx.db.patch("workspaces", args.workspaceId, {
      ...(args.industry !== undefined ? { industry: args.industry } : {}),
      ...(args.customerType !== undefined ? { customerType: args.customerType } : {}),
      ...(args.enabledModules !== undefined ? { enabledModules: args.enabledModules } : {}),
    });
    return null;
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

export const applyTemplate = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    templateId: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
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
      summary: `Applied ${result.templateName} starter pack (${result.addedAgents} agents, ${result.addedSops} SOPs, ${result.addedRules} rules).`.slice(0, 240),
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
    await requireEditorRole(ctx, args.workspaceId);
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

const PURGE_BATCH = 100;

async function deleteRows<
  T extends
    | "agentVersions"
    | "agentRunCounters"
    | "testMessages"
    | "testSessions"
    | "agentChunks"
    | "agentDocs"
    | "agentMemories"
    | "autoImproveSettings"
    | "agentImprovements"
    | "agentHandoffs"
    | "contactProfiles"
    | "projectBoardBlocks"
    | "projectCanvasItems"
    | "knowledgeChunks"
    | "knowledgeDocs"
    | "knowledgeSettings"
    | "companyMemories"
    | "userMemories"
    | "sops"
    | "companyRules"
    | "assistantMessages"
    | "onboardingProgress"
    | "whatsappMessages"
    | "agentChannelOverrides"
    | "whatsappChannels"
    | "workspaceConnections"
    | "oauthStates"
    | "decisionLineage"
    | "competencyChecks"
    | "discoverySessions"
    | "companyPromotionRequests"
    | "meetingBlocks"
    | "meetingThreads"
    | "meetingViews"
    | "meetingMessages"
    | "meetings"
    | "meetingVault"
    | "workspaceSettings"
    | "workspaceBilling"
    | "usageCounters"
    | "workspaceMembers"
    | "workspaceInvites",
>(ctx: MutationCtx, table: T, rows: Array<{ _id: Id<T> }>, limit = PURGE_BATCH): Promise<boolean> {
  for (const row of rows) {
    await ctx.db.delete(table, row._id);
  }
  return rows.length >= limit;
}

/**
 * Owner-only: permanently removes a company workspace after exact-name confirmation.
 * Cancels active subscriptions and disconnects channels immediately, removes membership
 * access, and schedules batched cleanup of all workspace data while preserving billing/audit logs.
 */
export const remove = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    confirmName: v.string(),
  },
  handler: async (ctx, args) => {
    await requireOwner(ctx, args.workspaceId);
    const ws = await ctx.db.get("workspaces", args.workspaceId);
    if (!ws) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Company not found." });
    }
    if (args.confirmName.trim() !== ws.name.trim()) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Company name does not match." });
    }

    const now = new Date().toISOString();
    const subs = await ctx.db
      .query("saasSubscriptions")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(10);
    for (const sub of subs) {
      if (sub.status !== "canceled") {
        await ctx.db.patch("saasSubscriptions", sub._id, {
          status: "canceled",
          updatedAt: now,
        });
      }
    }

    const channels = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(50);
    for (const channel of channels) {
      await ctx.db.patch("whatsappChannels", channel._id, {
        status: "disconnected",
        autoReplyEnabled: false,
        updatedAt: now,
      });
    }

    const [members, invites] = await Promise.all([
      ctx.db
        .query("workspaceMembers")
        .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", args.workspaceId))
        .take(200),
      ctx.db
        .query("workspaceInvites")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(200),
    ]);
    await deleteRows(ctx, "workspaceMembers", members, 200);
    await deleteRows(ctx, "workspaceInvites", invites, 200);
    await ctx.db.delete("workspaces", ws._id);

    await ctx.scheduler.runAfter(0, internal.workspaces.purgeDeletedWorkspace, {
      workspaceId: args.workspaceId,
    });
    return { deletedName: ws.name };
  },
});

/** Batched background cleanup for all non-billing data owned by a deleted workspace. */
export const purgeDeletedWorkspace = internalMutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args): Promise<null> => {
    let hasMore = false;
    const wsId = args.workspaceId;

    // 1. Agents and their child records.
    const agentBatch = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", wsId))
      .take(20);
    if (agentBatch.length === 20) hasMore = true;
    for (const agent of agentBatch) {
      const [
        versions,
        counters,
        sessions,
        agentDocs,
        agentMemories,
        autoImprove,
        improvements,
        handoffs,
        contacts,
      ] = await Promise.all([
        ctx.db.query("agentVersions").withIndex("by_agent_and_version", (q) => q.eq("agentId", agent._id)).take(PURGE_BATCH),
        ctx.db.query("agentRunCounters").withIndex("by_agent_and_day", (q) => q.eq("agentId", agent._id)).take(PURGE_BATCH),
        ctx.db.query("testSessions").withIndex("by_agent_and_user_and_last_message", (q) => q.eq("agentId", agent._id)).take(20),
        ctx.db.query("agentDocs").withIndex("by_agent", (q) => q.eq("agentId", agent._id)).take(20),
        ctx.db.query("agentMemories").withIndex("by_agent", (q) => q.eq("agentId", agent._id)).take(PURGE_BATCH),
        ctx.db.query("autoImproveSettings").withIndex("by_agent", (q) => q.eq("agentId", agent._id)).take(20),
        ctx.db.query("agentImprovements").withIndex("by_agent", (q) => q.eq("agentId", agent._id)).take(PURGE_BATCH),
        ctx.db.query("agentHandoffs").withIndex("by_source_agent", (q) => q.eq("sourceAgentId", agent._id)).take(20),
        ctx.db.query("contactProfiles").withIndex("by_agent_and_jid", (q) => q.eq("agentId", agent._id)).take(PURGE_BATCH),
      ]);

      let agentHasChildMore = false;
      for (const session of sessions) {
        const msgs = await ctx.db
          .query("testMessages")
          .withIndex("by_session", (q) => q.eq("sessionId", session._id))
          .take(PURGE_BATCH);
        if (await deleteRows(ctx, "testMessages", msgs)) agentHasChildMore = true;
        else await ctx.db.delete("testSessions", session._id);
      }
      if (sessions.length === 20) agentHasChildMore = true;

      for (const doc of agentDocs) {
        const chunks = await ctx.db
          .query("agentChunks")
          .withIndex("by_doc", (q) => q.eq("docId", doc._id))
          .take(PURGE_BATCH);
        if (await deleteRows(ctx, "agentChunks", chunks)) {
          agentHasChildMore = true;
        } else {
          if (doc.storageId) await ctx.storage.delete(doc.storageId).catch(() => {});
          await ctx.db.delete("agentDocs", doc._id);
        }
      }
      if (agentDocs.length === 20) agentHasChildMore = true;

      if (await deleteRows(ctx, "agentVersions", versions)) agentHasChildMore = true;
      if (await deleteRows(ctx, "agentRunCounters", counters)) agentHasChildMore = true;
      if (await deleteRows(ctx, "agentMemories", agentMemories)) agentHasChildMore = true;
      if (await deleteRows(ctx, "autoImproveSettings", autoImprove, 20)) agentHasChildMore = true;
      if (await deleteRows(ctx, "agentImprovements", improvements)) agentHasChildMore = true;
      if (await deleteRows(ctx, "agentHandoffs", handoffs, 20)) agentHasChildMore = true;
      if (await deleteRows(ctx, "contactProfiles", contacts)) agentHasChildMore = true;

      if (agentHasChildMore) {
        hasMore = true;
      } else {
        await ctx.db.delete("agents", agent._id);
      }
    }

    // 2. Rooms & canvas blocks (delegate rest of room subtree to rooms.purge).
    const roomBatch = await ctx.db
      .query("rooms")
      .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", wsId))
      .take(20);
    if (roomBatch.length === 20) hasMore = true;
    for (const room of roomBatch) {
      const canvasItems = await ctx.db
        .query("projectCanvasItems")
        .withIndex("by_room", (q) => q.eq("roomId", room._id))
        .take(50);
      let roomCanvasMore = false;
      for (const item of canvasItems) {
        const blocks = await ctx.db
          .query("projectBoardBlocks")
          .withIndex("by_canvas_item", (q) => q.eq("canvasItemId", item._id))
          .take(PURGE_BATCH);
        for (const b of blocks) {
          if (b.fileStorageId) await ctx.storage.delete(b.fileStorageId).catch(() => {});
        }
        if (await deleteRows(ctx, "projectBoardBlocks", blocks)) roomCanvasMore = true;
        else await ctx.db.delete("projectCanvasItems", item._id);
      }
      if (canvasItems.length === 50 || roomCanvasMore) {
        hasMore = true;
      } else {
        await ctx.db.delete("rooms", room._id);
        await ctx.scheduler.runAfter(0, internal.rooms.purge, { roomId: room._id });
      }
    }

    // 3. Knowledge docs & chunks.
    const kDocs = await ctx.db
      .query("knowledgeDocs")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", wsId))
      .take(20);
    if (kDocs.length === 20) hasMore = true;
    for (const doc of kDocs) {
      const chunks = await ctx.db
        .query("knowledgeChunks")
        .withIndex("by_doc", (q) => q.eq("docId", doc._id))
        .take(PURGE_BATCH);
      if (await deleteRows(ctx, "knowledgeChunks", chunks)) {
        hasMore = true;
      } else {
        if (doc.storageId) await ctx.storage.delete(doc.storageId).catch(() => {});
        await ctx.db.delete("knowledgeDocs", doc._id);
      }
    }

    // 4. WhatsApp channels, overrides & messages.
    const waChannels = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", wsId))
      .take(20);
    if (waChannels.length === 20) hasMore = true;
    for (const ch of waChannels) {
      const [msgs, overrides] = await Promise.all([
        ctx.db
          .query("whatsappMessages")
          .withIndex("by_channel", (q) => q.eq("channelId", ch._id))
          .take(PURGE_BATCH),
        ctx.db
          .query("agentChannelOverrides")
          .withIndex("by_channel", (q) => q.eq("channelId", ch._id))
          .take(PURGE_BATCH),
      ]);
      const anyMsgs = await deleteRows(ctx, "whatsappMessages", msgs);
      const anyOverrides = await deleteRows(ctx, "agentChannelOverrides", overrides);
      if (anyMsgs || anyOverrides) {
        hasMore = true;
      } else {
        await ctx.db.delete("whatsappChannels", ch._id);
      }
    }

    // 5. Legacy meetings & sub-tables.
    const meetings = await ctx.db
      .query("meetings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", wsId))
      .take(20);
    if (meetings.length === 20) hasMore = true;
    for (const m of meetings) {
      const [blocks, threads, views, messages] = await Promise.all([
        ctx.db.query("meetingBlocks").withIndex("by_meeting", (q) => q.eq("meetingId", m._id)).take(PURGE_BATCH),
        ctx.db.query("meetingThreads").withIndex("by_meeting", (q) => q.eq("meetingId", m._id)).take(PURGE_BATCH),
        ctx.db.query("meetingViews").withIndex("by_meeting", (q) => q.eq("meetingId", m._id)).take(PURGE_BATCH),
        ctx.db.query("meetingMessages").withIndex("by_meeting", (q) => q.eq("meetingId", m._id)).take(PURGE_BATCH),
      ]);
      for (const b of blocks) {
        if (b.fileStorageId) await ctx.storage.delete(b.fileStorageId).catch(() => {});
      }
      const anyChild =
        (await deleteRows(ctx, "meetingBlocks", blocks)) ||
        (await deleteRows(ctx, "meetingThreads", threads)) ||
        (await deleteRows(ctx, "meetingViews", views)) ||
        (await deleteRows(ctx, "meetingMessages", messages));
      if (anyChild) {
        hasMore = true;
      } else {
        await ctx.db.delete("meetings", m._id);
      }
    }

    // 6. Remaining flat workspace-scoped tables (preserving financial/audit tables).
    const flatResults = await Promise.all([
      ctx.db.query("knowledgeSettings").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("companyMemories").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("userMemories").withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("sops").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("companyRules").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("assistantMessages").withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("onboardingProgress").withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("workspaceConnections").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("decisionLineage").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("competencyChecks").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("discoverySessions").withIndex("by_workspace_and_mode", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("companyPromotionRequests").withIndex("by_workspace_and_status", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("meetingVault").withIndex("by_workspace_and_archived", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("workspaceSettings").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("workspaceBilling").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("usageCounters").withIndex("by_workspace_and_month", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("workspaceMembers").withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("workspaceInvites").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
      ctx.db.query("oauthStates").withIndex("by_workspace", (q) => q.eq("workspaceId", wsId)).take(PURGE_BATCH),
    ]);

    const flatChecks = await Promise.all([
      deleteRows(ctx, "knowledgeSettings", flatResults[0]),
      deleteRows(ctx, "companyMemories", flatResults[1]),
      deleteRows(ctx, "userMemories", flatResults[2]),
      deleteRows(ctx, "sops", flatResults[3]),
      deleteRows(ctx, "companyRules", flatResults[4]),
      deleteRows(ctx, "assistantMessages", flatResults[5]),
      deleteRows(ctx, "onboardingProgress", flatResults[6]),
      deleteRows(ctx, "workspaceConnections", flatResults[7]),
      deleteRows(ctx, "decisionLineage", flatResults[8]),
      deleteRows(ctx, "competencyChecks", flatResults[9]),
      deleteRows(ctx, "discoverySessions", flatResults[10]),
      deleteRows(ctx, "companyPromotionRequests", flatResults[11]),
      deleteRows(ctx, "meetingVault", flatResults[12]),
      deleteRows(ctx, "workspaceSettings", flatResults[13]),
      deleteRows(ctx, "workspaceBilling", flatResults[14]),
      deleteRows(ctx, "usageCounters", flatResults[15]),
      deleteRows(ctx, "workspaceMembers", flatResults[16]),
      deleteRows(ctx, "workspaceInvites", flatResults[17]),
      deleteRows(ctx, "oauthStates", flatResults[18]),
    ]);
    if (flatChecks.some(Boolean)) hasMore = true;

    if (hasMore) {
      await ctx.scheduler.runAfter(0, internal.workspaces.purgeDeletedWorkspace, {
        workspaceId: wsId,
      });
    }
    return null;
  },
});
