import { defineTable } from "convex/server";
import { v, type Infer } from "convex/values";
import { assistantProposal, directPushPayload } from "./assistant";
import { memoryKind } from "./knowledge";
import { runTrace } from "./test_chat";

export const uiActionType = v.union(
  v.literal("click"),
  v.literal("type"),
  v.literal("toggle"),
  v.literal("select"),
  v.literal("scroll"),
  v.literal("navigate"),
);
export type UiActionType = Infer<typeof uiActionType>;

export const uiActionStep = v.object({
  id: v.string(),
  action: uiActionType,
  targetId: v.optional(v.string()),
  targetLabel: v.string(),
  value: v.optional(v.string()),
  path: v.optional(v.string()),
  thought: v.optional(v.string()),
  destructive: v.optional(v.boolean()),
});
export type UiActionStep = Infer<typeof uiActionStep>;

export const uiActionPlanStatus = v.union(
  v.literal("proposed"),
  v.literal("approved"),
  v.literal("cancelled"),
  v.literal("completed"),
  v.literal("stopped"),
);
export type UiActionPlanStatus = Infer<typeof uiActionPlanStatus>;

export const uiActionPlanMode = v.union(
  v.literal("execute"),
  v.literal("inspect"),
);
export type UiActionPlanMode = Infer<typeof uiActionPlanMode>;

export const uiActionPlan = v.object({
  id: v.string(),
  summary: v.string(),
  mode: v.optional(uiActionPlanMode),
  steps: v.array(uiActionStep),
  requiresApproval: v.boolean(),
  status: uiActionPlanStatus,
  agentId: v.optional(v.id("agents")),
  agentName: v.optional(v.string()),
  agentColor: v.optional(v.string()),
  completedSteps: v.optional(v.number()),
  error: v.optional(v.string()),
  createdAt: v.optional(v.number()),
  executedAt: v.optional(v.string()),
  resolvedAt: v.optional(v.string()),
  resolvedByName: v.optional(v.string()),
});
export type UiActionPlan = Infer<typeof uiActionPlan>;

export const projectStatus = v.union(v.literal("active"), v.literal("archived"));
export const projectOwnerType = v.union(v.literal("client"), v.literal("internal"));
export const canvasItemKind = v.union(v.literal("doc"), v.literal("code"), v.literal("web"), v.literal("board"));
export const projectStage = v.union(
  v.literal("discovery"),
  v.literal("proposal"),
  v.literal("negotiation"),
  v.literal("delivery"),
  v.literal("completed"),
);

export const roomMessageStatus = v.union(
  v.literal("pending"),
  v.literal("streaming"),
  v.literal("done"),
  v.literal("stopped"),
  v.literal("error"),
  // The agent chose to stay silent; hidden from the room.
  v.literal("skipped"),
);

export const roomSender = v.union(
  v.object({ type: v.literal("user"), userId: v.id("users"), name: v.string() }),
  v.object({ type: v.literal("agent"), agentId: v.id("agents") }),
  // Notices from the platform, e.g. a hand-off chain was stopped by a safeguard.
  v.object({ type: v.literal("system") }),
);

