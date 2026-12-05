import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdminRole, requireAgentAccess, requireEditorRole, requireMember } from "./lib/auth";
import { cleanText } from "./lib/validation";
import { cleanConfig, DEFAULT_CONFIG, pickConfig, sameConfig } from "./lib/agent_config";
import {
  CHIEF_OF_STAFF_COLOR,
  CHIEF_OF_STAFF_CORE_INSTRUCTIONS,
  CHIEF_OF_STAFF_DEFAULT_NAME,
  CHIEF_OF_STAFF_DESCRIPTION,
  CHIEF_OF_STAFF_ROLE,
  CHIEF_OF_STAFF_STARTER_PROMPTS,
  GROWTH_ASSISTANT_CORE_INSTRUCTIONS,
  isChiefOfStaff,
  isLoungeBartender,
  isMarketingStrategist,
  isSystemAgent,
} from "./lib/chief_of_staff";
import { agentConfig } from "./schema/agents";
import { removeAgentFromRooms } from "./rooms";
import { assertWithinLimit } from "./lib/billing";
import { loadWorkspaceSettings } from "./lib/workspace_settings";
import { ensureMarketingStrategist } from "./marketing";

const AGENT_COLORS = ["vermilion", "teal", "indigo", "amber", "rose", "olive"];
const MAX_AGENTS_LISTED = 200;
const MAX_VERSIONS_LISTED = 50;

export async function ensureChiefOfStaffForWorkspace(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  actorUserId?: Id<"users">,
): Promise<Id<"agents">> {
  const existingAgents = await ctx.db
    .query("agents")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .take(MAX_AGENTS_LISTED);
  const existing = existingAgents.find((a) => isChiefOfStaff(a));
  if (existing) {
    return existing._id;
  }

  const settings = await loadWorkspaceSettings(ctx, workspaceId);
  const config = cleanConfig({
    ...DEFAULT_CONFIG,
    useWorkspaceDefaults: true,
    model: settings.defaultModel,
    maxRunsPerDay: settings.defaultMaxRunsPerDay,
    maxStepsPerRun: settings.defaultMaxStepsPerRun,
    description: CHIEF_OF_STAFF_DESCRIPTION,
    instructions: CHIEF_OF_STAFF_CORE_INSTRUCTIONS,
    starterPrompts: CHIEF_OF_STAFF_STARTER_PROMPTS,
    tags: ["chief-of-staff", "built-in"],
    enabled: true,
  });

  const agentId = await ctx.db.insert("agents", {
    workspaceId,
    name: CHIEF_OF_STAFF_DEFAULT_NAME,
    color: CHIEF_OF_STAFF_COLOR,
    systemRole: CHIEF_OF_STAFF_ROLE,
    latestVersion: actorUserId ? 1 : undefined,
    ...config,
  });

  if (actorUserId) {
    await ctx.db.insert("agentVersions", {
      agentId,
      version: 1,
      config,
      publishedAt: new Date().toISOString(),
      publishedBy: actorUserId,
    });
  }

  return agentId;
}

export const ensureChiefOfStaff = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const cosId = await ensureChiefOfStaffForWorkspace(ctx, args.workspaceId, user._id);
    await ensureMarketingStrategist(ctx, args.workspaceId);
    return cosId;
  },
});

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const agents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(MAX_AGENTS_LISTED);
    const workforceAgents = agents.filter(
      (a) => a.scope !== "project" && !isLoungeBartender(a),
    );
    const sorted = [...workforceAgents].sort((a, b) => {
      const rank = (x: typeof a) => (isChiefOfStaff(x) ? 0 : isMarketingStrategist(x) ? 1 : 2);
      return rank(a) - rank(b);
    });
    return sorted.map((a) => ({
      _id: a._id,
      _creationTime: a._creationTime,
      name: a.name,
      description: a.description,
      model: a.model,
      tags: a.tags,
      enabled: a.enabled,
      color: a.color,
      systemRole: a.systemRole ?? null,
      latestVersion: a.latestVersion ?? null,
    }));
  },
});

