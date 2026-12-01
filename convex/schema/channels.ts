import { defineTable } from "convex/server";
import { v } from "convex/values";

export const whatsappStatus = v.union(
  v.literal("disconnected"),
  v.literal("qr_ready"),
  v.literal("connected"),
  v.literal("error"),
);

export const channelTables = {
  whatsappChannels: defineTable({
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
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
    updatedAt: v.string(),
  })
    .index("by_agent", ["agentId"])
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
