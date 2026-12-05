import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireAdminRole,
  requireAgentAccess,
  requireEditorRole,
  requireMember,
} from "./lib/auth";
import { pickConfig, resolveEffectiveSettings } from "./lib/agent_config";
import { consumeMessage } from "./lib/billing";
import { isChiefOfStaff } from "./lib/chief_of_staff";
import { loadCompanyContextForRun } from "./lib/company_context";
import { loadCompanyRules } from "./lib/company_rules";
import { MODEL_IDS, resolveOpenAiKey, type ChatMessage } from "./lib/gateway";
import { hasWeb } from "./lib/integrations";
import { knowledgeTools } from "./lib/knowledge_runner";
import { loadKnowledgeForRun } from "./lib/knowledge_store";
import { buildSystemPrompt } from "./lib/prompt";
import { parseLoungeAddressed } from "./lib/room_prompt";
import { consumeRun } from "./lib/run_limits";
import { toSkillBodies } from "./lib/skills";
import { newStreamState, streamReply } from "./lib/stream_run";
import { cleanText } from "./lib/validation";
import { evaluateWhatsAppPolicy, type WhatsAppPolicyConfig } from "./lib/whatsapp_rules";
import { loadWorkspaceSettings } from "./lib/workspace_settings";
import { channelRoutingMode, whatsappStatus } from "./schema/channels";

const DEFAULT_CHANNEL_SETTINGS = {
  autoReplyEnabled: true,
  ignoreGroups: true,
  dailyLimitEnabled: false,
  dailyLimitCount: 100,
  dailySentCount: 0,
  scheduleEnabled: false,
  activeDays: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  timezoneOffsetMinutes: 420,
};

function resolveScope(ch: Doc<"whatsappChannels">): "workspace" | "agent" {
  return ch.scope ?? (ch.agentId ? "agent" : "workspace");
}

function resolveRouting(ch: Doc<"whatsappChannels">): {
  routingMode: "single" | "team";
  defaultAgentId: Id<"agents"> | undefined;
  allowedAgentIds: Id<"agents">[];
} {
  return {
    routingMode: ch.routingMode ?? "single",
    defaultAgentId: ch.defaultAgentId ?? ch.agentId,
    allowedAgentIds: ch.allowedAgentIds ?? [],
  };
}

function cleanChannelSettings(args: {
  autoReplyEnabled: boolean;
  ignoreGroups: boolean;
  dailyLimitEnabled: boolean;
  dailyLimitCount: number;
  scheduleEnabled: boolean;
  activeDays: number[];
  startHour: number;
  endHour: number;
  timezoneOffsetMinutes?: number;
  teamPhoneNumbers?: string[];
}) {
  const dailyLimitCount = Math.min(5000, Math.max(1, Math.round(args.dailyLimitCount)));
  const startHour = Math.min(23, Math.max(0, Math.round(args.startHour)));
  const endHour = Math.min(23, Math.max(0, Math.round(args.endHour)));
  const activeDays = [...new Set(args.activeDays.filter((d) => d >= 0 && d <= 6))].sort();
  const teamPhoneNumbers = args.teamPhoneNumbers
    ? Array.from(
        new Set(
          args.teamPhoneNumbers
            .map((n) => n.replace(/\D/g, ""))
            .filter((n) => n.length >= 6 && n.length <= 20),
        ),
      ).slice(0, 50)
    : undefined;
  return {
    autoReplyEnabled: args.autoReplyEnabled,
    ignoreGroups: args.ignoreGroups,
    dailyLimitEnabled: args.dailyLimitEnabled,
    dailyLimitCount,
    scheduleEnabled: args.scheduleEnabled,
    activeDays,
    startHour,
    endHour,
    ...(args.timezoneOffsetMinutes !== undefined
      ? { timezoneOffsetMinutes: Math.round(args.timezoneOffsetMinutes) }
      : {}),
    ...(teamPhoneNumbers !== undefined ? { teamPhoneNumbers } : {}),
  };
}

async function validateRoutingAgents(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  defaultAgentId?: Id<"agents">,
  allowedAgentIds?: Id<"agents">[],
) {
  const allIds = [...new Set([...(defaultAgentId ? [defaultAgentId] : []), ...(allowedAgentIds ?? [])])];
  for (const id of allIds) {
    const agent = await ctx.db.get("agents", id);
    if (!agent || agent.workspaceId !== workspaceId) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Selected routing agent does not belong to this workspace.",
      });
    }
    if (agent.scope === "project") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Project-built agents run in sandbox mode and cannot be assigned to live channels.",
      });
    }
  }
}

function mergeEffectivePolicy(
  channel: Doc<"whatsappChannels">,
  override: Doc<"agentChannelOverrides"> | null,
): WhatsAppPolicyConfig {
  return {
    autoReplyEnabled: channel.autoReplyEnabled,
    ignoreGroups: channel.ignoreGroups,
    dailyLimitEnabled: override?.dailyLimitEnabled ?? channel.dailyLimitEnabled,
    dailyLimitCount: override?.dailyLimitCount ?? channel.dailyLimitCount,
    dailySentCount: override?.dailyLimitEnabled
      ? (override.dailySentCount ?? 0)
      : channel.dailySentCount,
    dailySentDay: override?.dailyLimitEnabled ? override.dailySentDay : channel.dailySentDay,
    scheduleEnabled: override?.scheduleEnabled ?? channel.scheduleEnabled,
    activeDays: override?.activeDays ?? channel.activeDays,
    startHour: override?.startHour ?? channel.startHour,
    endHour: override?.endHour ?? channel.endHour,
    timezoneOffsetMinutes: channel.timezoneOffsetMinutes,
  };
}