export const roomTables = {
  rooms: defineTable({
    workspaceId: v.id("workspaces"),
    roomKind: v.optional(
      v.union(
        v.literal("project"),
        v.literal("meeting"),
        v.literal("lounge"),
        v.literal("app"),
      ),
    ),
    appSlug: v.optional(v.string()),
    marketingKind: v.optional(v.union(v.literal("evergreen"), v.literal("campaign"))),
    marketingCampaignId: v.optional(v.id("marketingCampaigns")),
    utmCampaign: v.optional(v.string()),
    name: v.string(),
    description: v.optional(v.string()),
    agenda: v.optional(v.string()),
    participantsNote: v.optional(v.string()),
    groundingPrompt: v.optional(v.string()),
    facilitatorMode: v.optional(v.boolean()),
    notesMarkdown: v.optional(v.string()),
    notesUpdatedAt: v.optional(v.number()),
    ownerType: v.optional(projectOwnerType),
    department: v.optional(v.string()),
    clientName: v.optional(v.string()),
    primaryContact: v.optional(v.string()),
    stage: v.optional(projectStage),
    linkedSopIds: v.optional(v.array(v.id("sops"))),
    status: v.optional(projectStatus),
    archivedAt: v.optional(v.string()),
    participantAgentIds: v.array(v.id("agents")),
    participantUserIds: v.optional(v.array(v.id("users"))),
    currentPresenter: v.optional(
      v.union(
        v.object({ type: v.literal("user"), userId: v.id("users"), name: v.string() }),
        v.object({ type: v.literal("agent"), agentId: v.id("agents"), name: v.string() }),
      ),
    ),
    briefCanvasItemId: v.optional(v.id("projectCanvasItems")),
    briefThreadId: v.optional(v.id("projectThreads")),
    briefContent: v.optional(v.string()),
    lastActiveCanvasItemId: v.optional(v.id("projectCanvasItems")),
    createdBy: v.id("users"),
    lastMessageAt: v.string(),
  }).index("by_workspace_and_last_message", ["workspaceId", "lastMessageAt"]),
  // Multiple chat threads inside a single project (like ChatGPT Projects).
  projectThreads: defineTable({
    roomId: v.id("rooms"),
    workspaceId: v.id("workspaces"),
    title: v.string(),
    titleSource: v.optional(v.union(v.literal("default"), v.literal("auto"), v.literal("manual"))),
    status: projectStatus,
    pinned: v.optional(v.boolean()),
    archivedAt: v.optional(v.string()),
    createdBy: v.id("users"),
    lastMessageAt: v.string(),
  }).index("by_room_and_last_message", ["roomId", "lastMessageAt"]),
  roomMessages: defineTable({
    roomId: v.id("rooms"),
    threadId: v.optional(v.id("projectThreads")),
    sender: roomSender,
    content: v.string(),
    mentionedAgentIds: v.array(v.id("agents")),
    status: roomMessageStatus,
    error: v.optional(v.string()),
    // 0 for human messages; +1 for every agent hand-off step.
    depth: v.number(),
    trace: v.optional(runTrace),
    instructionDraft: v.optional(
      v.object({
        agentId: v.id("agents"),
        title: v.string(),
        markdown: v.string(),
        status: v.union(v.literal("pending"), v.literal("applied"), v.literal("dismissed")),
      }),
    ),
    directPush: v.optional(directPushPayload),
    canPushToCenterPane: v.optional(v.boolean()),
    buildTargetTab: v.optional(v.string()),
    hasPresentationBoard: v.optional(v.boolean()),
    canAct: v.optional(v.boolean()),
    proposals: v.optional(v.array(assistantProposal)),
    workspaceNavDirective: v.optional(
      v.object({
        id: v.string(),
        page: v.string(),
        route: v.string(),
        label: v.string(),
        status: v.union(v.literal("pending"), v.literal("applied")),
      }),
    ),
    crmSteps: v.optional(
      v.array(
        v.object({
          id: v.string(),
          label: v.string(),
          detail: v.optional(v.string()),
          status: v.union(
            v.literal("done"),
            v.literal("waiting_approval"),
            v.literal("approved"),
            v.literal("dismissed"),
          ),
        }),
      ),
    ),
    crmFollowDirective: v.optional(
      v.object({
        id: v.string(),
        tab: v.union(
          v.literal("inbox"),
          v.literal("pipeline"),
          v.literal("contacts"),
          v.literal("links"),
          v.literal("forms"),
          v.literal("broadcasts"),
          v.literal("automations"),
          v.literal("settings"),
        ),
        contactId: v.optional(v.string()),
        conversationId: v.optional(v.string()),
        search: v.optional(v.string()),
        highlightLabel: v.optional(v.string()),
        draftReply: v.optional(v.string()),
        broadcastDraft: v.optional(
          v.object({
            name: v.optional(v.string()),
            targetStageId: v.optional(v.string()),
            targetTag: v.optional(v.string()),
            messageTemplate: v.optional(v.string()),
          }),
        ),
        rotatorDesignDraft: v.optional(
          v.object({
            useCustomCode: v.optional(v.boolean()),
            customBubbleHtml: v.optional(v.string()),
            customHtml: v.optional(v.string()),
            customCss: v.optional(v.string()),
            embedStyle: v.optional(
              v.union(v.literal("floating_bubble"), v.literal("inline_card")),
            ),
            position: v.optional(
              v.union(v.literal("bottom_right"), v.literal("bottom_left")),
            ),
            brandName: v.optional(v.string()),
            greetingTitle: v.optional(v.string()),
            greetingMessage: v.optional(v.string()),
            ctaLabel: v.optional(v.string()),
            accentColor: v.optional(v.string()),
            surfaceTone: v.optional(
              v.union(v.literal("light"), v.literal("dark"), v.literal("warm")),
            ),
          }),
        ),
        status: v.union(v.literal("pending"), v.literal("applied")),
      }),
    ),
    crmProposals: v.optional(
      v.array(
        v.object({
          id: v.string(),
          actionType: v.union(
            v.literal("move_stage"),
            v.literal("update_contact"),
            v.literal("send_whatsapp_reply"),
            v.literal("upsert_rotator_link"),
            v.literal("create_broadcast"),
          ),
          title: v.string(),
          summary: v.string(),
          payloadJson: v.string(),
          status: v.union(
            v.literal("pending"),
            v.literal("approved"),
            v.literal("dismissed"),
          ),
          error: v.optional(v.string()),
          resolvedByName: v.optional(v.string()),
          resolvedAt: v.optional(v.string()),
        }),
      ),
    ),
    uiActionPlan: v.optional(uiActionPlan),
  })
    .index("by_room", ["roomId"])
    .index("by_room_and_thread", ["roomId", "threadId"]),
  // One row per agent run, so the per-minute cap is checked without scanning messages.
  roomRuns: defineTable({
    roomId: v.id("rooms"),
    agentId: v.id("agents"),
    messageId: v.id("roomMessages"),
    parentMessageId: v.optional(v.id("roomMessages")),
    depth: v.number(),
    createdAt: v.string(),
  }).index("by_room_and_created", ["roomId", "createdAt"]),
  // Project-scoped source documents (strictly isolated to one project/room).
  projectDocs: defineTable({
    roomId: v.id("rooms"),
    workspaceId: v.id("workspaces"),
    title: v.string(),
    sourceUrl: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    summary: v.optional(v.string()),
    charCount: v.number(),
    chunkCount: v.number(),
  }).index("by_room", ["roomId"]),
  projectDocChunks: defineTable({
    roomId: v.id("rooms"),
    docId: v.id("projectDocs"),
    title: v.string(),
    text: v.string(),
  })
    .index("by_doc", ["docId"])
    .index("by_room", ["roomId"])
    .searchIndex("search_text", { searchField: "text", filterFields: ["roomId"] }),
  // Project-scoped memory notes shared by all agents in this project until archived/deleted.
  projectMemories: defineTable({
    roomId: v.id("rooms"),
    workspaceId: v.id("workspaces"),
    text: v.string(),
    kind: v.optional(memoryKind),
    supersededAt: v.optional(v.string()),
    updatedAt: v.optional(v.string()),
    source: v.optional(v.union(v.literal("agent"), v.literal("user"))),
    agentName: v.optional(v.string()),
  }).index("by_room", ["roomId"]),
  // Multi-tab workspace canvas items (live docs, code + preview, web references).
  projectCanvasItems: defineTable({
    roomId: v.id("rooms"),
    workspaceId: v.id("workspaces"),
    kind: canvasItemKind,
    title: v.string(),
    content: v.string(),
    previousContent: v.optional(v.string()),
    language: v.optional(v.string()),
    url: v.optional(v.string()),
    updatedAt: v.string(),
    updatedBy: v.optional(v.union(v.literal("user"), v.literal("agent"))),
    agentName: v.optional(v.string()),
    lastThreadId: v.optional(v.id("projectThreads")),
  }).index("by_room", ["roomId"]),
  // Approval-gated agent edit proposals for Document tabs (Code tabs remain automatic).
  canvasProposals: defineTable({
    roomId: v.id("rooms"),
    workspaceId: v.id("workspaces"),
    messageId: v.id("roomMessages"),
    targetItemId: v.optional(v.id("projectCanvasItems")),
    agentName: v.string(),
    title: v.string(),
    content: v.string(),
    mode: v.union(v.literal("replace"), v.literal("append")),
    status: v.union(v.literal("pending"), v.literal("applied"), v.literal("dismissed")),
    createdAt: v.string(),
  })
    .index("by_room", ["roomId"])
    .index("by_message", ["messageId"]),
  // Approval-gated promotion of Internal project docs or decisions into main Company Knowledge/Memory.
  companyPromotionRequests: defineTable({
    workspaceId: v.id("workspaces"),
    roomId: v.id("rooms"),
    roomName: v.string(),
    kind: v.union(v.literal("doc"), v.literal("memory")),
    sourceId: v.string(),
    title: v.string(),
    content: v.string(),
    memoryKind: v.optional(memoryKind),
    requestedBy: v.id("users"),
    requestedByName: v.string(),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected")),
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_workspace_and_status", ["workspaceId", "status"])
    .index("by_room", ["roomId"]),
  projectBoardBlocks: defineTable({
    roomId: v.id("rooms"),
    canvasItemId: v.id("projectCanvasItems"),
    workspaceId: v.id("workspaces"),
    presenter: v.union(
      v.object({ type: v.literal("user"), userId: v.id("users"), name: v.string() }),
      v.object({ type: v.literal("agent"), agentId: v.id("agents"), name: v.string() }),
    ),
    title: v.string(),
    kind: v.union(v.literal("markdown"), v.literal("html"), v.literal("image")),
    content: v.string(),
    imageDataUrl: v.optional(v.string()),
    fileStorageId: v.optional(v.id("_storage")),
    fileMimeType: v.optional(v.string()),
    annotationsJson: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_canvas_item", ["canvasItemId"])
    .index("by_room", ["roomId"]),
};