export const listByProjectRoom = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) throw new ConvexError({ code: "NOT_FOUND", message: "Project room not found" });
    await requireMember(ctx, room.workspaceId);
    const agents = await ctx.db
      .query("agents")
      .withIndex("by_project_room", (q) => q.eq("projectRoomId", args.roomId))
      .take(MAX_AGENTS_LISTED);
    return agents.map((a) => ({
      _id: a._id,
      _creationTime: a._creationTime,
      name: a.name,
      description: a.description,
      model: a.model,
      tags: a.tags,
      enabled: a.enabled,
      color: a.color,
      scope: a.scope ?? "project",
      projectRoomId: a.projectRoomId ?? args.roomId,
      latestVersion: a.latestVersion ?? null,
    }));
  },
});

export const listProjectAgentsInWorkspace = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const agents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(MAX_AGENTS_LISTED);
    const projectAgents = agents.filter((a) => a.scope === "project");
    return await Promise.all(
      projectAgents.map(async (a) => {
        const room = a.projectRoomId ? await ctx.db.get("rooms", a.projectRoomId) : null;
        return {
          _id: a._id,
          name: a.name,
          color: a.color,
          projectRoomId: a.projectRoomId ?? null,
          roomName: room?.name ?? "Project",
          clientName: room?.clientName ?? null,
        };
      }),
    );
  },
});

export const get = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    const latest =
      agent.latestVersion === undefined
        ? null
        : await ctx.db
            .query("agentVersions")
            .withIndex("by_agent_and_version", (q) =>
              q.eq("agentId", agent._id).eq("version", agent.latestVersion ?? 0),
            )
            .unique();
    const hasUnpublishedChanges =
      latest === null || !sameConfig(latest.config, pickConfig(agent));
    return {
      ...agent,
      scope: agent.scope ?? "workspace",
      projectRoomId: agent.projectRoomId,
      hasUnpublishedChanges,
    };
  },
});

export const create = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    description: v.string(),
    instructions: v.optional(v.string()),
    starterPrompts: v.optional(v.array(v.string())),
    tags: v.optional(v.array(v.string())),
    color: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    const name = cleanText(args.name, "Agent name", { min: 1, max: 60 });
    const existing = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(MAX_AGENTS_LISTED);
    const customCount = existing.filter((a) => !isSystemAgent(a) && a.scope !== "project").length;
    await assertWithinLimit(ctx, args.workspaceId, "agents", customCount);
    const settings = await loadWorkspaceSettings(ctx, args.workspaceId);
    const config = cleanConfig({
      ...DEFAULT_CONFIG,
      useWorkspaceDefaults: true,
      model: settings.defaultModel,
      maxRunsPerDay: settings.defaultMaxRunsPerDay,
      maxStepsPerRun: settings.defaultMaxStepsPerRun,
      description: args.description,
      instructions: args.instructions ?? "",
      starterPrompts: args.starterPrompts ?? [],
      tags: args.tags ?? [],
    });
    const color =
      args.color && AGENT_COLORS.includes(args.color)
        ? args.color
        : AGENT_COLORS[Math.floor(Math.random() * AGENT_COLORS.length)];
    return await ctx.db.insert("agents", {
      workspaceId: args.workspaceId,
      name,
      color,
      scope: "workspace",
      ...config,
    });
  },
});

export const createInProjectRoom = mutation({
  args: {
    roomId: v.id("rooms"),
    name: v.string(),
    description: v.string(),
    instructions: v.optional(v.string()),
    color: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) throw new ConvexError({ code: "NOT_FOUND", message: "Project room not found" });
    await requireEditorRole(ctx, room.workspaceId);
    const name = cleanText(args.name, "Agent name", { min: 1, max: 60 });
    const settings = await loadWorkspaceSettings(ctx, room.workspaceId);
    const config = cleanConfig({
      ...DEFAULT_CONFIG,
      useWorkspaceDefaults: false,
      model: settings.defaultModel,
      maxRunsPerDay: settings.defaultMaxRunsPerDay,
      maxStepsPerRun: settings.defaultMaxStepsPerRun,
      description: args.description,
      instructions: args.instructions ?? "",
      starterPrompts: [],
      tags: room.clientName ? [room.clientName.toLowerCase().replace(/\s+/g, "-")] : [],
    });
    const color =
      args.color && AGENT_COLORS.includes(args.color)
        ? args.color
        : AGENT_COLORS[Math.floor(Math.random() * AGENT_COLORS.length)];
    return await ctx.db.insert("agents", {
      workspaceId: room.workspaceId,
      name,
      color,
      scope: "project",
      projectRoomId: room._id,
      ...config,
    });
  },
});

