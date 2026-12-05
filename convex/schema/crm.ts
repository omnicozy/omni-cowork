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
  userId: v.optional(v.id("users")),
  name: v.string(),
  phone: v.string(),
  active: v.optional(v.boolean()),
  weight: v.optional(v.number()),
  avatarStorageId: v.optional(v.id("_storage")),
  roleLabel: v.optional(v.string()),
});

export const crmRotatorWidgetDesignValidator = v.object({
  embedStyle: v.optional(
    v.union(v.literal("floating_bubble"), v.literal("inline_card")),
  ),
  position: v.optional(
    v.union(v.literal("bottom_right"), v.literal("bottom_left")),
  ),
  avatarType: v.optional(
    v.union(v.literal("preset"), v.literal("upload")),
  ),
  avatarPreset: v.optional(
    v.union(
      v.literal("concierge"),
      v.literal("whatsapp"),
      v.literal("headset"),
      v.literal("sparkles"),
    ),
  ),
  avatarStorageId: v.optional(v.id("_storage")),
  brandName: v.optional(v.string()),
  greetingTitle: v.optional(v.string()),
  greetingMessage: v.optional(v.string()),
  ctaLabel: v.optional(v.string()),
  accentColor: v.optional(v.string()),
  surfaceTone: v.optional(
    v.union(v.literal("light"), v.literal("dark"), v.literal("warm")),
  ),
  showOnlineDot: v.optional(v.boolean()),
  showOperatorAvatars: v.optional(v.boolean()),
  designNotes: v.optional(v.string()),
  useCustomCode: v.optional(v.boolean()),
  customBubbleHtml: v.optional(v.string()),
  customHtml: v.optional(v.string()),
  customCss: v.optional(v.string()),
});

export const crmFormFieldType = v.union(
  v.literal("text"),
  v.literal("email"),
  v.literal("phone"),
  v.literal("textarea"),
  v.literal("select"),
  v.literal("radio"),
  v.literal("number"),
  v.literal("slider"),
  v.literal("date"),
  v.literal("datetime"),
  v.literal("url"),
  v.literal("file"),
);

export const crmFormFieldMapTo = v.union(
  v.literal("name"),
  v.literal("phone"),
  v.literal("email"),
  v.literal("company"),
  v.literal("notes"),
  v.literal("none"),
);

export const crmFormPricingMode = v.union(
  v.literal("none"),
  v.literal("fixed_option"),
  v.literal("per_unit"),
  v.literal("multiplier"),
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
  helpText: v.optional(v.string()),
  defaultValue: v.optional(v.union(v.string(), v.number())),
  min: v.optional(v.number()),
  max: v.optional(v.number()),
  step: v.optional(v.number()),
  unitLabel: v.optional(v.string()),
  pricingMode: v.optional(crmFormPricingMode),
  unitPrice: v.optional(v.number()),
  optionPrices: v.optional(v.record(v.string(), v.number())),
});