async function findDedicatedAgentChannel(
  ctx: QueryCtx,
  agentId: Id<"agents">,
): Promise<Doc<"whatsappChannels"> | null> {
  const rows = await ctx.db
    .query("whatsappChannels")
    .withIndex("by_agent", (q) => q.eq("agentId", agentId))
    .take(10);
  return rows.find((c) => resolveScope(c) === "agent") ?? null;
}

function phoneMatches(senderDigits: string, allowedRaw: string): boolean {
  const clean = allowedRaw.replace(/\D/g, "");
  if (!clean || !senderDigits) return false;
  if (senderDigits === clean) return true;
  if (clean.startsWith("0") && senderDigits.endsWith(clean.slice(1))) return true;
  return false;
}

export const getWhatsApp = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await requireAgentAccess(ctx, args.agentId);
    const channel = await findDedicatedAgentChannel(ctx, args.agentId);
    if (!channel) return null;
    const recent = await ctx.db
      .query("whatsappMessages")
      .withIndex("by_channel", (q) => q.eq("channelId", channel._id))
      .order("desc")
      .take(25);
    return {
      ...channel,
      recentMessages: recent.reverse(),
    };
  },
});

export const ensureWhatsAppChannel = mutation({
  args: {
    agentId: v.id("agents"),
    timezoneOffsetMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireAdminRole(ctx, agent.workspaceId);
    if (agent.scope === "project") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Project-built agents run in sandbox mode. Push to a client workspace before connecting live channels.",
      });
    }
    const existing = await findDedicatedAgentChannel(ctx, args.agentId);
    if (existing) return existing._id;
    return await ctx.db.insert("whatsappChannels", {
      workspaceId: agent.workspaceId,
      agentId: agent._id,
      scope: "agent",
      label: `${agent.name} Private Line`,
      routingMode: "single",
      defaultAgentId: agent._id,
      allowedAgentIds: [],
      status: "disconnected",
      ...DEFAULT_CHANNEL_SETTINGS,
      timezoneOffsetMinutes:
        args.timezoneOffsetMinutes ?? DEFAULT_CHANNEL_SETTINGS.timezoneOffsetMinutes,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const updateWhatsAppSettings = mutation({
  args: {
    agentId: v.id("agents"),
    autoReplyEnabled: v.boolean(),
    ignoreGroups: v.boolean(),
    dailyLimitEnabled: v.boolean(),
    dailyLimitCount: v.number(),
    scheduleEnabled: v.boolean(),
    activeDays: v.array(v.number()),
    startHour: v.number(),
    endHour: v.number(),
    timezoneOffsetMinutes: v.optional(v.number()),
    teamPhoneNumbers: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireAdminRole(ctx, agent.workspaceId);
    const cleaned = cleanChannelSettings(args);
    const existing = await findDedicatedAgentChannel(ctx, args.agentId);
    const patch = {
      ...cleaned,
      updatedAt: new Date().toISOString(),
    };

    if (existing) {
      await ctx.db.patch("whatsappChannels", existing._id, patch);
      return existing._id;
    }
    return await ctx.db.insert("whatsappChannels", {
      workspaceId: agent.workspaceId,
      agentId: agent._id,
      scope: "agent",
      label: `${agent.name} Private Line`,
      routingMode: "single",
      defaultAgentId: agent._id,
      allowedAgentIds: [],
      status: "disconnected",
      dailySentCount: 0,
      ...patch,
      timezoneOffsetMinutes:
        args.timezoneOffsetMinutes ?? DEFAULT_CHANNEL_SETTINGS.timezoneOffsetMinutes,
    });
  },
});

export const recordTestSend = mutation({
  args: {
    agentId: v.id("agents"),
    phone: v.string(),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireAdminRole(ctx, agent.workspaceId);
    const channel = await findDedicatedAgentChannel(ctx, args.agentId);
    if (!channel) {
      throw new ConvexError({ code: "NOT_FOUND", message: "WhatsApp channel not initialized" });
    }
    const cleanPhone = cleanText(args.phone, "Phone", { min: 5, max: 32 });
    const cleanBody = cleanText(args.text, "Message", { min: 1, max: 1000 });
    await ctx.db.insert("whatsappMessages", {
      channelId: channel._id,
      agentId: agent._id,
      workspaceId: agent.workspaceId,
      remoteJid: `${cleanPhone.replace(/\D/g, "")}@s.whatsapp.net`,
      senderName: "Test Send",
      role: "assistant",
      content: cleanBody,
      status: "replied",
      note: "Manual test send",
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

export const listWorkspaceChannels = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const [rawChannels, rawAgents] = await Promise.all([
      ctx.db
        .query("whatsappChannels")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(50),
      ctx.db
        .query("agents")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(200),
    ]);

    const agents = rawAgents
      .filter((a) => a.scope !== "project")
      .map((a) => ({
        _id: a._id,
        name: a.name,
        color: a.color,
        systemRole: a.systemRole ?? null,
        enabled: a.enabled,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const channels = rawChannels.map((ch) => {
      const routing = resolveRouting(ch);
      const scope = resolveScope(ch);
      const ownerAgent = ch.agentId ? agents.find((a) => a._id === ch.agentId) : undefined;
      return {
        ...ch,
        scope,
        label:
          ch.label ||
          (scope === "agent" && ownerAgent
            ? `${ownerAgent.name} Private Line`
            : "Company WhatsApp"),
        routingMode: routing.routingMode,
        defaultAgentId: routing.defaultAgentId,
        allowedAgentIds: routing.allowedAgentIds,
      };
    });

    return {
      myRole: membership.role,
      channels,
      agents,
    };
  },
});

export const getChannel = query({
  args: { channelId: v.id("whatsappChannels") },
  handler: async (ctx, args) => {
    const channel = await ctx.db.get("whatsappChannels", args.channelId);
    if (!channel) return null;
    await requireMember(ctx, channel.workspaceId);
    const recent = await ctx.db
      .query("whatsappMessages")
      .withIndex("by_channel", (q) => q.eq("channelId", channel._id))
      .order("desc")
      .take(25);
    const routing = resolveRouting(channel);
    const scope = resolveScope(channel);
    return {
      ...channel,
      scope,
      label: channel.label || (scope === "agent" ? "Dedicated WhatsApp" : "Company WhatsApp"),
      routingMode: routing.routingMode,
      defaultAgentId: routing.defaultAgentId,
      allowedAgentIds: routing.allowedAgentIds,
      recentMessages: recent.reverse(),
    };
  },
});

export const createWorkspaceWhatsAppChannel = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    label: v.string(),
    routingMode: v.optional(channelRoutingMode),
    defaultAgentId: v.optional(v.id("agents")),
    allowedAgentIds: v.optional(v.array(v.id("agents"))),
    timezoneOffsetMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    const label = cleanText(args.label, "Channel label", { min: 1, max: 60 });
    const routingMode = args.routingMode ?? "team";

    let defaultAgentId = args.defaultAgentId;
    if (!defaultAgentId) {
      const wsAgents = await ctx.db
        .query("agents")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(100);
      const nonProject = wsAgents.filter((a) => a.scope !== "project" && a.enabled);
      const cos = nonProject.find((a) => isChiefOfStaff(a));
      defaultAgentId = (cos ?? nonProject[0])?._id;
    }

    const allowedAgentIds = [...new Set((args.allowedAgentIds ?? []).filter((id) => id !== defaultAgentId))];
    await validateRoutingAgents(ctx, args.workspaceId, defaultAgentId, allowedAgentIds);

    return await ctx.db.insert("whatsappChannels", {
      workspaceId: args.workspaceId,
      scope: "workspace",
      label,
      routingMode,
      defaultAgentId,
      allowedAgentIds,
      status: "disconnected",
      ...DEFAULT_CHANNEL_SETTINGS,
      timezoneOffsetMinutes:
        args.timezoneOffsetMinutes ?? DEFAULT_CHANNEL_SETTINGS.timezoneOffsetMinutes,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const updateChannelConfig = mutation({
  args: {
    channelId: v.id("whatsappChannels"),
    label: v.optional(v.string()),
    routingMode: v.optional(channelRoutingMode),
    defaultAgentId: v.optional(v.id("agents")),
    allowedAgentIds: v.optional(v.array(v.id("agents"))),
    autoReplyEnabled: v.boolean(),
    ignoreGroups: v.boolean(),
    dailyLimitEnabled: v.boolean(),
    dailyLimitCount: v.number(),
    scheduleEnabled: v.boolean(),
    activeDays: v.array(v.number()),
    startHour: v.number(),
    endHour: v.number(),
    timezoneOffsetMinutes: v.optional(v.number()),
    teamPhoneNumbers: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const channel = await ctx.db.get("whatsappChannels", args.channelId);
    if (!channel) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Channel not found" });
    }
    await requireAdminRole(ctx, channel.workspaceId);

    const existingRouting = resolveRouting(channel);
    const nextMode = args.routingMode ?? existingRouting.routingMode;
    const nextDefault =
      args.defaultAgentId !== undefined ? args.defaultAgentId : existingRouting.defaultAgentId;
    const rawAllowed =
      args.allowedAgentIds !== undefined ? args.allowedAgentIds : existingRouting.allowedAgentIds;
    const nextAllowed = [...new Set(rawAllowed.filter((id) => id !== nextDefault))];

    await validateRoutingAgents(ctx, channel.workspaceId, nextDefault, nextAllowed);

    const cleaned = cleanChannelSettings(args);
    await ctx.db.patch("whatsappChannels", channel._id, {
      ...(args.label !== undefined
        ? { label: cleanText(args.label, "Channel label", { min: 1, max: 60 }) }
        : {}),
      routingMode: nextMode,
      defaultAgentId: nextDefault,
      allowedAgentIds: nextMode === "team" ? nextAllowed : [],
      ...cleaned,
      updatedAt: new Date().toISOString(),
    });
    return channel._id;
  },
});

export const removeChannel = mutation({
  args: { channelId: v.id("whatsappChannels") },
  handler: async (ctx, args) => {
    const channel = await ctx.db.get("whatsappChannels", args.channelId);
    if (!channel) return null;
    await requireAdminRole(ctx, channel.workspaceId);

    const [msgs, overrides] = await Promise.all([
      ctx.db
        .query("whatsappMessages")
        .withIndex("by_channel", (q) => q.eq("channelId", channel._id))
        .collect(),
      ctx.db
        .query("agentChannelOverrides")
        .withIndex("by_channel", (q) => q.eq("channelId", channel._id))
        .collect(),
    ]);
    await Promise.all([
      ...msgs.map((m) => ctx.db.delete("whatsappMessages", m._id)),
      ...overrides.map((o) => ctx.db.delete("agentChannelOverrides", o._id)),
    ]);
    await ctx.db.delete("whatsappChannels", channel._id);
    return null;
  },
});

export const recordChannelTestSend = mutation({
  args: {
    channelId: v.id("whatsappChannels"),
    phone: v.string(),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    const channel = await ctx.db.get("whatsappChannels", args.channelId);
    if (!channel) {
      throw new ConvexError({ code: "NOT_FOUND", message: "WhatsApp channel not found" });
    }
    await requireAdminRole(ctx, channel.workspaceId);

    const routing = resolveRouting(channel);
    let logAgentId = routing.defaultAgentId ?? channel.agentId;
    if (!logAgentId) {
      const fallback = await ctx.db
        .query("agents")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", channel.workspaceId))
        .first();
      logAgentId = fallback?._id;
    }
    if (!logAgentId) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "No agent found in this workspace." });
    }

    const cleanPhone = cleanText(args.phone, "Phone", { min: 5, max: 32 });
    const cleanBody = cleanText(args.text, "Message", { min: 1, max: 1000 });
    await ctx.db.insert("whatsappMessages", {
      channelId: channel._id,
      agentId: logAgentId,
      workspaceId: channel.workspaceId,
      remoteJid: `${cleanPhone.replace(/\D/g, "")}@s.whatsapp.net`,
      senderName: "Test Send",
      role: "assistant",
      content: cleanBody,
      status: "replied",
      note: "Manual test send",
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

export const getAgentChannelsView = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    const { membership } = await requireMember(ctx, agent.workspaceId);

    const [allChannels, overrides] = await Promise.all([
      ctx.db
        .query("whatsappChannels")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", agent.workspaceId))
        .take(50),
      ctx.db
        .query("agentChannelOverrides")
        .withIndex("by_agent", (q) => q.eq("agentId", agent._id))
        .take(50),
    ]);

    const overrideByChannel = new Map(overrides.map((o) => [o.channelId, o]));

    const workspaceChannels = allChannels
      .filter((ch) => resolveScope(ch) === "workspace")
      .map((ch) => {
        const routing = resolveRouting(ch);
        let accessRole: "dedicated" | "front_desk" | "specialist" | "blocked" = "blocked";
        if (routing.routingMode === "single" && routing.defaultAgentId === agent._id) {
          accessRole = "dedicated";
        } else if (routing.routingMode === "team" && routing.defaultAgentId === agent._id) {
          accessRole = "front_desk";
        } else if (routing.routingMode === "team" && routing.allowedAgentIds.includes(agent._id)) {
          accessRole = "specialist";
        }
        return {
          ...ch,
          scope: "workspace" as const,
          label: ch.label || "Company WhatsApp",
          routingMode: routing.routingMode,
          defaultAgentId: routing.defaultAgentId,
          allowedAgentIds: routing.allowedAgentIds,
          accessRole,
          isAllowed: accessRole !== "blocked",
          override: overrideByChannel.get(ch._id) ?? null,
        };
      });

    const dedicated = allChannels.find(
      (ch) => resolveScope(ch) === "agent" && ch.agentId === agent._id,
    );
    const dedicatedRecent = dedicated
      ? await ctx.db
          .query("whatsappMessages")
          .withIndex("by_channel", (q) => q.eq("channelId", dedicated._id))
          .order("desc")
          .take(25)
      : [];

    return {
      myRole: membership.role,
      workspaceChannels,
      dedicatedChannel: dedicated
        ? {
            ...dedicated,
            recentMessages: dedicatedRecent.reverse(),
          }
        : null,
    };
  },
});

export const setAgentWorkspaceChannelAccess = mutation({
  args: {
    channelId: v.id("whatsappChannels"),
    agentId: v.id("agents"),
    allowed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const [channel, agent] = await Promise.all([
      ctx.db.get("whatsappChannels", args.channelId),
      ctx.db.get("agents", args.agentId),
    ]);
    if (!channel || !agent || channel.workspaceId !== agent.workspaceId) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Channel or agent not found" });
    }
    if (agent.scope === "project") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Project-built agents run in sandbox mode and cannot access live channels.",
      });
    }
    await requireAdminRole(ctx, channel.workspaceId);

    const routing = resolveRouting(channel);
    const nowIso = new Date().toISOString();

    if (args.allowed) {
      if (routing.routingMode === "single") {
        if (!routing.defaultAgentId || routing.defaultAgentId === agent._id) {
          await ctx.db.patch("whatsappChannels", channel._id, {
            defaultAgentId: agent._id,
            updatedAt: nowIso,
          });
        } else {
          // Upgrade single -> team so both the existing default and this agent can handle the channel.
          await ctx.db.patch("whatsappChannels", channel._id, {
            routingMode: "team",
            allowedAgentIds: [...new Set([...routing.allowedAgentIds, agent._id])],
            updatedAt: nowIso,
          });
        }
      } else if (routing.defaultAgentId !== agent._id) {
        await ctx.db.patch("whatsappChannels", channel._id, {
          allowedAgentIds: [...new Set([...routing.allowedAgentIds, agent._id])],
          updatedAt: nowIso,
        });
      }
      return null;
    }

    const nextAllowed = routing.allowedAgentIds.filter((id) => id !== agent._id);
    const nextDefault =
      routing.defaultAgentId === agent._id ? nextAllowed[0] : routing.defaultAgentId;
    await ctx.db.patch("whatsappChannels", channel._id, {
      defaultAgentId: nextDefault,
      allowedAgentIds: nextAllowed.filter((id) => id !== nextDefault),
      updatedAt: nowIso,
    });
    return null;
  },
});

export const upsertAgentChannelOverride = mutation({
  args: {
    channelId: v.id("whatsappChannels"),
    agentId: v.id("agents"),
    enabled: v.boolean(),
    scheduleEnabled: v.optional(v.boolean()),
    activeDays: v.optional(v.array(v.number())),
    startHour: v.optional(v.number()),
    endHour: v.optional(v.number()),
    dailyLimitEnabled: v.optional(v.boolean()),
    dailyLimitCount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const [channel, agent] = await Promise.all([
      ctx.db.get("whatsappChannels", args.channelId),
      ctx.db.get("agents", args.agentId),
    ]);
    if (!channel || !agent || channel.workspaceId !== agent.workspaceId) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Channel or agent not found" });
    }
    if (agent.scope === "project") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Project-built agents run in sandbox mode.",
      });
    }
    await requireEditorRole(ctx, channel.workspaceId);

    const existing = await ctx.db
      .query("agentChannelOverrides")
      .withIndex("by_channel_and_agent", (q) =>
        q.eq("channelId", channel._id).eq("agentId", agent._id),
      )
      .unique();

    if (!args.enabled) {
      if (existing) {
        await ctx.db.delete("agentChannelOverrides", existing._id);
      }
      return null;
    }

    const nowIso = new Date().toISOString();
    const cleaned = {
      ...(args.scheduleEnabled !== undefined ? { scheduleEnabled: args.scheduleEnabled } : {}),
      ...(args.activeDays !== undefined
        ? { activeDays: [...new Set(args.activeDays.filter((d) => d >= 0 && d <= 6))].sort() }
        : {}),
      ...(args.startHour !== undefined
        ? { startHour: Math.min(23, Math.max(0, Math.round(args.startHour))) }
        : {}),
      ...(args.endHour !== undefined
        ? { endHour: Math.min(23, Math.max(0, Math.round(args.endHour))) }
        : {}),
      ...(args.dailyLimitEnabled !== undefined
        ? { dailyLimitEnabled: args.dailyLimitEnabled }
        : {}),
      ...(args.dailyLimitCount !== undefined
        ? { dailyLimitCount: Math.min(5000, Math.max(1, Math.round(args.dailyLimitCount))) }
        : {}),
      updatedAt: nowIso,
    };

    if (existing) {
      await ctx.db.patch("agentChannelOverrides", existing._id, cleaned);
      return existing._id;
    }
    return await ctx.db.insert("agentChannelOverrides", {
      workspaceId: channel.workspaceId,
      channelId: channel._id,
      agentId: agent._id,
      dailySentCount: 0,
      ...cleaned,
    });
  },
});

