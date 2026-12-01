import { defineTable } from "convex/server";
import { v } from "convex/values";

export const valueTables = {
  companyValues: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    description: v.string(),
  }).index("by_workspace", ["workspaceId"]),
};
