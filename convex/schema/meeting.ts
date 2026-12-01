import { defineTable } from "convex/server";
import { v } from "convex/values";

export const meetingActor = v.union(
  v.object({ type: v.literal("user"), userId: v.id("users"), name: v.string() }),
  v.object({ type: v.literal("agent"), agentId: v.id("agents"), name: v.string() }),
);

export const meetingTables = {
  meetings: defineTable({
    workspaceId: v.id("workspaces"),
    title: v.string(),
    agenda: v.optional(v.string()),
    participantsNote: v.optional(v.string()),
    groundingPrompt: v.string(),
    facilitatorMode: v.boolean(),
    facilitatorAgentId: v.optional(v.id("agents")),
    participantAgentIds: v.array(v.id("agents")),
    participantUserIds: v.array(v.id("users")),
    currentPresenter: v.optional(meetingActor),
    notesMarkdown: v.string(),
    notesUpdatedAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_workspace", ["workspaceId"]),

  meetingBlocks: defineTable({
    meetingId: v.id("meetings"),
    workspaceId: v.id("workspaces"),
    presenter: meetingActor,
    title: v.string(),
    kind: v.union(v.literal("markdown"), v.literal("html"), v.literal("image")),
    content: v.string(),
    imageDataUrl: v.optional(v.string()),
    fileStorageId: v.optional(v.id("_storage")),
    fileMimeType: v.optional(v.string()),
    // Normalized 0..1 freehand strokes JSON: [{ id, color, width, mode: "pen"|"highlighter", points: [{x, y}] }]
    annotationsJson: v.optional(v.string()),
    stickyNotes: v.optional(
      v.array(
        v.object({
          id: v.string(),
          text: v.string(),
          color: v.string(),
          authorName: v.string(),
          x: v.number(),
          y: v.number(),
        }),
      ),
    ),
    createdAt: v.number(),
  }).index("by_meeting", ["meetingId"]),

  meetingThreads: defineTable({
    meetingId: v.id("meetings"),
    workspaceId: v.id("workspaces"),
    title: v.string(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    lastMessageAt: v.number(),
  }).index("by_meeting", ["meetingId"]),

  meetingViews: defineTable({
    meetingId: v.id("meetings"),
    workspaceId: v.id("workspaces"),
    kind: v.union(v.literal("board"), v.literal("doc"), v.literal("web")),
    title: v.string(),
    content: v.string(),
    url: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_meeting", ["meetingId"]),

  meetingMessages: defineTable({
    meetingId: v.id("meetings"),
    threadId: v.optional(v.id("meetingThreads")),
    workspaceId: v.id("workspaces"),
    sender: v.union(
      v.object({ type: v.literal("user"), userId: v.id("users"), name: v.string() }),
      v.object({ type: v.literal("agent"), agentId: v.id("agents"), name: v.string() }),
      v.object({ type: v.literal("system") }),
    ),
    content: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("streaming"),
      v.literal("done"),
      v.literal("stopped"),
      v.literal("error"),
    ),
    error: v.optional(v.string()),
    linkedBlockId: v.optional(v.id("meetingBlocks")),
    createdAt: v.number(),
  })
    .index("by_meeting", ["meetingId"])
    .index("by_meeting_and_thread", ["meetingId", "threadId"]),

  meetingVault: defineTable({
    workspaceId: v.id("workspaces"),
    title: v.string(),
    groundingPrompt: v.string(),
    notesMarkdown: v.string(),
    excerptSummary: v.string(),
    participantNames: v.array(v.string()),
    blockCount: v.number(),
    messageCount: v.number(),
    archivedAt: v.number(),
    archivedBy: v.id("users"),
  }).index("by_workspace_and_archived", ["workspaceId", "archivedAt"]),
};