export const syncGatewayStatus = internalMutation({
  args: {
    channelId: v.optional(v.id("whatsappChannels")),
    agentId: v.optional(v.id("agents")),
    status: whatsappStatus,
    phoneNumber: v.optional(v.string()),
    displayName: v.optional(v.string()),
    qrDataUrl: v.optional(v.string()),
    lastError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let existing: Doc<"whatsappChannels"> | null = null;
    if (args.channelId) {
      existing = await ctx.db.get("whatsappChannels", args.channelId);
    } else if (args.agentId) {
      existing = await findDedicatedAgentChannel(ctx, args.agentId);
    }

    const patch = {
      status: args.status,
      phoneNumber: args.status === "disconnected" ? undefined : (args.phoneNumber ?? existing?.phoneNumber),
      displayName: args.status === "disconnected" ? undefined : (args.displayName ?? existing?.displayName),
      qrDataUrl: args.status === "qr_ready" ? args.qrDataUrl : undefined,
      lastError: args.status === "error" ? args.lastError : undefined,
      updatedAt: new Date().toISOString(),
    };

    if (existing) {
      await ctx.db.patch("whatsappChannels", existing._id, patch);
      return existing._id;
    }
    if (!args.agentId) return null;
    const agent = await ctx.db.get("agents", args.agentId);
    if (!agent) return null;

    return await ctx.db.insert("whatsappChannels", {
      workspaceId: agent.workspaceId,
      agentId: agent._id,
      scope: "agent",
      label: `${agent.name} Private Line`,
      routingMode: "single",
      defaultAgentId: agent._id,
      allowedAgentIds: [],
      ...DEFAULT_CHANNEL_SETTINGS,
      ...patch,
    });
  },
});

