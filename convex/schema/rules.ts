import { defineTable } from "convex/server";
import { v } from "convex/values";

export const ruleTables = {
  companyRules: defineTable({
    workspaceId: v.id("workspaces"),
    title: v.string(),
    text: v.string(),
    enabled: v.boolean(),
  }).index("by_workspace", ["workspaceId"]),
};