export const saveDraft = mutation({
  args: { agentId: v.id("agents"), config: agentConfig },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireEditorRole(ctx, agent.workspaceId);
    const cleaned = cleanConfig(args.config);
    if (isChiefOfStaff(agent)) {
      cleaned.enabled = true;
      if (!cleaned.instructions.includes(CHIEF_OF_STAFF_CORE_INSTRUCTIONS)) {
        const extra = cleaned.instructions.trim();
        cleaned.instructions = extra
          ? `${CHIEF_OF_STAFF_CORE_INSTRUCTIONS}\n\n${extra}`
          : CHIEF_OF_STAFF_CORE_INSTRUCTIONS;
      }
    } else if (isMarketingStrategist(agent)) {
      cleaned.enabled = true;
      if (!cleaned.instructions.includes(GROWTH_ASSISTANT_CORE_INSTRUCTIONS)) {
        const extra = cleaned.instructions.trim();
        cleaned.instructions = extra
          ? `${GROWTH_ASSISTANT_CORE_INSTRUCTIONS}\n\n${extra}`
          : GROWTH_ASSISTANT_CORE_INSTRUCTIONS;
      }
    }
    await ctx.db.patch("agents", args.agentId, cleaned);
    return null;
  },
});

export const publish = mutation({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    const { user } = await requireEditorRole(ctx, agent.workspaceId);
    const version = (agent.latestVersion ?? 0) + 1;
    await ctx.db.insert("agentVersions", {
      agentId: agent._id,
      version,
      config: pickConfig(agent),
      publishedAt: new Date().toISOString(),
      publishedBy: user._id,
    });
    await ctx.db.patch("agents", agent._id, { latestVersion: version });
    return version;
  },
});

export const listVersions = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await requireAgentAccess(ctx, args.agentId);
    const versions = await ctx.db
      .query("agentVersions")
      .withIndex("by_agent_and_version", (q) => q.eq("agentId", args.agentId))
      .order("desc")
      .take(MAX_VERSIONS_LISTED);
    return versions.map((v) => ({
      _id: v._id,
      version: v.version,
      publishedAt: v.publishedAt,
    }));
  },
});

/** Loads a published snapshot back into the draft. */
export const restoreVersion = mutation({
  args: { agentId: v.id("agents"), version: v.number() },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireEditorRole(ctx, agent.workspaceId);
    const snapshot = await ctx.db
      .query("agentVersions")
      .withIndex("by_agent_and_version", (q) =>
        q.eq("agentId", args.agentId).eq("version", args.version),
      )
      .unique();
    if (!snapshot) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Version not found" });
    }
    await ctx.db.patch("agents", args.agentId, snapshot.config);
    return snapshot.config;
  },
});

export const rename = mutation({
  args: { agentId: v.id("agents"), name: v.string() },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    if (isChiefOfStaff(agent) || isMarketingStrategist(agent)) {
      await requireAdminRole(ctx, agent.workspaceId);
    } else {
      await requireEditorRole(ctx, agent.workspaceId);
    }
    const name = cleanText(args.name, "Agent name", { min: 1, max: 60 });
    await ctx.db.patch("agents", args.agentId, { name });
    return null;
  },
});