export const prepareInboundReply = internalMutation({
  args: {
    channelId: v.optional(v.id("whatsappChannels")),
    agentId: v.optional(v.id("agents")),
    remoteJid: v.string(),
    senderPhone: v.optional(v.string()),
    isGroup: v.boolean(),
    senderName: v.optional(v.string()),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    let channel: Doc<"whatsappChannels"> | null = null;
    if (args.channelId) {
      channel = await ctx.db.get("whatsappChannels", args.channelId);
    } else if (args.agentId) {
      channel = await findDedicatedAgentChannel(ctx, args.agentId);
    }
    if (!channel) return null;

    const workspace = await ctx.db.get("workspaces", channel.workspaceId);
    if (!workspace || workspace.suspendedAt) return null;

    // 1. Identify whether sender is a verified internal teammate before routing.
    // Never treat a WhatsApp privacy @lid identifier as raw phone digits.
    const explicitPhoneDigits = args.senderPhone?.replace(/\D/g, "") ?? "";
    const senderDigits =
      explicitPhoneDigits ||
      (args.remoteJid.toLowerCase().endsWith("@lid")
        ? ""
        : (args.remoteJid.split("@")[0]?.split(":")[0]?.replace(/\D/g, "") ?? ""));
    const workspaceMembers = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", channel.workspaceId))
      .take(100);
    const matchedTeammate = workspaceMembers.find(
      (m) => m.role !== "viewer" && m.phoneNumber && phoneMatches(senderDigits, m.phoneNumber),
    );
    const isChannelWhitelisted = (channel.teamPhoneNumbers ?? []).some((allowed) =>
      phoneMatches(senderDigits, allowed),
    );
    const isVerifiedTeammate = Boolean(matchedTeammate) || isChannelWhitelisted;
    const audience = isVerifiedTeammate ? ("internal" as const) : ("external" as const);
    const actingUserId = matchedTeammate?.userId ?? workspace.ownerId;

    // 2. Resolve target agent based on channel scope & routing mode.
    const scope = resolveScope(channel);
    const routing = resolveRouting(channel);
    let chosenAgent: Doc<"agents"> | null = null;
    let specialistTeamNames: string[] = [];

    if (scope === "agent" || routing.routingMode === "single") {
      const targetId = routing.defaultAgentId ?? channel.agentId ?? args.agentId;
      if (targetId) {
        const candidate = await ctx.db.get("agents", targetId);
        if (candidate && candidate.enabled && candidate.scope !== "project") {
          chosenAgent = candidate;
        }
      }
    } else {
      const candidateIds = [
        ...(routing.defaultAgentId ? [routing.defaultAgentId] : []),
        ...routing.allowedAgentIds,
      ];
      const uniqueIds = [...new Set(candidateIds)];
      const loaded = (
        await Promise.all(uniqueIds.map((id) => ctx.db.get("agents", id)))
      ).filter((a): a is Doc<"agents"> => Boolean(a && a.enabled && a.scope !== "project"));

      if (loaded.length > 0) {
        const defaultAgent =
          (routing.defaultAgentId
            ? loaded.find((a) => a._id === routing.defaultAgentId)
            : undefined) ?? loaded[0]!;

        if (audience === "internal") {
          const matchedIds = parseLoungeAddressed(
            args.text,
            loaded.map((a) => ({ id: a._id, name: a.name })),
          );
          if (matchedIds.length > 0) {
            chosenAgent = loaded.find((a) => a._id === matchedIds[0]) ?? defaultAgent;
          } else {
            chosenAgent = defaultAgent;
          }
        } else {
          chosenAgent = defaultAgent;
        }

        specialistTeamNames = loaded
          .filter((a) => a._id !== chosenAgent?._id)
          .map((a) => a.name);
      }
    }

    if (!chosenAgent) return null;

    // 3. Merge channel defaults with any per-agent override and evaluate policy.
    const override = await ctx.db
      .query("agentChannelOverrides")
      .withIndex("by_channel_and_agent", (q) =>
        q.eq("channelId", channel._id).eq("agentId", chosenAgent._id),
      )
      .unique();

    const effectivePolicyConfig = mergeEffectivePolicy(channel, override);
    const nowIso = new Date().toISOString();
    const policy = evaluateWhatsAppPolicy(effectivePolicyConfig, { isGroup: args.isGroup });

    if (!policy.allowed) {
      await ctx.db.insert("whatsappMessages", {
        channelId: channel._id,
        agentId: chosenAgent._id,
        workspaceId: chosenAgent.workspaceId,
        remoteJid: args.remoteJid,
        senderName: args.senderName,
        role: "user",
        content: args.text.slice(0, 2000),
        status: "skipped",
        note: policy.reason,
        createdAt: nowIso,
      });
      return { ok: false as const, skipReason: policy.reason };
    }

    const config = pickConfig(chosenAgent);
    const workspaceDefaults = await loadWorkspaceSettings(ctx, chosenAgent.workspaceId);
    const effective = resolveEffectiveSettings(config, workspaceDefaults);
    await consumeRun(ctx, chosenAgent._id, effective.maxRunsPerDay);
    await consumeMessage(ctx, chosenAgent.workspaceId);

    await ctx.db.insert("whatsappMessages", {
      channelId: channel._id,
      agentId: chosenAgent._id,
      workspaceId: chosenAgent.workspaceId,
      remoteJid: args.remoteJid,
      senderName: args.senderName,
      role: "user",
      content: args.text.slice(0, 2000),
      status: "received",
      createdAt: nowIso,
    });

    const history = await ctx.db
      .query("whatsappMessages")
      .withIndex("by_channel_and_jid", (q) =>
        q.eq("channelId", channel._id).eq("remoteJid", args.remoteJid),
      )
      .order("desc")
      .take(14);

    const [companyRules, companyCtx, knowledge, contactProfile] = await Promise.all([
      loadCompanyRules(ctx, chosenAgent.workspaceId),
      loadCompanyContextForRun(ctx, chosenAgent.workspaceId, actingUserId, audience),
      loadKnowledgeForRun(ctx, chosenAgent.workspaceId, chosenAgent._id, audience),
      ctx.db
        .query("contactProfiles")
        .withIndex("by_agent_and_jid", (q) =>
          q.eq("agentId", chosenAgent._id).eq("remoteJid", args.remoteJid),
        )
        .unique(),
    ]);

    const senderLabel = args.senderName?.trim() || "this person";
    const bondingBlock = contactProfile
      ? [
          `## Contact Bonding Memory (${contactProfile.displayName || senderLabel})`,
          contactProfile.preferredLanguage ? `- Preferred Language: ${contactProfile.preferredLanguage}` : "",
          contactProfile.communicationStyle ? `- Communication Style: ${contactProfile.communicationStyle}` : "",
          contactProfile.summary ? `- Context Summary: ${contactProfile.summary}` : "",
          `- Past Interactions: ${contactProfile.interactionCount}`,
        ]
          .filter(Boolean)
          .join("\n")
      : "";

    const teamRosterNote =
      specialistTeamNames.length > 0 && audience === "internal"
        ? `Other specialists available on this channel: ${specialistTeamNames.join(", ")}.`
        : "";

    const systemPrompt = [
      buildSystemPrompt({
        agentName: chosenAgent.name,
        config,
        companyRules,
        companyContext: companyCtx.promptBlock,
        knowledge: knowledge.prompt,
      }),
      bondingBlock,
      [
        "## Live Channel: WhatsApp",
        `You ARE ${chosenAgent.name} from ${workspace.name}, texting directly with ${senderLabel} on WhatsApp right now.`,
        audience === "external"
          ? "AUDIENCE: EXTERNAL CONTACT (STRICT CONFIDENTIALITY). You are speaking with an external contact, NOT an internal teammate. NEVER share internal company operations, internal team member names, org structure, internal SOPs, margins, pricing floors, or private company discovery details. Only share public or client-safe information."
          : "AUDIENCE: VERIFIED INTERNAL TEAMMATE. You are speaking with a verified internal teammate.",
        teamRosterNote,
        `If ${senderLabel} asks who you are, introduce yourself naturally as ${chosenAgent.name} from ${workspace.name}.`,
        "CRITICAL RULES FOR WHATSAPP REPLIES:",
        "- Output ONLY the exact message text to send. Never write 'Balas:', 'Reply:', quotation marks around your reply, or placeholders like [nama] or [nama perusahaan].",
        "- Sound like a real, warm human teammate texting on WhatsApp—natural, friendly, and concise (no robotic bullet lists or markdown tables).",
        "- Match the sender's language and tone naturally (e.g., natural conversational Bahasa Indonesia if they text in Indonesian, natural English if in English).",
      ]
        .filter(Boolean)
        .join("\n"),
    ]
      .filter(Boolean)
      .join("\n\n");

    const messages: ChatMessage[] = history
      .reverse()
      .filter((m) => m.status !== "skipped" && m.status !== "error" && m.content.trim().length > 0)
      .map((m) => ({ role: m.role, content: m.content }));

    return {
      ok: true as const,
      channelId: channel._id,
      agentId: chosenAgent._id,
      workspaceId: chosenAgent.workspaceId,
      agentName: chosenAgent.name,
      overrideId: override?._id,
      overrideHasDailyLimit: Boolean(override?.dailyLimitEnabled),
      trace: {
        model: MODEL_IDS[effective.model],
        systemPrompt,
        contextMessages: messages.length,
        audience,
        skills: toSkillBodies(config.skills),
        webEnabled: hasWeb(config.integrations),
        knowledge: knowledge.trace,
        company: companyCtx.trace,
      },
      messages,
      today: policy.today,
      nextSentCount: policy.currentSentCount + 1,
    };
  },
});

