import { defineTable } from "convex/server";
import { v, type Infer } from "convex/values";

export const messageStatus = v.union(
  v.literal("pending"),
  v.literal("streaming"),
  v.literal("done"),
  v.literal("stopped"),
  v.literal("error"),
);
export type MessageStatus = Infer<typeof messageStatus>;

/** What the model actually saw and how the run went, shown in the chat trace. */
export const runTrace = v.object({
  model: v.string(),
  systemPrompt: v.string(),
  contextMessages: v.number(),
  firstTokenMs: v.optional(v.number()),
  latencyMs: v.optional(v.number()),
  promptTokens: v.optional(v.number()),
  completionTokens: v.optional(v.number()),
  // Full text of the skills the agent may load during this run.
  skills: v.optional(v.array(v.object({ name: v.string(), instructions: v.string() }))),
  // Whether the web tools were offered during this run.
  webEnabled: v.optional(v.boolean()),
  // Audience trust boundary: "internal" (team members) vs "external" (public guests/contacts).
  audience: v.optional(v.union(v.literal("internal"), v.literal("external"))),
  // Which workspace knowledge tools were offered, and for whom (set server-side, never by the client).
  knowledge: v.optional(
    v.object({
      workspaceId: v.id("workspaces"),
      agentId: v.id("agents"),
      search: v.boolean(),
      memory: v.boolean(),
      audience: v.optional(v.union(v.literal("internal"), v.literal("external"))),
    }),
  ),
  // Which project-scoped docs & memory tools were offered for this run (set server-side only).
  project: v.optional(
    v.object({
      roomId: v.id("rooms"),
      workspaceId: v.id("workspaces"),
      agentName: v.string(),
      hasDocs: v.boolean(),
      memory: v.boolean(),
      canvas: v.optional(v.boolean()),
      activeCanvasItemId: v.optional(v.id("projectCanvasItems")),
      instructionAgentId: v.optional(v.id("agents")),
    }),
  ),
  // Acting user & company ontology context for SOP lookup, user memory, and permission gates.
    company: v.optional(
    v.object({
      workspaceId: v.id("workspaces"),
      userId: v.id("users"),
      hasActiveSops: v.boolean(),
      canEditSharedMemory: v.boolean(),
      audience: v.optional(v.union(v.literal("internal"), v.literal("external"))),
    }),
  ),
  // Sanitized untrusted UI snapshot captured from the active workspace screen.
  uiSnapshot: v.optional(v.string()),
  // Multi-turn Live UI Inspector continuation depth (capped <= 4) & prompt.
  inspectChainDepth: v.optional(v.number()),
  inspectContinuationPrompt: v.optional(v.string()),
});
export type RunTrace = Infer<typeof runTrace>;

export const testChatTables = {
  testSessions: defineTable({
    agentId: v.id("agents"),
    userId: v.id("users"),
    title: v.string(),
    messageCount: v.number(),
    lastMessageAt: v.string(),
  }).index("by_agent_and_user_and_last_message", ["agentId", "userId", "lastMessageAt"]),
  testMessages: defineTable({
    sessionId: v.id("testSessions"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    imageDataUrl: v.optional(v.string()),
    status: messageStatus,
    error: v.optional(v.string()),
    trace: v.optional(runTrace),
  }).index("by_session", ["sessionId"]),
};
