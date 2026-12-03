import { defineTable } from "convex/server";
import { v } from "convex/values";

export const connectionTables = {
  /** Private workspace-scoped external API keys and OAuth tokens. Never return tokens to clients. */
  workspaceConnections: defineTable({
    workspaceId: v.id("workspaces"),
    agentId: v.optional(v.id("agents")),
    provider: v.string(),
    status: v.union(v.literal("connected"), v.literal("error")),
    accountLabel: v.string(),
    baseUrl: v.optional(v.string()),
    accessToken: v.string(),
    refreshToken: v.optional(v.string()),
    secondarySecret: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    scopes: v.optional(v.string()),
    connectedBy: v.id("users"),
    updatedAt: v.number(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_workspace_provider", ["workspaceId", "provider"])
    .index("by_workspace_agent_provider", ["workspaceId", "agentId", "provider"]),

  /** Short-lived CSRF state tokens for OAuth flows. */
  oauthStates: defineTable({
    state: v.string(),
    workspaceId: v.id("workspaces"),
    agentId: v.optional(v.id("agents")),
    userId: v.id("users"),
    provider: v.string(),
    redirectAfter: v.string(),
    expiresAt: v.number(),
  })
    .index("by_state", ["state"])
    .index("by_workspace", ["workspaceId"]),
};