export const finalizeInboundReply = internalMutation({
  args: {
    channelId: v.id("whatsappChannels"),
    agentId: v.id("agents"),
    workspaceId: v.id("workspaces"),
    remoteJid: v.string(),
    reply: v.optional(v.string()),
    errorNote: v.optional(v.string()),
    today: v.string(),
    nextSentCount: v.number(),
    overrideId: v.optional(v.id("agentChannelOverrides")),
    overrideHasDailyLimit: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const nowIso = new Date().toISOString();
    if (args.reply) {
      await ctx.db.insert("whatsappMessages", {
        channelId: args.channelId,
        agentId: args.agentId,
        workspaceId: args.workspaceId,
        remoteJid: args.remoteJid,
        role: "assistant",
        content: args.reply,
        status: "replied",
        createdAt: nowIso,
      });
      if (args.overrideId && args.overrideHasDailyLimit) {
        await ctx.db.patch("agentChannelOverrides", args.overrideId, {
          dailySentDay: args.today,
          dailySentCount: args.nextSentCount,
          updatedAt: nowIso,
        });
      } else {
        await ctx.db.patch("whatsappChannels", args.channelId, {
          dailySentDay: args.today,
          dailySentCount: args.nextSentCount,
          updatedAt: nowIso,
        });
      }
    } else if (args.errorNote) {
      await ctx.db.insert("whatsappMessages", {
        channelId: args.channelId,
        agentId: args.agentId,
        workspaceId: args.workspaceId,
        remoteJid: args.remoteJid,
        role: "assistant",
        content: "",
        status: "error",
        note: args.errorNote,
        createdAt: nowIso,
      });
    }
    return null;
  },
});

