import { defineTable } from "convex/server";
import { v } from "convex/values";

export const platformTables = {
  // Actions taken from the platform admin console. Ordered by _creationTime.
  auditLogs: defineTable({
    actorEmail: v.string(),
    action: v.string(),
    workspaceId: v.optional(v.id("workspaces")),
    detail: v.string(),
  }),
};
