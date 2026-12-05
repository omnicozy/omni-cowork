import { defineTable } from "convex/server";
import { v } from "convex/values";

export const marketingCampaignStatus = v.union(
  v.literal("draft"),
  v.literal("active"),
  v.literal("completed"),
);

export const marketingDocFolder = v.union(
  v.literal("positioning"),
  v.literal("icp"),
  v.literal("offer"),
  v.literal("messaging"),
  v.literal("campaign"),
  v.literal("content"),
  v.literal("funnel"),
  v.literal("other"),
);

export const marketingTables = {
  marketingCampaigns: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    slug: v.string(),
    goal: v.optional(v.string()),
    offerSummary: v.optional(v.string()),
    status: marketingCampaignStatus,
    roomId: v.optional(v.id("rooms")),
    proposedDeliverables: v.array(
      v.object({
        id: v.string(),
        title: v.string(),
        folder: marketingDocFolder,
        description: v.string(),
        status: v.union(v.literal("pending"), v.literal("drafted")),
        docId: v.optional(v.id("marketingDocs")),
      }),
    ),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_workspace_and_slug", ["workspaceId", "slug"]),

  marketingDocs: defineTable({
    workspaceId: v.id("workspaces"),
    campaignId: v.optional(v.id("marketingCampaigns")),
    folder: marketingDocFolder,
    title: v.string(),
    content: v.string(),
    summary: v.optional(v.string()),
    status: v.union(v.literal("draft"), v.literal("active"), v.literal("archived")),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_campaign", ["campaignId"]),
};