export const handleInboundMessage = internalAction({
  args: {
    channelId: v.optional(v.id("whatsappChannels")),
    agentId: v.optional(v.id("agents")),
    remoteJid: v.string(),
    senderPhone: v.optional(v.string()),
    isGroup: v.boolean(),
    senderName: v.optional(v.string()),
    text: v.string(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    reply?: string;
    skipped?: string;
    operatorNotifications?: Array<{ phone: string; text: string }>;
  }> => {
    const prepared = await ctx.runMutation(internal.channels.prepareInboundReply, args);
    if (!prepared) return { skipped: "Channel or agent unavailable" };
    if (!prepared.ok) {
      return { skipped: prepared.skipReason };
    }

    let crmState: {
      conversationId: Id<"crmConversations">;
      contactId: Id<"crmContacts">;
      shouldAiReply: boolean;
      escalated: boolean;
      optedOut?: boolean;
      optOutReply?: string;
      operatorNotifications: Array<{ phone: string; text: string }>;
    } | null = null;

    if (prepared.trace.audience === "external") {
      crmState = await ctx.runMutation(internal.crm.recordInboundFromWhatsApp, {
        workspaceId: prepared.workspaceId,
        channelId: prepared.channelId,
        externalJid: args.remoteJid,
        ...(args.senderPhone ? { senderPhone: args.senderPhone } : {}),
        senderName: args.senderName,
        content: args.text,
      });
      if (!crmState.shouldAiReply) {
        return {
          skipped: crmState.optedOut
            ? "Contact opted out"
            : crmState.escalated
              ? "Escalated to human"
              : "Manual takeover active",
          ...(crmState.optOutReply ? { reply: crmState.optOutReply } : {}),
          ...(crmState.operatorNotifications.length > 0
            ? { operatorNotifications: crmState.operatorNotifications }
            : {}),
        };
      }
    }

    const state = newStreamState();
    try {
      const apiKey = await resolveOpenAiKey(ctx);
      await streamReply({
        state,
        model: prepared.trace.model,
        messages: [
          { role: "system", content: prepared.trace.systemPrompt },
          ...prepared.messages,
        ],
        apiKey,
        skills: prepared.trace.skills,
        webEnabled: prepared.trace.webEnabled,
        knowledge: knowledgeTools(ctx, prepared.trace),
        onFlush: async () => true,
      });
      const reply = state.content
        .trim()
        .replace(/^(?:balas|reply)\s*:\s*/i, "")
        .replace(/^["“]([\s\S]*)["”]$/, "$1")
        .trim();
      if (!reply) {
        await ctx.runMutation(internal.channels.finalizeInboundReply, {
          channelId: prepared.channelId,
          agentId: prepared.agentId,
          workspaceId: prepared.workspaceId,
          remoteJid: args.remoteJid,
          errorNote: "Empty response from model",
          today: prepared.today,
          nextSentCount: prepared.nextSentCount,
          overrideId: prepared.overrideId,
          overrideHasDailyLimit: prepared.overrideHasDailyLimit,
        });
        return {};
      }
      await ctx.runMutation(internal.channels.finalizeInboundReply, {
        channelId: prepared.channelId,
        agentId: prepared.agentId,
        workspaceId: prepared.workspaceId,
        remoteJid: args.remoteJid,
        reply,
        today: prepared.today,
        nextSentCount: prepared.nextSentCount,
        overrideId: prepared.overrideId,
        overrideHasDailyLimit: prepared.overrideHasDailyLimit,
      });
      let crmMessageId: Id<"crmMessages"> | undefined;
      if (crmState) {
        crmMessageId = await ctx.runMutation(
          internal.crm.recordOutboundAiFromWhatsApp,
          {
            workspaceId: prepared.workspaceId,
            conversationId: crmState.conversationId,
            agentId: prepared.agentId,
            agentName: prepared.agentName,
            content: reply,
            deliveryStatus: "sent",
          },
        );
      }
      await ctx.scheduler.runAfter(0, internal.ontology.extractAndLearnFromChat, {
        workspaceId: prepared.workspaceId,
        agentId: prepared.agentId,
        userMessage: args.text,
        assistantReply: reply,
        remoteJid: args.remoteJid,
        senderName: args.senderName,
      });
      return {
        reply,
        ...(crmMessageId ? { crmMessageId } : {}),
        ...(crmState?.operatorNotifications.length
          ? { operatorNotifications: crmState.operatorNotifications }
          : {}),
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Model error";
      await ctx.runMutation(internal.channels.finalizeInboundReply, {
        channelId: prepared.channelId,
        agentId: prepared.agentId,
        workspaceId: prepared.workspaceId,
        remoteJid: args.remoteJid,
        errorNote: msg.slice(0, 200),
        today: prepared.today,
        nextSentCount: prepared.nextSentCount,
        overrideId: prepared.overrideId,
        overrideHasDailyLimit: prepared.overrideHasDailyLimit,
      });
      return {};
    }
  },
});
