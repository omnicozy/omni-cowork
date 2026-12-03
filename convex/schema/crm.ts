import { defineTable } from "convex/server";
import { v } from "convex/values";

export const crmStageValidator = v.object({
  id: v.string(),
  name: v.string(),
  color: v.string(),
  order: v.number(),
});

export const crmContactSource = v.union(
  v.literal("whatsapp"),
  v.literal("manual"),
  v.literal("import"),
  v.literal("form"),
);

export const crmRotatorMode = v.union(
  v.literal("round_robin"),
  v.literal("random"),
  v.literal("sequential"),
);

export const crmIntakeStatus = v.union(
  v.literal("active"),
  v.literal("paused"),
);

export const crmRotatorOperatorValidator = v.object({
  id: v.optional(v.string()),
  name: v.string(),
  phone: v.string(),
  active: v.optional(v.boolean()),
  weight: v.optional(v.number()),
});

export const crmFormFieldType = v.union(
  v.literal("text"),
  v.literal("email"),
  v.literal("phone"),
  v.literal("textarea"),
  v.literal("select"),
  v.literal("number"),
);

export const crmFormFieldMapTo = v.union(
  v.literal("name"),
  v.literal("phone"),
  v.literal("email"),
  v.literal("company"),
  v.literal("notes"),
  v.literal("none"),
);

export const crmFormAfterSubmitAction = v.union(
  v.literal("message"),
  v.literal("redirect"),
  v.literal("whatsapp"),
);

export const crmLeadFormFieldValidator = v.object({
  id: v.string(),
  label: v.string(),
  type: crmFormFieldType,
  required: v.boolean(),
  placeholder: v.optional(v.string()),
  options: v.optional(v.array(v.string())),
  mapTo: v.optional(crmFormFieldMapTo),
});

export const crmConversationMode = v.union(
  v.literal("ai"),
  v.literal("manual"),
);

export const crmConversationStatus = v.union(
  v.literal("open"),
  v.literal("needs_human"),
  v.literal("closed"),
);

export const crmMessageDirection = v.union(
  v.literal("inbound"),
  v.literal("outbound_ai"),
  v.literal("outbound_human"),
  v.literal("whisper"),
);

export const crmStageSuggestionStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("dismissed"),
);

export const crmBroadcastStatus = v.union(
  v.literal("draft"),
  v.literal("sending"),
  v.literal("completed"),
  v.literal("failed"),
);

export const crmTables = {
  crmPipelines: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    stages: v.array(crmStageValidator),
    isDefault: v.boolean(),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_workspace", ["workspaceId"]),

  crmContacts: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    company: v.optional(v.string()),
    pipelineId: v.id("crmPipelines"),
    stageId: v.string(),
    dealValue: v.optional(v.number()),
    currency: v.optional(v.string()),
    tags: v.array(v.string()),
    notes: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    source: crmContactSource,
    lastContactedAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_workspace_and_phone", ["workspaceId", "phone"])
    .index("by_pipeline_and_stage", ["pipelineId", "stageId"]),

  crmConversations: defineTable({
    workspaceId: v.id("workspaces"),
    contactId: v.id("crmContacts"),
    channelId: v.id("whatsappChannels"),
    externalJid: v.string(),
    mode: crmConversationMode,
    status: crmConversationStatus,
    assignedTo: v.optional(v.id("users")),
    unreadCount: v.number(),
    lastMessageAt: v.string(),
    lastMessagePreview: v.optional(v.string()),
    escalationReason: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace_and_last_message", ["workspaceId", "lastMessageAt"])
    .index("by_channel_and_jid", ["channelId", "externalJid"])
    .index("by_contact", ["contactId"]),

  crmMessages: defineTable({
    workspaceId: v.id("workspaces"),
    conversationId: v.id("crmConversations"),
    direction: crmMessageDirection,
    senderUserId: v.optional(v.id("users")),
    senderAgentId: v.optional(v.id("agents")),
    senderName: v.optional(v.string()),
    content: v.string(),
    createdAt: v.string(),
  })
    .index("by_conversation", ["conversationId"])
    .index("by_workspace", ["workspaceId"]),

  crmTasks: defineTable({
    workspaceId: v.id("workspaces"),
    contactId: v.optional(v.id("crmContacts")),
    title: v.string(),
    description: v.optional(v.string()),
    dueAt: v.optional(v.string()),
    completed: v.boolean(),
    completedAt: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    createdBy: v.id("users"),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_contact", ["contactId"]),

  crmSettings: defineTable({
    workspaceId: v.id("workspaces"),
    escalationKeywords: v.array(v.string()),
    autoCreateContacts: v.boolean(),
    defaultCurrency: v.string(),
    deviceAlertEnabled: v.optional(v.boolean()),
    deviceAlertNumbers: v.optional(v.array(v.string())),
    deviceAlertWaitSeconds: v.optional(v.number()),
    deviceAlertCooldownMinutes: v.optional(v.number()),
    lastDeviceAlertAt: v.optional(v.string()),
    updatedAt: v.string(),
  }).index("by_workspace", ["workspaceId"]),

  crmStageSuggestions: defineTable({
    workspaceId: v.id("workspaces"),
    contactId: v.id("crmContacts"),
    conversationId: v.optional(v.id("crmConversations")),
    fromStageId: v.string(),
    toStageId: v.string(),
    confidence: v.optional(v.number()),
    reason: v.string(),
    status: crmStageSuggestionStatus,
    resolvedBy: v.optional(v.id("users")),
    resolvedAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace_and_status", ["workspaceId", "status"])
    .index("by_contact", ["contactId"]),

  crmBroadcasts: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    channelId: v.optional(v.id("whatsappChannels")),
    messageTemplate: v.string(),
    targetStageId: v.optional(v.string()),
    targetTag: v.optional(v.string()),
    recipientCount: v.number(),
    sentCount: v.number(),
    failedCount: v.number(),
    status: crmBroadcastStatus,
    createdBy: v.id("users"),
    createdAt: v.string(),
    updatedAt: v.string(),
    completedAt: v.optional(v.string()),
  }).index("by_workspace", ["workspaceId"]),

  crmRotatorLinks: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    slug: v.string(),
    mode: crmRotatorMode,
    status: crmIntakeStatus,
    operators: v.array(crmRotatorOperatorValidator),
    messageTemplate: v.optional(v.string()),
    nextOperatorIndex: v.number(),
    clicks: v.number(),
    createdBy: v.optional(v.id("users")),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_slug", ["slug"]),

  crmLeadForms: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    slug: v.string(),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    status: crmIntakeStatus,
    pipelineId: v.id("crmPipelines"),
    stageId: v.string(),
    fields: v.array(crmLeadFormFieldValidator),
    submitButtonText: v.optional(v.string()),
    afterSubmitAction: crmFormAfterSubmitAction,
    successMessage: v.optional(v.string()),
    redirectUrl: v.optional(v.string()),
    whatsappNumber: v.optional(v.string()),
    whatsappMessageTemplate: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    submissionsCount: v.number(),
    createdBy: v.optional(v.id("users")),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_slug", ["slug"]),
};
