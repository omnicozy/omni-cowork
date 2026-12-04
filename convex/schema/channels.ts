import { defineTable } from "convex/server";
import { v } from "convex/values";

export const whatsappStatus = v.union(
  v.literal("disconnected"),
  v.literal("qr_ready"),
  v.literal("connected"),
  v.literal("error"),
);

export const channelScope = v.union(
  v.literal("workspace"),
  v.literal("agent"),
);

export const channelRoutingMode = v.union(
  v.literal("single"),
  v.literal("team"),
);

export const channelTables = {
  whatsappChannels: defineTable({
    workspaceId: v.id("workspaces"),
    /** Legacy / dedicated agent owner (optional for workspace-owned channels). */
    agentId: v.optional(v.id("agents")),
    scope: v.optional(channelScope),
    label: v.optional(v.string()),
    routingMode: v.optional(channelRoutingMode),
    defaultAgentId: v.optional(v.id("agents")),
    allowedAgentIds: v.optional(v.array(v.id("agents"))),
    status: whatsappStatus,
    phoneNumber: v.optional(v.string()),
    displayName: v.optional(v.string()),
    qrDataUrl: v.optional(v.string()),
    lastError: v.optional(v.string()),
    autoReplyEnabled: v.boolean(),
    ignoreGroups: v.boolean(),
    dailyLimitEnabled: v.boolean(),
    dailyLimitCount: v.number(),
    dailySentCount: v.number(),
    dailySentDay: v.optional(v.string()),
    scheduleEnabled: v.boolean(),
    activeDays: v.array(v.number()),
    startHour: v.number(),
    endHour: v.number(),
    timezoneOffsetMinutes: v.number(),
    teamPhoneNumbers: v.optional(v.array(v.string())),
    isDemo: v.optional(v.boolean()),
    updatedAt: v.string(),
  })
    .index("by_agent", ["agentId"])
    .index("by_workspace", ["workspaceId"]),
  agentChannelOverrides: defineTable({
    workspaceId: v.id("workspaces"),
    channelId: v.id("whatsappChannels"),
    agentId: v.id("agents"),
    scheduleEnabled: v.optional(v.boolean()),
    activeDays: v.optional(v.array(v.number())),
    startHour: v.optional(v.number()),
    endHour: v.optional(v.number()),
    dailyLimitEnabled: v.optional(v.boolean()),
    dailyLimitCount: v.optional(v.number()),
    dailySentCount: v.optional(v.number()),
    dailySentDay: v.optional(v.string()),
    updatedAt: v.string(),
  })
    .index("by_channel_and_agent", ["channelId", "agentId"])
    .index("by_agent", ["agentId"])
    .index("by_channel", ["channelId"])
    .index("by_workspace", ["workspaceId"]),
  whatsappMessages: defineTable({
    channelId: v.id("whatsappChannels"),
    agentId: v.id("agents"),
    workspaceId: v.id("workspaces"),
    remoteJid: v.string(),
    senderName: v.optional(v.string()),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    status: v.union(
      v.literal("received"),
      v.literal("replied"),
      v.literal("skipped"),
      v.literal("error"),
    ),
    note: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_channel", ["channelId"])
    .index("by_channel_and_jid", ["channelId", "remoteJid"]),
};
