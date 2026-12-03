import { defineTable } from "convex/server";
import { v, type Infer } from "convex/values";

export const assistantProposalKind = v.union(
  v.literal("create_sop"),
  v.literal("create_rule"),
  v.literal("create_agent"),
  v.literal("update_agent"),
);
export type AssistantProposalKind = Infer<typeof assistantProposalKind>;

export const assistantTargetField = v.union(
  v.literal("instructions"),
  v.literal("description"),
  v.literal("guardrail"),
  v.literal("skill"),
  v.literal("personality"),
  v.literal("integrations"),
  v.literal("settings"),
);
export type AssistantTargetField = Infer<typeof assistantTargetField>;

export const assistantProposal = v.object({
  id: v.string(),
  kind: assistantProposalKind,
  title: v.string(),
  subtitle: v.optional(v.string()),
  body: v.string(),
  beforeText: v.optional(v.string()),
  payloadJson: v.optional(v.string()),
  agentId: v.optional(v.id("agents")),
  targetField: v.optional(assistantTargetField),
  status: v.union(v.literal("pending"), v.literal("applied"), v.literal("dismissed")),
});
export type AssistantProposal = Infer<typeof assistantProposal>;

export const directPushPayload = v.object({
  id: v.string(),
  kind: v.optional(v.union(v.literal("text"), v.literal("build_patch"))),
  targetTab: v.optional(v.string()),
  title: v.optional(v.string()),
  content: v.string(),
  status: v.union(v.literal("pending"), v.literal("applied"), v.literal("fallback")),
});
export type DirectPushPayload = Infer<typeof directPushPayload>;

export const assistantTables = {
  assistantMessages: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("streaming"),
      v.literal("done"),
      v.literal("error"),
    ),
    error: v.optional(v.string()),
    pageContext: v.optional(v.string()),
    agentId: v.optional(v.id("agents")),
    agentTab: v.optional(v.string()),
    draftSnapshot: v.optional(v.string()),
    imageDataUrl: v.optional(v.string()),
    imageAutoCaptured: v.optional(v.boolean()),
    proposals: v.optional(v.array(assistantProposal)),
    directPush: v.optional(directPushPayload),
    canPushToCenterPane: v.optional(v.boolean()),
    centerPaneLabel: v.optional(v.string()),
  }).index("by_workspace_and_user", ["workspaceId", "userId"]),
  onboardingProgress: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    completedSteps: v.array(v.string()),
    skippedSteps: v.array(v.string()),
    // Optional legacy fields so existing local DB rows remain valid.
    guidedStatus: v.optional(v.any()),
    guidedMode: v.optional(v.any()),
    guidedStop: v.optional(v.any()),
    guidedDraft: v.optional(v.any()),
    updatedAt: v.string(),
  }).index("by_workspace_and_user", ["workspaceId", "userId"]),
};
