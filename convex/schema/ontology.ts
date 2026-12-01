import { defineTable } from "convex/server";
import { v } from "convex/values";
import { memoryKind } from "./knowledge";

export const ontologyScope = v.union(
  v.literal("company"),
  v.literal("project"),
  v.literal("user"),
  v.literal("contact"),
  v.literal("agent"),
);

export const improvementTarget = v.union(
  v.literal("instructions"),
  v.literal("guardrail"),
  v.literal("skill"),
);

export const improvementStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("dismissed"),
);

export const ontologyTables = {
  /** Per-contact communication profile & bonding memory (e.g. WhatsApp senders). */
  contactProfiles: defineTable({
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    remoteJid: v.string(),
    displayName: v.optional(v.string()),
    preferredLanguage: v.optional(v.string()),
    communicationStyle: v.optional(v.string()),
    summary: v.string(),
    interactionCount: v.number(),
    lastInteractionAt: v.string(),
  })
    .index("by_agent_and_jid", ["agentId", "remoteJid"])
    .index("by_workspace", ["workspaceId"]),

  /** Per-agent self-improvement settings & suggested fixes (Issues). */
  autoImproveSettings: defineTable({
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    enabled: v.boolean(),
    requireApproval: v.boolean(),
    frequency: v.union(v.literal("Daily"), v.literal("Weekly"), v.literal("Monthly")),
    lastAnalyzedAt: v.optional(v.string()),
  }).index("by_agent", ["agentId"]),

  agentImprovements: defineTable({
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    title: v.string(),
    rationale: v.string(),
    targetField: improvementTarget,
    proposedContent: v.string(),
    skillDescription: v.optional(v.string()),
    status: improvementStatus,
    createdAt: v.string(),
    resolvedAt: v.optional(v.string()),
  })
    .index("by_agent", ["agentId"])
    .index("by_workspace", ["workspaceId"]),

  /** Explicit ontology memory links for temporal tracking & cross-entity graph edges. */
  ontologyLinks: defineTable({
    workspaceId: v.id("workspaces"),
    scope: ontologyScope,
    projectId: v.optional(v.id("rooms")),
    agentId: v.optional(v.id("agents")),
    userId: v.optional(v.id("users")),
    contactJid: v.optional(v.string()),
    relation: v.union(
      v.literal("prefers"),
      v.literal("decided"),
      v.literal("applies_to"),
      v.literal("supersedes"),
    ),
    kind: memoryKind,
    label: v.string(),
    supersededAt: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_project", ["projectId"]),
};
