import { defineTable } from "convex/server";
import { v } from "convex/values";

export const workspaceRole = v.union(v.literal("owner"), v.literal("admin"), v.literal("member"), v.literal("viewer"));
export const inviteRole = v.union(v.literal("admin"), v.literal("member"), v.literal("viewer"));

export const workspaceTables = {
  workspaces: defineTable({
    name: v.string(),
    ownerId: v.id("users"),
    industry: v.optional(v.string()),
    customerType: v.optional(v.union(v.literal("b2c"), v.literal("b2b"), v.literal("both"))),
    enabledModules: v.optional(v.array(v.string())),
    // Set by the platform admin. A suspended workspace is read-only and cannot run agents.
    suspendedAt: v.optional(v.string()),
    suspendedReason: v.optional(v.string()),
  }).searchIndex("search_name", { searchField: "name" }),
  workspaceMembers: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    role: workspaceRole,
    phoneNumber: v.optional(v.string()),
    lastSeenAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_workspace_and_user", ["workspaceId", "userId"]),
  // Link invites. The token is the secret, so it is long and random.
  workspaceInvites: defineTable({
    workspaceId: v.id("workspaces"),
    token: v.string(),
    role: inviteRole,
    email: v.optional(v.string()),
    createdBy: v.id("users"),
    expiresAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_token", ["token"]),
};
