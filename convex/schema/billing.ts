import { defineTable } from "convex/server";
import { v } from "convex/values";

export const planIdValidator = v.union(
  v.literal("free"),
  v.literal("pro"),
  v.literal("team"),
  v.literal("enterprise"),
);
export const intervalValidator = v.union(v.literal("monthly"), v.literal("yearly"));

export const billingTables = {
  // No row means the Free plan.
  workspaceBilling: defineTable({
    workspaceId: v.id("workspaces"),
    plan: planIdValidator,
    interval: intervalValidator,
    cancelAtPeriodEnd: v.boolean(),
    // "admin" when the platform owner set the plan by hand.
    source: v.union(v.literal("self"), v.literal("admin")),
    updatedAt: v.string(),
  }).index("by_workspace", ["workspaceId"]),
  // One row per workspace per UTC month, so quota checks never scan runs.
  usageCounters: defineTable({
    workspaceId: v.id("workspaces"),
    month: v.string(),
    messages: v.number(),
  })
    .index("by_workspace_and_month", ["workspaceId", "month"])
    .index("by_month", ["month"]),
  // Enterprise enquiries from the pricing page.
  salesLeads: defineTable({
    userId: v.id("users"),
    name: v.string(),
    email: v.string(),
    company: v.string(),
    teamSize: v.string(),
    message: v.string(),
  }).index("by_user", ["userId"]),
};