async function deleteAgentCascade(ctx: MutationCtx, agent: Doc<"agents">) {
  const [
    versions,
    counters,
    sessions,
    checks,
    memories,
    improveSettings,
    improvements,
    overrides,
    handoffs,
    contacts,
    connections,
    channels,
  ] = await Promise.all([
    ctx.db
      .query("agentVersions")
      .withIndex("by_agent_and_version", (q) => q.eq("agentId", agent._id))
      .take(500),
    ctx.db
      .query("agentRunCounters")
      .withIndex("by_agent_and_day", (q) => q.eq("agentId", agent._id))
      .take(500),
    ctx.db
      .query("testSessions")
      .withIndex("by_agent_and_user_and_last_message", (q) => q.eq("agentId", agent._id))
      .take(200),
    ctx.db
      .query("competencyChecks")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", agent.workspaceId))
      .take(200),
    ctx.db
      .query("agentMemories")
      .withIndex("by_agent", (q) => q.eq("agentId", agent._id))
      .take(500),
    ctx.db
      .query("autoImproveSettings")
      .withIndex("by_agent", (q) => q.eq("agentId", agent._id))
      .take(20),
    ctx.db
      .query("agentImprovements")
      .withIndex("by_agent", (q) => q.eq("agentId", agent._id))
      .take(500),
    ctx.db
      .query("agentChannelOverrides")
      .withIndex("by_agent", (q) => q.eq("agentId", agent._id))
      .take(100),
    ctx.db
      .query("agentHandoffs")
      .withIndex("by_source_agent", (q) => q.eq("sourceAgentId", agent._id))
      .take(200),
    ctx.db
      .query("contactProfiles")
      .withIndex("by_agent_and_jid", (q) => q.eq("agentId", agent._id))
      .take(500),
    ctx.db
      .query("workspaceConnections")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", agent.workspaceId))
      .take(100),
    ctx.db
      .query("whatsappChannels")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", agent.workspaceId))
      .take(100),
  ]);

  await Promise.all([
    ...versions.map((v) => ctx.db.delete("agentVersions", v._id)),
    ...counters.map((c) => ctx.db.delete("agentRunCounters", c._id)),
    ...checks.filter((c) => c.agentId === agent._id).map((c) => ctx.db.delete("competencyChecks", c._id)),
    ...memories.map((m) => ctx.db.delete("agentMemories", m._id)),
    ...improveSettings.map((s) => ctx.db.delete("autoImproveSettings", s._id)),
    ...improvements.map((i) => ctx.db.delete("agentImprovements", i._id)),
    ...overrides.map((o) => ctx.db.delete("agentChannelOverrides", o._id)),
    ...handoffs.map((h) => ctx.db.delete("agentHandoffs", h._id)),
    ...contacts.map((c) => ctx.db.delete("contactProfiles", c._id)),
    ...connections
      .filter((c) => c.agentId === agent._id)
      .map((c) => ctx.db.delete("workspaceConnections", c._id)),
  ]);

  for (const ch of channels) {
    const isDedicated = (ch.scope ?? "agent") === "agent" && ch.agentId === agent._id;
    if (isDedicated) {
      const [chMsgs, chOverrides] = await Promise.all([
        ctx.db.query("whatsappMessages").withIndex("by_channel", (q) => q.eq("channelId", ch._id)).take(500),
        ctx.db.query("agentChannelOverrides").withIndex("by_channel", (q) => q.eq("channelId", ch._id)).take(100),
      ]);
      await Promise.all([
        ...chMsgs.map((m) => ctx.db.delete("whatsappMessages", m._id)),
        ...chOverrides.map((o) => ctx.db.delete("agentChannelOverrides", o._id)),
      ]);
      await ctx.db.delete("whatsappChannels", ch._id);
      continue;
    }
    const hadAllowed = (ch.allowedAgentIds ?? []).includes(agent._id);
    const hadDefault = ch.defaultAgentId === agent._id;
    if (hadAllowed || hadDefault) {
      await ctx.db.patch("whatsappChannels", ch._id, {
        ...(hadDefault ? { defaultAgentId: undefined } : {}),
        ...(hadAllowed
          ? { allowedAgentIds: (ch.allowedAgentIds ?? []).filter((id) => id !== agent._id) }
          : {}),
      });
    }
  }

  for (const session of sessions) {
    const msgs = await ctx.db
      .query("testMessages")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .take(500);
    await Promise.all(msgs.map((m) => ctx.db.delete("testMessages", m._id)));
    await ctx.db.delete("testSessions", session._id);
  }

  await removeAgentFromRooms(ctx, agent.workspaceId, agent._id);

  const agentDocs = await ctx.db
    .query("agentDocs")
    .withIndex("by_agent", (q) => q.eq("agentId", agent._id))
    .take(50);
  for (const doc of agentDocs) {
    const chunks = await ctx.db
      .query("agentChunks")
      .withIndex("by_doc", (q) => q.eq("docId", doc._id))
      .take(200);
    await Promise.all(chunks.map((c) => ctx.db.delete("agentChunks", c._id)));
    if (doc.storageId) await ctx.storage.delete(doc.storageId).catch(() => {});
    await ctx.db.delete("agentDocs", doc._id);
  }

  await ctx.db.delete("agents", agent._id);
}

export const remove = mutation({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireEditorRole(ctx, agent.workspaceId);
    if (isChiefOfStaff(agent)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Your Chief of Staff is built into the workspace and cannot be deleted.",
      });
    }
    if (isMarketingStrategist(agent)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Your Growth Assistant is built into the workspace and cannot be deleted.",
      });
    }
    await deleteAgentCascade(ctx, agent);
    return null;
  },
});
