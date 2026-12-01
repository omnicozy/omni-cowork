import { defineTable } from "convex/server";
import { v } from "convex/values";

export const teamTables = {
  teamMembers: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    title: v.string(),
    department: v.optional(v.string()),
    email: v.optional(v.string()),
    jobDescription: v.optional(v.string()),
  }).index("by_workspace", ["workspaceId"]),
};