export const crmFormDesignValidator = v.object({
  mode: v.optional(v.union(v.literal("form"), v.literal("quote_calculator"))),
  layout: v.optional(
    v.union(v.literal("centered"), v.literal("split_hero"), v.literal("compact")),
  ),
  accentColor: v.optional(v.string()),
  surfaceTone: v.optional(
    v.union(v.literal("light"), v.literal("dark"), v.literal("warm")),
  ),
  badgeText: v.optional(v.string()),
  heroHighlight: v.optional(v.string()),
  currency: v.optional(v.string()),
  basePrice: v.optional(v.number()),
  estimateLabel: v.optional(v.string()),
  estimateRangePercent: v.optional(v.number()),
  depositPercent: v.optional(v.number()),
  showBreakdown: v.optional(v.boolean()),
  designNotes: v.optional(v.string()),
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
  v.literal("stopped"),
  v.literal("failed"),
);

export const crmAutomationTriggerType = v.union(
  v.literal("schedule"),
  v.literal("new_lead"),
  v.literal("inbound_message"),
  v.literal("no_reply_hours"),
  v.literal("stage_changed"),
);

export const crmAutomationFrequency = v.union(
  v.literal("hourly"),
  v.literal("daily"),
  v.literal("weekly"),
  v.literal("custom_hours"),
);

export const crmAutomationConversationMode = v.union(
  v.literal("new"),
  v.literal("same"),
);

export const crmAutomationSafetyMode = v.union(
  v.literal("approval"),
  v.literal("auto"),
);

export const crmAutomationRunStatus = v.union(
  v.literal("running"),
  v.literal("completed"),
  v.literal("waiting_approval"),
  v.literal("failed"),
);

export const crmAutomationApprovalStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("dismissed"),
  v.literal("executed"),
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
    customFields: v.optional(v.record(v.string(), v.string())),
    notes: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    assignedOperatorName: v.optional(v.string()),
    assignedOperatorPhone: v.optional(v.string()),
    source: crmContactSource,
    sourceFormId: v.optional(v.id("crmLeadForms")),
    sourceFormName: v.optional(v.string()),
    sourceRotatorId: v.optional(v.id("crmRotatorLinks")),
    sourceRotatorName: v.optional(v.string()),
    lastBroadcastId: v.optional(v.id("crmBroadcasts")),
    lastBroadcastName: v.optional(v.string()),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
    wonAt: v.optional(v.string()),
    attributedToBrainAt: v.optional(v.string()),
    optedOut: v.optional(v.boolean()),
    optedOutAt: v.optional(v.string()),
    optOutReason: v.optional(v.string()),
    isDemo: v.optional(v.boolean()),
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
    assignedOperatorName: v.optional(v.string()),
    assignedOperatorPhone: v.optional(v.string()),
    unreadCount: v.number(),
    lastMessageAt: v.string(),
    lastMessagePreview: v.optional(v.string()),
    escalationReason: v.optional(v.string()),
    isDemo: v.optional(v.boolean()),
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
    externalMessageId: v.optional(v.string()),
    deliveryStatus: v.optional(
      v.union(
        v.literal("queued"),
        v.literal("sent"),
        v.literal("delivered"),
        v.literal("read"),
        v.literal("failed"),
      ),
    ),
    deliveryError: v.optional(v.string()),
    deliveredAt: v.optional(v.string()),
    readAt: v.optional(v.string()),
    isDemo: v.optional(v.boolean()),
    createdAt: v.string(),
  })
    .index("by_conversation", ["conversationId"])
    .index("by_workspace", ["workspaceId"])
    .index("by_external_id", ["externalMessageId"]),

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
    isDemo: v.optional(v.boolean()),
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
    broadcastIntervalSeconds: v.optional(v.number()),
    broadcastJitterEnabled: v.optional(v.boolean()),
    broadcastDailyLimitEnabled: v.optional(v.boolean()),
    broadcastDailyLimit: v.optional(v.number()),
    broadcastDailySentCount: v.optional(v.number()),
    broadcastSentDay: v.optional(v.string()),
    restrictSalesToAssigned: v.optional(v.boolean()),
    slaReassignMinutes: v.optional(v.number()),
    metaPixelId: v.optional(v.string()),
    ga4MeasurementId: v.optional(v.string()),
    tiktokPixelId: v.optional(v.string()),
    webhookUrl: v.optional(v.string()),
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
    isDemo: v.optional(v.boolean()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace_and_status", ["workspaceId", "status"])
    .index("by_contact", ["contactId"]),

  crmBroadcasts: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    channelId: v.optional(v.id("whatsappChannels")),
    templateId: v.optional(v.id("crmTemplates")),
    messageTemplate: v.string(),
    targetStageId: v.optional(v.string()),
    targetTag: v.optional(v.string()),
    recipientCount: v.number(),
    excludedOptOutCount: v.optional(v.number()),
    sentCount: v.number(),
    failedCount: v.number(),
    status: crmBroadcastStatus,
    intervalSeconds: v.optional(v.number()),
    randomJitter: v.optional(v.boolean()),
    followUpSteps: v.optional(
      v.array(
        v.object({
          id: v.string(),
          delayHours: v.number(),
          messageTemplate: v.string(),
        }),
      ),
    ),
    createdBy: v.id("users"),
    isDemo: v.optional(v.boolean()),
    createdAt: v.string(),
    updatedAt: v.string(),
    completedAt: v.optional(v.string()),
  }).index("by_workspace", ["workspaceId"]),

  crmTemplates: defineTable({
    workspaceId: v.id("workspaces"),
    channelId: v.optional(v.id("whatsappChannels")),
    name: v.string(),
    category: v.union(
      v.literal("marketing"),
      v.literal("utility"),
      v.literal("service"),
    ),
    language: v.string(),
    body: v.string(),
    variables: v.array(v.string()),
    status: v.union(
      v.literal("draft"),
      v.literal("approved"),
      v.literal("synced"),
    ),
    externalTemplateId: v.optional(v.string()),
    lastSyncedAt: v.optional(v.string()),
    isDemo: v.optional(v.boolean()),
    createdBy: v.optional(v.id("users")),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_workspace_and_name", ["workspaceId", "name"]),

  crmRotatorLinks: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    slug: v.string(),
    mode: crmRotatorMode,
    status: crmIntakeStatus,
    companyChannelId: v.optional(v.id("whatsappChannels")),
    companyPhone: v.optional(v.string()),
    operators: v.array(crmRotatorOperatorValidator),
    messageTemplate: v.optional(v.string()),
    widgetDesign: v.optional(crmRotatorWidgetDesignValidator),
    nextOperatorIndex: v.number(),
    clicks: v.number(),
    isDemo: v.optional(v.boolean()),
    createdBy: v.optional(v.id("users")),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_slug", ["slug"]),

  crmRotatorClicks: defineTable({
    workspaceId: v.id("workspaces"),
    rotatorId: v.id("crmRotatorLinks"),
    operatorId: v.optional(v.string()),
    operatorName: v.string(),
    operatorPhone: v.string(),
    operatorUserId: v.optional(v.id("users")),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
    matchedContactId: v.optional(v.id("crmContacts")),
    createdAt: v.string(),
  }).index("by_workspace_and_created", ["workspaceId", "createdAt"]),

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
    design: v.optional(crmFormDesignValidator),
    submitButtonText: v.optional(v.string()),
    afterSubmitAction: crmFormAfterSubmitAction,
    successMessage: v.optional(v.string()),
    redirectUrl: v.optional(v.string()),
    whatsappNumber: v.optional(v.string()),
    whatsappMessageTemplate: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    submissionsCount: v.number(),
    isDemo: v.optional(v.boolean()),
    createdBy: v.optional(v.id("users")),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_slug", ["slug"]),

  crmAutomations: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    enabled: v.boolean(),
    agentId: v.optional(v.id("agents")),
    conversationMode: crmAutomationConversationMode,
    safetyMode: crmAutomationSafetyMode,
    triggerType: crmAutomationTriggerType,
    scheduleFrequency: v.optional(crmAutomationFrequency),
    scheduleTime: v.optional(v.string()),
    scheduleWeekday: v.optional(v.number()),
    scheduleEveryHours: v.optional(v.number()),
    timezoneOffsetMinutes: v.optional(v.number()),
    noReplyHours: v.optional(v.number()),
    targetStageId: v.optional(v.string()),
    conditionField: v.optional(v.string()),
    conditionOp: v.optional(v.string()),
    conditionValue: v.optional(v.string()),
    deterministicAction: v.optional(v.string()),
    deterministicTarget: v.optional(v.string()),
    instructions: v.string(),
    postToRightChat: v.boolean(),
    sendTeamDigest: v.boolean(),
    teamPhones: v.optional(v.array(v.string())),
    lastRunAt: v.optional(v.string()),
    lastRunStatus: v.optional(crmAutomationRunStatus),
    lastRunSummary: v.optional(v.string()),
    nextRunAt: v.optional(v.string()),
    runCount: v.number(),
    createdBy: v.optional(v.id("users")),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_enabled", ["enabled"]),

  crmAutomationRuns: defineTable({
    workspaceId: v.id("workspaces"),
    automationId: v.id("crmAutomations"),
    automationName: v.string(),
    agentId: v.optional(v.id("agents")),
    agentName: v.optional(v.string()),
    triggerReason: v.string(),
    status: crmAutomationRunStatus,
    summary: v.string(),
    actionsTaken: v.array(
      v.object({
        kind: v.string(),
        label: v.string(),
        detail: v.optional(v.string()),
        status: v.union(
          v.literal("done"),
          v.literal("queued_approval"),
          v.literal("approved"),
          v.literal("dismissed"),
          v.literal("failed"),
        ),
      }),
    ),
    pendingApprovals: v.optional(
      v.array(
        v.object({
          id: v.string(),
          actionType: v.union(
            v.literal("send_whatsapp_reply"),
            v.literal("move_stage"),
            v.literal("create_broadcast"),
          ),
          title: v.string(),
          summary: v.string(),
          contactId: v.optional(v.id("crmContacts")),
          conversationId: v.optional(v.id("crmConversations")),
          stageId: v.optional(v.string()),
          messageText: v.optional(v.string()),
          broadcastName: v.optional(v.string()),
          status: crmAutomationApprovalStatus,
          resolvedAt: v.optional(v.string()),
          error: v.optional(v.string()),
        }),
      ),
    ),
    contextNotes: v.optional(v.string()),
    createdAt: v.string(),
    completedAt: v.optional(v.string()),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_automation", ["automationId"]),

  crmWhatsappOutbox: defineTable({
    workspaceId: v.id("workspaces"),
    channelId: v.optional(v.id("whatsappChannels")),
    phone: v.string(),
    text: v.string(),
    kind: v.union(
      v.literal("team_digest"),
      v.literal("automation_reply"),
      v.literal("sequence_followup"),
    ),
    status: v.union(v.literal("pending"), v.literal("sent"), v.literal("failed")),
    error: v.optional(v.string()),
    createdAt: v.string(),
    sentAt: v.optional(v.string()),
  })
    .index("by_status", ["status"])
    .index("by_workspace", ["workspaceId"]),

  crmSequenceEnrollments: defineTable({
    workspaceId: v.id("workspaces"),
    broadcastId: v.id("crmBroadcasts"),
    contactId: v.id("crmContacts"),
    channelId: v.optional(v.id("whatsappChannels")),
    phone: v.string(),
    nextStepIndex: v.number(),
    nextRunAt: v.string(),
    status: v.union(
      v.literal("active"),
      v.literal("completed"),
      v.literal("replied"),
      v.literal("opted_out"),
      v.literal("cancelled"),
    ),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_status_and_next_run", ["status", "nextRunAt"])
    .index("by_contact_and_status", ["contactId", "status"])
    .index("by_broadcast", ["broadcastId"]),

  crmCatalogItems: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    category: v.optional(v.string()),
    price: v.number(),
    currency: v.string(),
    depositPercent: v.optional(v.number()),
    description: v.optional(v.string()),
    brochureUrl: v.optional(v.string()),
    active: v.boolean(),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_workspace", ["workspaceId"]),

  crmBookingPages: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    slug: v.string(),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    durationMinutes: v.number(),
    bufferMinutes: v.number(),
    workingDays: v.array(v.number()),
    startTime: v.string(),
    endTime: v.string(),
    blockedDates: v.optional(v.array(v.string())),
    timezoneOffsetMinutes: v.number(),
    locationType: v.union(
      v.literal("in_person"),
      v.literal("google_meet"),
      v.literal("whatsapp_call"),
    ),
    locationLabel: v.optional(v.string()),
    syncGoogleCalendar: v.boolean(),
    accentColor: v.optional(v.string()),
    pipelineId: v.optional(v.id("crmPipelines")),
    stageId: v.optional(v.string()),
    whatsappNumber: v.optional(v.string()),
    status: crmIntakeStatus,
    bookingsCount: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_slug", ["slug"]),

  crmBookings: defineTable({
    workspaceId: v.id("workspaces"),
    bookingPageId: v.optional(v.id("crmBookingPages")),
    bookingPageName: v.optional(v.string()),
    contactId: v.optional(v.id("crmContacts")),
    assignedTo: v.optional(v.id("users")),
    customerName: v.string(),
    customerPhone: v.optional(v.string()),
    customerEmail: v.optional(v.string()),
    notes: v.optional(v.string()),
    startAt: v.string(),
    endAt: v.string(),
    locationLabel: v.optional(v.string()),
    status: v.union(
      v.literal("confirmed"),
      v.literal("completed"),
      v.literal("cancelled"),
    ),
    googleEventId: v.optional(v.string()),
    googleEventLink: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_workspace_and_start", ["workspaceId", "startAt"])
    .index("by_page_and_start", ["bookingPageId", "startAt"]),
};
