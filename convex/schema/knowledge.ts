import { defineTable } from "convex/server";
import { v } from "convex/values";

export const docVisibility = v.union(v.literal("internal"), v.literal("external"));

export const memoryKind = v.union(
  v.literal("decision"),
  v.literal("client_fact"),
  v.literal("preference"),
  v.literal("constraint"),
);

export const knowledgeTables = {
  // Document metadata only. The text lives in knowledgeChunks so list queries stay small.
  knowledgeDocs: defineTable({
    workspaceId: v.id("workspaces"),
    title: v.string(),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    summary: v.optional(v.string()),
    visibility: v.optional(docVisibility),
    charCount: v.number(),
    chunkCount: v.number(),
  }).index("by_workspace", ["workspaceId"]),
  knowledgeChunks: defineTable({
    workspaceId: v.id("workspaces"),
    docId: v.id("knowledgeDocs"),
    title: v.string(),
    text: v.string(),
  })
    .index("by_doc", ["docId"])
    .searchIndex("search_text", { searchField: "text", filterFields: ["workspaceId"] }),
  // Agent-specific reference files (searchable alongside company knowledge).
  agentDocs: defineTable({
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    title: v.string(),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    summary: v.optional(v.string()),
    visibility: v.optional(docVisibility),
    charCount: v.number(),
    chunkCount: v.number(),
  })
    .index("by_agent", ["agentId"])
    .index("by_workspace", ["workspaceId"]),
  agentChunks: defineTable({
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    docId: v.id("agentDocs"),
    title: v.string(),
    text: v.string(),
  })
    .index("by_doc", ["docId"])
    .searchIndex("search_text", { searchField: "text", filterFields: ["agentId"] }),
  // Short facts an agent chose to keep. Ordered by _creationTime, oldest first.
  agentMemories: defineTable({
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    text: v.string(),
    kind: v.optional(memoryKind),
    supersededAt: v.optional(v.string()),
    updatedAt: v.optional(v.string()),
  })
    .index("by_agent", ["agentId"])
    .index("by_workspace", ["workspaceId"]),
  // Personal preferences & notes for one logged-in user inside one company.
  userMemories: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    text: v.string(),
    kind: v.optional(memoryKind),
    supersededAt: v.optional(v.string()),
    updatedAt: v.optional(v.string()),
  }).index("by_workspace_and_user", ["workspaceId", "userId"]),
  knowledgeSettings: defineTable({
    workspaceId: v.id("workspaces"),
    ragEnabled: v.boolean(),
    topK: v.number(),
    memoryEnabled: v.boolean(),
    maxMemories: v.number(),
  }).index("by_workspace", ["workspaceId"]),
  // Approved company-wide memories & decisions (inherited by Internal/Department projects).
  companyMemories: defineTable({
    workspaceId: v.id("workspaces"),
    text: v.string(),
    kind: v.optional(memoryKind),
    sourceRoomName: v.optional(v.string()),
    approvedBy: v.optional(v.id("users")),
    createdAt: v.string(),
  }).index("by_workspace", ["workspaceId"]),
};
