import { defineTable } from "convex/server";
import { v } from "convex/values";

export const discoveryMode = v.union(v.literal("company"), v.literal("client"));

export const discoveryMessage = v.object({
  id: v.string(),
  role: v.union(v.literal("user"), v.literal("assistant")),
  content: v.string(),
  createdAt: v.string(),
});

export const discoveryTables = {
  discoverySessions: defineTable({
    workspaceId: v.id("workspaces"),
    roomId: v.optional(v.id("rooms")),
    userId: v.id("users"),
    mode: discoveryMode,
    subjectName: v.string(),
    seedUrl: v.optional(v.string()),
    seedNotes: v.optional(v.string()),
    extractedContext: v.optional(v.string()),
    messages: v.array(discoveryMessage),
    status: v.union(
      v.literal("interviewing"),
      v.literal("streaming"),
      v.literal("synthesizing"),
      v.literal("ready"),
      v.literal("saved"),
      v.literal("error"),
    ),
    error: v.optional(v.string()),
    draftTitle: v.optional(v.string()),
    draftSummary: v.optional(v.string()),
    draftMarkdown: v.optional(v.string()),
    savedDocId: v.optional(v.string()),
    savedCanvasItemId: v.optional(v.id("projectCanvasItems")),
    updatedAt: v.string(),
  })
    .index("by_workspace_and_mode", ["workspaceId", "mode"])
    .index("by_room", ["roomId"]),
};
