import { defineTable } from "convex/server";
import { v } from "convex/values";

export const lineageOutcome = v.union(
  v.literal("allowed"),
  v.literal("blocked"),
  v.literal("error"),
);

export const checkStatus = v.union(
  v.literal("pass"),
  v.literal("fail"),
  v.literal("running"),
);

export const governanceTables = {
  // Structured audit trail of agent tool executions, SOP lookups, memory mutations, and accuracy runs.
  decisionLineage: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.optional(v.id("users")),
    actorName: v.string(),
    agentId: v.optional(v.id("agents")),
    agentName: v.optional(v.string()),
    roomId: v.optional(v.id("rooms")),
    action: v.string(),
    summary: v.string(),
    outcome: lineageOutcome,
    resultNote: v.optional(v.string()),
    createdAt: v.string(),
  }).index("by_workspace", ["workspaceId"]),

  // Competency Questions configured by company admins to verify accuracy and honest abstention.
  competencyChecks: defineTable({
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    question: v.string(),
    expectedKeywords: v.array(v.string()),
    shouldAbstain: v.boolean(),
    lastStatus: v.optional(checkStatus),
    lastAnswer: v.optional(v.string()),
    lastReason: v.optional(v.string()),
    lastCheckedAt: v.optional(v.string()),
  }).index("by_workspace", ["workspaceId"]),
};
