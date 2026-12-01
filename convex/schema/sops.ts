import { defineTable } from "convex/server";
import { v } from "convex/values";

export const sopStatus = v.union(v.literal("draft"), v.literal("active"));
export const sopVisibility = v.union(v.literal("internal"), v.literal("external"));

export const sopTables = {
  sops: defineTable({
    workspaceId: v.id("workspaces"),
    title: v.string(),
    department: v.optional(v.string()),
    status: sopStatus,
    visibility: v.optional(sopVisibility),
    body: v.string(),
  }).index("by_workspace", ["workspaceId"]),
};
