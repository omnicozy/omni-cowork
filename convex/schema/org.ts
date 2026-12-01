import { defineTable } from "convex/server";
import { v } from "convex/values";

export const orgPermission = v.union(
  v.literal("admin"),
  v.literal("editor"),
  v.literal("viewer"),
);

export const orgTables = {
  // One row per person or agent placed on the chart. parentId = who they report to.
  orgPlacements: defineTable({
    workspaceId: v.id("workspaces"),
    teamMemberId: v.optional(v.id("teamMembers")),
    agentId: v.optional(v.id("agents")),
    parentId: v.optional(v.id("orgPlacements")),
    department: v.optional(v.string()),
    permission: orgPermission,
  }).index("by_workspace", ["workspaceId"]),
};
