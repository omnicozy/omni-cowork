import { defineTable } from "convex/server";
import { v } from "convex/values";

export const notificationPrefs = v.object({
  productUpdates: v.boolean(),
  usageAlerts: v.boolean(),
  memberActivity: v.boolean(),
  weeklyDigest: v.boolean(),
});

export const settingsTables = {
  // Account-level preferences, one row per user.
  userSettings: defineTable({
    userId: v.id("users"),
    displayName: v.optional(v.string()),
    timezone: v.optional(v.string()),
    language: v.string(),
    density: v.union(v.literal("comfortable"), v.literal("compact")),
    avatarColor: v.string(),
    notifications: notificationPrefs,
    adaptToPersonalStyle: v.optional(v.boolean()),
  }).index("by_user", ["userId"]),
  // Defaults applied to agents created in a workspace.
  workspaceSettings: defineTable({
    workspaceId: v.id("workspaces"),
    defaultModel: v.union(v.literal("lite"), v.literal("pro")),
    defaultMaxRunsPerDay: v.number(),
    defaultMaxStepsPerRun: v.number(),
  }).index("by_workspace", ["workspaceId"]),
};
