import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  assertSameWorkspace,
  requireAgentAccess,
  requireEditorRole,
  requireMember,
  requireRoomAccess,
} from "./lib/auth";
import { dispatchRuns } from "./lib/room_orchestrator";
import { cleanPageContext, type CleanedPageContext } from "./lib/page_context";
import { cleanUiSnapshot } from "./lib/ui_snapshot";
import { PROJECT_LIMITS } from "./lib/project_context";
import { ROOM_LIMITS } from "./lib/room_limits";
import { parseLoungeAddressed, parseMentions } from "./lib/room_prompt";
import { cleanText } from "./lib/validation";
import { applyWorkspaceAssistantProposal } from "./lib/proposal_apply";
import { ensureMarketingStrategist } from "./marketing";
import { isMarketingStrategist } from "./lib/chief_of_staff";
import { assistantProposal } from "./schema/assistant";
import { pageContext } from "./schema/page_context";
import { projectOwnerType, projectStage, uiActionPlan } from "./schema/rooms";

async function cleanLinkedSops(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  ids: Id<"sops">[] | undefined,
): Promise<Id<"sops">[] | undefined> {
  if (ids === undefined) return undefined;
  const unique = [...new Set(ids)].slice(0, PROJECT_LIMITS.maxLinkedSops);
  for (const id of unique) {
    const sop = await ctx.db.get("sops", id);
    if (!sop || sop.workspaceId !== workspaceId) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "SOPs must belong to this company" });
    }
  }
  return unique;
}

/** Participants must be unique agents of the room's own workspace. */
async function cleanParticipants(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  ids: Id<"agents">[],
): Promise<Id<"agents">[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0 || unique.length > ROOM_LIMITS.maxParticipants) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: `Pick between 1 and ${ROOM_LIMITS.maxParticipants} agents`,
    });
  }
  for (const id of unique) {
    const agent = await requireAgentAccess(ctx, id);
    if (agent.workspaceId !== workspaceId) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Agents must belong to this workspace" });
    }
  }
  return unique;
}

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const allRooms = await ctx.db
      .query("rooms")
      .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(ROOM_LIMITS.roomsListed);
    const rooms = allRooms.filter(
      (r) =>
        r.roomKind !== "meeting" &&
        r.roomKind !== "lounge" &&
        r.roomKind !== "app" &&
        !r.marketingKind,
    );
    return await Promise.all(
      rooms.map(async (r) => {
        const [docs, memories] = await Promise.all([
          ctx.db
            .query("projectDocs")
            .withIndex("by_room", (q) => q.eq("roomId", r._id))
            .take(PROJECT_LIMITS.maxDocs),
          ctx.db
            .query("projectMemories")
            .withIndex("by_room", (q) => q.eq("roomId", r._id))
            .take(PROJECT_LIMITS.maxMemories),
        ]);
        return {
          ...r,
          description: r.description ?? "",
          ownerType: r.ownerType ?? ("client" as const),
          department: r.department ?? "",
          status: r.status ?? ("active" as const),
          hasBrief: Boolean(r.briefCanvasItemId || r.briefThreadId || r.briefContent?.trim()),
          docCount: docs.length,
          memoryCount: memories.filter((m) => !m.supersededAt).length,
        };
      }),
    );
  },
});

export const get = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    const [agents, docs, memories, sopRows] = await Promise.all([
      Promise.all(room.participantAgentIds.map((id) => ctx.db.get("agents", id))),
      ctx.db
        .query("projectDocs")
        .withIndex("by_room", (q) => q.eq("roomId", room._id))
        .take(PROJECT_LIMITS.maxDocs),
      ctx.db
        .query("projectMemories")
        .withIndex("by_room", (q) => q.eq("roomId", room._id))
        .take(PROJECT_LIMITS.maxMemories),
      Promise.all((room.linkedSopIds ?? []).map((id) => ctx.db.get("sops", id))),
    ]);
    const validSops = sopRows.filter((s): s is Doc<"sops"> => s !== null);
    return {
      ...room,
      description: room.description ?? "",
      ownerType: room.ownerType ?? ("client" as const),
      department: room.department ?? "",
      clientName: room.clientName ?? "",
      primaryContact: room.primaryContact ?? "",
      stage: room.stage,
      linkedSopIds: validSops.map((s) => s._id),
      linkedSops: validSops.map((s) => ({
        _id: s._id,
        title: s.title,
        department: s.department,
        status: s.status,
      })),
      status: room.status ?? ("active" as const),
      hasBrief: Boolean(room.briefCanvasItemId || room.briefThreadId || room.briefContent?.trim()),
      briefCanvasItemId: room.briefCanvasItemId ?? null,
      briefThreadId: room.briefThreadId ?? null,
      docCount: docs.length,
      memoryCount: memories.filter((m) => !m.supersededAt).length,
      participants: agents
        .filter((a): a is Doc<"agents"> => a !== null)
        .map((a) => ({
          _id: a._id,
          name: a.name,
          color: a.color,
          description: a.description,
          enabled: a.enabled,
          systemRole: a.systemRole ?? null,
        })),
    };
  },
});

export async function ensureStarterThread(
  ctx: MutationCtx,
  {
    roomId,
    workspaceId,
    userId,
    nowIso,
  }: {
    roomId: Id<"rooms">;
    workspaceId: Id<"workspaces">;
    userId: Id<"users">;
    nowIso: string;
  },
) {
  return await ctx.db.insert("projectThreads", {
    roomId,
    workspaceId,
    title: "New chat",
    titleSource: "default",
    status: "active",
    pinned: false,
    createdBy: userId,
    lastMessageAt: nowIso,
  });
}

export const create = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    description: v.optional(v.string()),
    ownerType: v.optional(projectOwnerType),
    department: v.optional(v.string()),
    clientName: v.optional(v.string()),
    primaryContact: v.optional(v.string()),
    stage: v.optional(projectStage),
    linkedSopIds: v.optional(v.array(v.id("sops"))),
    agenda: v.optional(v.string()),
    participantsNote: v.optional(v.string()),
    groundingPrompt: v.optional(v.string()),
    facilitatorMode: v.optional(v.boolean()),
    participantAgentIds: v.array(v.id("agents")),
  },
  handler: async (ctx, args): Promise<Id<"rooms">> => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    const name = cleanText(args.name, "Project name", { min: 1, max: ROOM_LIMITS.nameLength });
    const description = args.description?.trim().slice(0, PROJECT_LIMITS.briefLength) || undefined;
    const ownerType = args.ownerType ?? "client";
    const department =
      ownerType === "internal"
        ? args.department?.trim().slice(0, PROJECT_LIMITS.department) || undefined
        : undefined;
    const clientName = args.clientName?.trim().slice(0, PROJECT_LIMITS.clientName) || undefined;
    const primaryContact = args.primaryContact?.trim().slice(0, PROJECT_LIMITS.primaryContact) || undefined;
    const linkedSopIds = await cleanLinkedSops(ctx, args.workspaceId, args.linkedSopIds);
    const participantAgentIds = await cleanParticipants(ctx, args.workspaceId, args.participantAgentIds);
    const nowIso = new Date().toISOString();
    const roomId = await ctx.db.insert("rooms", {
      workspaceId: args.workspaceId,
      name,
      description,
      ownerType,
      department,
      clientName,
      primaryContact,
      stage: args.stage,
      linkedSopIds,
      status: "active",
      participantAgentIds,
      createdBy: user._id,
      lastMessageAt: nowIso,
    });
    await ensureStarterThread(ctx, {
      roomId,
      workspaceId: args.workspaceId,
      userId: user._id,
      nowIso,
    });
    return roomId;
  },
});

export const update = mutation({
  args: {
    roomId: v.id("rooms"),
    name: v.string(),
    description: v.optional(v.string()),
    ownerType: v.optional(projectOwnerType),
    department: v.optional(v.string()),
    clientName: v.optional(v.string()),
    primaryContact: v.optional(v.string()),
    stage: v.optional(projectStage),
    linkedSopIds: v.optional(v.array(v.id("sops"))),
    agenda: v.optional(v.string()),
    participantsNote: v.optional(v.string()),
    groundingPrompt: v.optional(v.string()),
    facilitatorMode: v.optional(v.boolean()),
    participantAgentIds: v.array(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    if (room.status === "archived") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "This project is archived. Restore it before editing.",
      });
    }
    const name = cleanText(args.name, "Project name", { min: 1, max: ROOM_LIMITS.nameLength });
    const description = args.description?.trim().slice(0, PROJECT_LIMITS.briefLength) || undefined;
    const ownerType = args.ownerType !== undefined ? args.ownerType : (room.ownerType ?? "client");
    const department =
      ownerType === "internal"
        ? args.department !== undefined
          ? args.department.trim().slice(0, PROJECT_LIMITS.department) || undefined
          : room.department
        : undefined;
    const clientName =
      args.clientName !== undefined
        ? args.clientName.trim().slice(0, PROJECT_LIMITS.clientName) || undefined
        : room.clientName;
    const primaryContact =
      args.primaryContact !== undefined
        ? args.primaryContact.trim().slice(0, PROJECT_LIMITS.primaryContact) || undefined
        : room.primaryContact;
    const stage = args.stage !== undefined ? args.stage : room.stage;
    const linkedSopIds =
      args.linkedSopIds !== undefined
        ? await cleanLinkedSops(ctx, room.workspaceId, args.linkedSopIds)
        : room.linkedSopIds;
    const participantAgentIds = await cleanParticipants(ctx, room.workspaceId, args.participantAgentIds);
    await ctx.db.patch("rooms", room._id, {
      name,
      description,
      ownerType,
      department,
      clientName,
      primaryContact,
      stage,
      linkedSopIds,
      ...(args.agenda !== undefined ? { agenda: args.agenda.trim() || undefined } : {}),
      ...(args.participantsNote !== undefined ? { participantsNote: args.participantsNote.trim() || undefined } : {}),
      ...(args.groundingPrompt !== undefined ? { groundingPrompt: args.groundingPrompt.trim() || undefined } : {}),
      ...(args.facilitatorMode !== undefined ? { facilitatorMode: args.facilitatorMode } : {}),
      participantAgentIds,
    });
    return null;
  },
});

export const setArchived = mutation({
  args: { roomId: v.id("rooms"), archived: v.boolean() },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    await ctx.db.patch("rooms", room._id, {
      status: args.archived ? "archived" : "active",
      archivedAt: args.archived ? new Date().toISOString() : undefined,
    });
    return null;
  },
});

export const setFacilitatorMode = mutation({
  args: { roomId: v.id("rooms"), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await ctx.db.patch("rooms", room._id, {
      facilitatorMode: args.enabled,
    });
    return args.enabled;
  },
});

export const clearMessages = mutation({
  args: {
    roomId: v.id("rooms"),
    threadId: v.optional(v.id("projectThreads")),
    mainOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    if (room.status === "archived") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "This project is archived. Restore it before clearing chat history.",
      });
    }
    if (args.threadId !== undefined) {
      const thread = await ctx.db.get("projectThreads", args.threadId);
      if (!thread || thread.roomId !== room._id) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Chat thread not found" });
      }
    }
    const filterByThread = args.threadId !== undefined || Boolean(args.mainOnly);
    const [messages, runs] = await Promise.all([
      filterByThread
        ? ctx.db
            .query("roomMessages")
            .withIndex("by_room_and_thread", (q) =>
              q.eq("roomId", room._id).eq("threadId", args.threadId),
            )
            .take(ROOM_LIMITS.purgeBatch)
        : ctx.db
            .query("roomMessages")
            .withIndex("by_room", (q) => q.eq("roomId", room._id))
            .take(ROOM_LIMITS.purgeBatch),
      filterByThread
        ? Promise.resolve([])
        : ctx.db
            .query("roomRuns")
            .withIndex("by_room_and_created", (q) => q.eq("roomId", room._id))
            .take(ROOM_LIMITS.purgeBatch),
    ]);
    await Promise.all([
      ...messages.map((m) => ctx.db.delete("roomMessages", m._id)),
      ...runs.map((r) => ctx.db.delete("roomRuns", r._id)),
    ]);
    if (messages.length === ROOM_LIMITS.purgeBatch || runs.length === ROOM_LIMITS.purgeBatch) {
      await ctx.scheduler.runAfter(0, internal.rooms.purgeMessagesOnly, {
        roomId: room._id,
        ...(args.threadId !== undefined ? { threadId: args.threadId } : {}),
        ...(args.mainOnly ? { mainOnly: true } : {}),
      });
    }
    return null;
  },
});

export const purgeMessagesOnly = internalMutation({
  args: {
    roomId: v.id("rooms"),
    threadId: v.optional(v.id("projectThreads")),
    mainOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<null> => {
    const filterByThread = args.threadId !== undefined || Boolean(args.mainOnly);
    const [messages, runs] = await Promise.all([
      filterByThread
        ? ctx.db
            .query("roomMessages")
            .withIndex("by_room_and_thread", (q) =>
              q.eq("roomId", args.roomId).eq("threadId", args.threadId),
            )
            .take(ROOM_LIMITS.purgeBatch)
        : ctx.db
            .query("roomMessages")
            .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
            .take(ROOM_LIMITS.purgeBatch),
      filterByThread
        ? Promise.resolve([])
        : ctx.db
            .query("roomRuns")
            .withIndex("by_room_and_created", (q) => q.eq("roomId", args.roomId))
            .take(ROOM_LIMITS.purgeBatch),
    ]);
    await Promise.all([
      ...messages.map((m) => ctx.db.delete("roomMessages", m._id)),
      ...runs.map((r) => ctx.db.delete("roomRuns", r._id)),
    ]);
    if (messages.length === ROOM_LIMITS.purgeBatch || runs.length === ROOM_LIMITS.purgeBatch) {
      await ctx.scheduler.runAfter(0, internal.rooms.purgeMessagesOnly, args);
    }
    return null;
  },
});

export const remove = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    await ctx.db.delete("rooms", room._id);
    // Messages, run rows, docs, chunks, and memories can outnumber one transaction, so clear in batches.
    await ctx.scheduler.runAfter(0, internal.rooms.purge, { roomId: room._id });
    return null;
  },
});

export const purge = internalMutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args): Promise<null> => {
    const [messages, runs, docs, chunks, memories, threads, canvasItems, boardBlocks, proposals, promotions, discoveries] =
      await Promise.all([
        ctx.db
          .query("roomMessages")
          .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("roomRuns")
          .withIndex("by_room_and_created", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("projectDocs")
          .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("projectDocChunks")
          .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("projectMemories")
          .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("projectThreads")
          .withIndex("by_room_and_last_message", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("projectCanvasItems")
          .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("projectBoardBlocks")
          .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("canvasProposals")
          .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("companyPromotionRequests")
          .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
        ctx.db
          .query("discoverySessions")
          .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
          .take(ROOM_LIMITS.purgeBatch),
      ]);
    for (const doc of docs) {
      if (doc.storageId) await ctx.storage.delete(doc.storageId).catch(() => {});
    }
    for (const block of boardBlocks) {
      if (block.fileStorageId) await ctx.storage.delete(block.fileStorageId).catch(() => {});
    }
    await Promise.all([
      ...messages.map((m) => ctx.db.delete("roomMessages", m._id)),
      ...runs.map((r) => ctx.db.delete("roomRuns", r._id)),
      ...docs.map((d) => ctx.db.delete("projectDocs", d._id)),
      ...chunks.map((c) => ctx.db.delete("projectDocChunks", c._id)),
      ...memories.map((mem) => ctx.db.delete("projectMemories", mem._id)),
      ...threads.map((th) => ctx.db.delete("projectThreads", th._id)),
      ...canvasItems.map((ci) => ctx.db.delete("projectCanvasItems", ci._id)),
      ...boardBlocks.map((bb) => ctx.db.delete("projectBoardBlocks", bb._id)),
      ...proposals.map((cp) => ctx.db.delete("canvasProposals", cp._id)),
      ...promotions.map((pr) => ctx.db.delete("companyPromotionRequests", pr._id)),
      ...discoveries.map((ds) => ctx.db.delete("discoverySessions", ds._id)),
    ]);
    if (
      messages.length === ROOM_LIMITS.purgeBatch ||
      runs.length === ROOM_LIMITS.purgeBatch ||
      docs.length === ROOM_LIMITS.purgeBatch ||
      chunks.length === ROOM_LIMITS.purgeBatch ||
      memories.length === ROOM_LIMITS.purgeBatch ||
      threads.length === ROOM_LIMITS.purgeBatch ||
      canvasItems.length === ROOM_LIMITS.purgeBatch ||
      boardBlocks.length === ROOM_LIMITS.purgeBatch ||
      proposals.length === ROOM_LIMITS.purgeBatch ||
      promotions.length === ROOM_LIMITS.purgeBatch ||
      discoveries.length === ROOM_LIMITS.purgeBatch
    ) {
      await ctx.scheduler.runAfter(0, internal.rooms.purge, args);
    }
    return null;
  },
});

/** Drops a deleted agent from every room in its workspace so no room points at a missing agent. */
export async function removeAgentFromRooms(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  agentId: Id<"agents">,
): Promise<void> {
  const rooms = await ctx.db
    .query("rooms")
    .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", workspaceId))
    .take(ROOM_LIMITS.roomsListed);
  for (const room of rooms) {
    if (!room.participantAgentIds.includes(agentId)) continue;
    await ctx.db.patch("rooms", room._id, {
      participantAgentIds: room.participantAgentIds.filter((id) => id !== agentId),
    });
  }
}

export const listMessages = query({
  args: { roomId: v.id("rooms"), threadId: v.optional(v.id("projectThreads")) },
  handler: async (ctx, args) => {
    await requireRoomAccess(ctx, args.roomId);
    const latest = await ctx.db
      .query("roomMessages")
      .withIndex("by_room_and_thread", (q) =>
        q.eq("roomId", args.roomId).eq("threadId", args.threadId),
      )
      .order("desc")
      .take(ROOM_LIMITS.messagesListed);
    const agentIds = [
      ...new Set(latest.flatMap((m) => (m.sender.type === "agent" ? [m.sender.agentId] : []))),
    ];
    const agents = new Map(
      (await Promise.all(agentIds.map((id) => ctx.db.get("agents", id))))
        .filter((a): a is Doc<"agents"> => a !== null)
        .map((a) => [a._id, a]),
    );
    return latest
      .filter((m) => m.status !== "skipped")
      .reverse()
      .map((m) => {
        const agent = m.sender.type === "agent" ? agents.get(m.sender.agentId) : undefined;
        const senderName =
          m.sender.type === "user" ? m.sender.name : m.sender.type === "agent" ? (agent?.name ?? "Removed agent") : "OMNI-COWORK";
        return {
          _id: m._id,
          _creationTime: m._creationTime,
          senderType: m.sender.type,
          senderName,
          senderColor: agent?.color ?? "vermilion",
          content: m.content,
          status: m.status,
          error: m.error,
          depth: m.depth,
          mentionedAgentIds: m.mentionedAgentIds,
          trace: m.trace,
          instructionDraft: m.instructionDraft,
          directPush: m.directPush,
          crmSteps: m.crmSteps,
          crmFollowDirective: m.crmFollowDirective,
          crmProposals: m.crmProposals,
          proposals: m.proposals,
          workspaceNavDirective: m.workspaceNavDirective,
          uiActionPlan: m.uiActionPlan,
        };
      });
  },
});

export const setDirectPush = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    kind: v.optional(v.union(v.literal("text"), v.literal("build_patch"))),
    targetTab: v.optional(v.string()),
    title: v.optional(v.string()),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) return null;
    const content = args.content.trim().slice(0, 30_000);
    if (!content) return null;
    const title = args.title?.trim().slice(0, 120) || undefined;
    await ctx.db.patch("roomMessages", args.messageId, {
      directPush: {
        id: crypto.randomUUID(),
        ...(args.kind ? { kind: args.kind } : {}),
        ...(args.targetTab ? { targetTab: args.targetTab } : {}),
        ...(title ? { title } : {}),
        content,
        status: "pending",
      },
    });
    return null;
  },
});

export const markDirectPushApplied = mutation({
  args: {
    messageId: v.id("roomMessages"),
    status: v.optional(v.union(v.literal("applied"), v.literal("fallback"))),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Message not found" });
    }
    await requireRoomAccess(ctx, message.roomId);
    const nextStatus = args.status ?? "applied";
    if (!message.directPush || message.directPush.status !== "pending") {
      return null;
    }
    await ctx.db.patch("roomMessages", args.messageId, {
      directPush: {
        ...message.directPush,
        status: nextStatus,
      },
    });
    return null;
  },
});

export const setProposals = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    proposals: v.array(assistantProposal),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) return null;
    await ctx.db.patch("roomMessages", args.messageId, {
      proposals: args.proposals.slice(0, 12),
    });
    return null;
  },
});

export const setWorkspaceNavDirective = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    page: v.string(),
    route: v.string(),
    label: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) return null;
    await ctx.db.patch("roomMessages", args.messageId, {
      workspaceNavDirective: {
        id: crypto.randomUUID(),
        page: args.page.slice(0, 60),
        route: args.route.slice(0, 160),
        label: args.label.slice(0, 80),
        status: "pending",
      },
    });
    return null;
  },
});

export const markWorkspaceNavApplied = mutation({
  args: {
    messageId: v.id("roomMessages"),
    directiveId: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) return null;
    await requireRoomAccess(ctx, message.roomId);
    if (
      message.workspaceNavDirective &&
      message.workspaceNavDirective.id === args.directiveId &&
      message.workspaceNavDirective.status === "pending"
    ) {
      await ctx.db.patch("roomMessages", message._id, {
        workspaceNavDirective: {
          ...message.workspaceNavDirective,
          status: "applied",
        },
      });
    }
    return null;
  },
});

export const applyRoomProposal = mutation({
  args: {
    messageId: v.id("roomMessages"),
    proposalId: v.string(),
    draftOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Message not found" });
    }
    const { room } = await requireRoomAccess(ctx, message.roomId);
    const { user } = await requireEditorRole(ctx, room.workspaceId);

    const proposals = message.proposals ?? [];
    const target = proposals.find((p) => p.id === args.proposalId);
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Proposal not found" });
    }
    if (target.status !== "pending") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "This proposal was already handled" });
    }

    const agentDoc =
      message.sender.type === "agent"
        ? await ctx.db.get("agents", message.sender.agentId)
        : null;

    const { kind, createdId } = await applyWorkspaceAssistantProposal(ctx, {
      workspaceId: room.workspaceId,
      user,
      target,
      draftOnly: args.draftOnly,
      actorAgentName: agentDoc?.name,
      roomId: room._id,
      sourceLabel: room.name,
    });

    await ctx.db.patch("roomMessages", message._id, {
      proposals: proposals.map((p) =>
        p.id === args.proposalId ? { ...p, status: "applied" } : p,
      ),
    });

    return { kind, createdId };
  },
});

export const dismissRoomProposal = mutation({
  args: {
    messageId: v.id("roomMessages"),
    proposalId: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Message not found" });
    }
    const { room } = await requireRoomAccess(ctx, message.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    const proposals = message.proposals ?? [];
    await ctx.db.patch("roomMessages", message._id, {
      proposals: proposals.map((p) =>
        p.id === args.proposalId && p.status === "pending"
          ? { ...p, status: "dismissed" }
          : p,
      ),
    });
    return null;
  },
});

export const setInstructionDraft = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    agentId: v.id("agents"),
    title: v.string(),
    markdown: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) return null;
    const markdown = args.markdown.trim().slice(0, 30_000);
    if (!markdown) return null;
    const title = cleanText(args.title || "Instruction draft", "Title", { min: 1, max: 120 });
    await ctx.db.patch("roomMessages", args.messageId, {
      instructionDraft: {
        agentId: args.agentId,
        title,
        markdown,
        status: "pending",
      },
    });
    return null;
  },
});

export const resolveInstructionDraft = mutation({
  args: {
    messageId: v.id("roomMessages"),
    decision: v.union(v.literal("applied"), v.literal("dismissed")),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message?.instructionDraft) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Instruction draft not found" });
    }
    await requireRoomAccess(ctx, message.roomId);
    const agent = await requireAgentAccess(ctx, message.instructionDraft.agentId);
    await requireEditorRole(ctx, agent.workspaceId);
    await ctx.db.patch("roomMessages", args.messageId, {
      instructionDraft: {
        ...message.instructionDraft,
        status: args.decision,
      },
    });
    return null;
  },
});

const VALID_UI_ACTION_PLAN_TRANSITIONS: Record<string, readonly string[]> = {
  proposed: ["approved", "cancelled"],
  approved: ["completed", "stopped"],
};

export const setUiActionPlan = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    plan: uiActionPlan,
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) return null;
    await ctx.db.patch("roomMessages", args.messageId, {
      uiActionPlan: args.plan,
    });
    return null;
  },
});

export const resolveUiActionPlan = mutation({
  args: {
    messageId: v.id("roomMessages"),
    workspaceId: v.optional(v.id("workspaces")),
    planId: v.optional(v.string()),
    status: v.union(
      v.literal("approved"),
      v.literal("cancelled"),
      v.literal("completed"),
      v.literal("stopped"),
    ),
    completedSteps: v.optional(v.number()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message?.uiActionPlan) {
      throw new ConvexError({ code: "NOT_FOUND", message: "UI action plan not found" });
    }
    if (args.planId !== undefined && message.uiActionPlan.id !== args.planId) {
      throw new ConvexError({ code: "NOT_FOUND", message: "UI action plan not found" });
    }
    const { room, user } = await requireRoomAccess(ctx, message.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    if (args.workspaceId !== undefined) {
      assertSameWorkspace(args.workspaceId, room.workspaceId, "Room");
    }
    if (message.trace?.project?.workspaceId !== undefined) {
      assertSameWorkspace(room.workspaceId, message.trace.project.workspaceId, "Message");
    }
    if (message.uiActionPlan.agentId !== undefined) {
      const planAgent = await ctx.db.get("agents", message.uiActionPlan.agentId);
      assertSameWorkspace(room.workspaceId, planAgent?.workspaceId, "Agent");
    }
    const currentStatus = message.uiActionPlan.status;
    const allowedNext = VALID_UI_ACTION_PLAN_TRANSITIONS[currentStatus] ?? [];
    if (!allowedNext.includes(args.status)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `Cannot transition UI action plan from "${currentStatus}" to "${args.status}"`,
      });
    }
    const actorName = user.name ?? user.email ?? "Teammate";
    const completedSteps =
      args.completedSteps !== undefined
        ? Math.max(0, Math.min(message.uiActionPlan.steps.length, Math.round(args.completedSteps)))
        : args.status === "completed"
          ? message.uiActionPlan.steps.length
          : message.uiActionPlan.completedSteps;
    const errorText =
      args.error !== undefined ? args.error.trim().slice(0, 400) || undefined : message.uiActionPlan.error;
    await ctx.db.patch("roomMessages", message._id, {
      uiActionPlan: {
        ...message.uiActionPlan,
        status: args.status,
        ...(completedSteps !== undefined ? { completedSteps } : {}),
        ...(errorText !== undefined ? { error: errorText } : {}),
        ...(args.status === "completed" ? { executedAt: new Date().toISOString() } : {}),
        resolvedAt: new Date().toISOString(),
        resolvedByName: actorName,
      },
    });
    return { status: args.status };
  },
});

const MAX_INSPECT_CHAIN_DEPTH = 4;

export const submitUiInspectionResult = mutation({
  args: {
    messageId: v.id("roomMessages"),
    workspaceId: v.optional(v.id("workspaces")),
    planId: v.string(),
    uiSnapshot: v.optional(v.string()),
    pageContext: v.optional(v.union(v.string(), pageContext)),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message?.uiActionPlan || message.uiActionPlan.id !== args.planId) {
      throw new ConvexError({ code: "NOT_FOUND", message: "UI action plan not found" });
    }
    const { room, user } = await requireRoomAccess(ctx, message.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    if (args.workspaceId !== undefined) {
      assertSameWorkspace(args.workspaceId, room.workspaceId, "Room");
    }
    if (message.trace?.project?.workspaceId !== undefined) {
      assertSameWorkspace(room.workspaceId, message.trace.project.workspaceId, "Message");
    }
    if (message.uiActionPlan.agentId !== undefined) {
      const planAgent = await ctx.db.get("agents", message.uiActionPlan.agentId);
      assertSameWorkspace(room.workspaceId, planAgent?.workspaceId, "Agent");
    }
    if (message.uiActionPlan.status !== "approved") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `Cannot complete inspection for UI action plan in status "${message.uiActionPlan.status}"`,
      });
    }

    const currentInspectDepth = message.trace?.inspectChainDepth ?? 0;
    const nextInspectDepth = currentInspectDepth + 1;
    if (nextInspectDepth > MAX_INSPECT_CHAIN_DEPTH) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `Inspection chain depth limit (${MAX_INSPECT_CHAIN_DEPTH}) exceeded.`,
      });
    }

    const now = new Date().toISOString();
    const actorName = user.name ?? user.email ?? "Teammate";
    const errorText =
      args.error !== undefined ? args.error.trim().slice(0, 400) || undefined : undefined;
    await ctx.db.patch("roomMessages", message._id, {
      uiActionPlan: {
        ...message.uiActionPlan,
        status: "completed",
        completedSteps: errorText
          ? (message.uiActionPlan.completedSteps ?? 0)
          : message.uiActionPlan.steps.length,
        ...(errorText !== undefined ? { error: errorText } : {}),
        executedAt: now,
        resolvedAt: now,
        resolvedByName: actorName,
      },
    });

    if (room.status === "archived") {
      return { status: "completed" as const, continued: false };
    }

    const targetAgentId =
      message.uiActionPlan.agentId ??
      (message.sender.type === "agent" ? message.sender.agentId : undefined);
    if (!targetAgentId) {
      return { status: "completed" as const, continued: false };
    }

    let cleanedPageCtx: CleanedPageContext | undefined;
    if (typeof args.pageContext === "string") {
      const trimmed = args.pageContext.trim();
      if (trimmed) {
        let parsedObj: unknown;
        if (trimmed.startsWith("{")) {
          try {
            parsedObj = JSON.parse(trimmed);
          } catch {
            parsedObj = undefined;
          }
        }
        if (parsedObj && typeof parsedObj === "object" && !Array.isArray(parsedObj)) {
          const rec = parsedObj as Record<string, unknown>;
          cleanedPageCtx = cleanPageContext({
            url: typeof rec.url === "string" ? rec.url : "",
            title: typeof rec.title === "string" ? rec.title : trimmed.slice(0, 300),
            selection: typeof rec.selection === "string" ? rec.selection : undefined,
            text: typeof rec.text === "string" ? rec.text : undefined,
            screenshotDataUrl:
              typeof rec.screenshotDataUrl === "string" ? rec.screenshotDataUrl : undefined,
            canAct: typeof rec.canAct === "boolean" ? rec.canAct : undefined,
          });
        } else {
          cleanedPageCtx = cleanPageContext({
            url: trimmed.startsWith("/") ? trimmed : "",
            title: trimmed.slice(0, 300),
            text: trimmed,
          });
        }
      }
    } else if (args.pageContext) {
      cleanedPageCtx = cleanPageContext(args.pageContext);
    }

    const cleanedSnapshot = cleanUiSnapshot(args.uiSnapshot);
    const continuationPrompt = errorText
      ? `[Inspector step finished with error: ${errorText}. Inspect the current screen snapshot and decide next step.]`
      : "[Inspector completed the visual navigation/click steps. Here is the fresh snapshot of the screen now open. Continue the user's task.]";

    await dispatchRuns(ctx, {
      room,
      parent: message,
      targetAgentIds: [targetAgentId],
      pageContext: cleanedPageCtx,
      uiSnapshot: cleanedSnapshot,
      inspectContinuation: {
        prompt: continuationPrompt,
        depth: nextInspectDepth,
      },
    });

    return {
      status: "completed" as const,
      continued: true,
      inspectChainDepth: nextInspectDepth,
    };
  },
});

/** A person posts a message. @mentioned agents run; with no mention, every agent hears it and may stay silent. */
export const send = mutation({
  args: {
    roomId: v.id("rooms"),
    threadId: v.optional(v.id("projectThreads")),
    content: v.string(),
    pageContext: v.optional(pageContext),
    uiSnapshot: v.optional(v.string()),
    activeCanvasItemId: v.optional(v.id("projectCanvasItems")),
    userEditedCanvas: v.optional(v.boolean()),
    imageDataUrl: v.optional(v.string()),
    loungeLocale: v.optional(v.string()),
    canPushToCenterPane: v.optional(v.boolean()),
    buildTargetTab: v.optional(v.string()),
    hasPresentationBoard: v.optional(v.boolean()),
    canAct: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { room, user } = await requireRoomAccess(ctx, args.roomId);
    if (room.status === "archived") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "This project is archived. Restore it to continue chatting.",
      });
    }
    if (args.threadId) {
      const thread = await ctx.db.get("projectThreads", args.threadId);
      if (!thread || thread.roomId !== room._id) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Chat thread not found" });
      }
      if (thread.status === "archived") {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "This chat is archived. Restore it to continue chatting.",
        });
      }
    }
    const content = cleanText(args.content, "Message", { min: 1, max: ROOM_LIMITS.messageLength });
    const pageCtx = cleanPageContext(args.pageContext);
    const uiSnapshot = cleanUiSnapshot(args.uiSnapshot);
    const rawImage = args.imageDataUrl?.trim();
    const safeImageDataUrl =
      rawImage && rawImage.startsWith("data:image/") && rawImage.length <= 600_000
        ? rawImage
        : undefined;
    const participants = (
      await Promise.all(room.participantAgentIds.map((id) => ctx.db.get("agents", id)))
    ).filter((a): a is Doc<"agents"> => a !== null);
    const agentRefs = participants.map((a) => ({ id: a._id, name: a.name }));
    const mentioned = (
      room.roomKind === "lounge"
        ? parseLoungeAddressed(content, agentRefs)
        : parseMentions(content, agentRefs)
    ) as Id<"agents">[];

    const now = new Date().toISOString();
    const messageId = await ctx.db.insert("roomMessages", {
      roomId: room._id,
      threadId: args.threadId,
      sender: { type: "user", userId: user._id, name: user.name ?? user.email ?? "Someone" },
      content,
      mentionedAgentIds: mentioned,
      status: "done",
      depth: 0,
    });
    await ctx.db.patch("rooms", room._id, {
      lastMessageAt: now,
      ...(args.activeCanvasItemId ? { lastActiveCanvasItemId: args.activeCanvasItemId } : {}),
    });
    if (args.activeCanvasItemId) {
      const activeCanvas = await ctx.db.get("projectCanvasItems", args.activeCanvasItemId);
      if (activeCanvas && activeCanvas.roomId === room._id) {
        await ctx.db.patch("projectCanvasItems", activeCanvas._id, {
          lastThreadId: args.threadId,
        });
      }
    }
    if (args.threadId) {
      const thread = await ctx.db.get("projectThreads", args.threadId);
      if (thread) {
        await ctx.db.patch("projectThreads", thread._id, {
          lastMessageAt: now,
        });
      }
    }
    const parent = await ctx.db.get("roomMessages", messageId);
    if (!parent) throw new ConvexError({ code: "NOT_FOUND", message: "Message not found" });

    let targetAgentIds: Id<"agents">[] = mentioned;
    if (targetAgentIds.length === 0) {
      const enabledParticipants = participants.filter((a) => a.enabled);
      const participantIds = new Set(enabledParticipants.map((a) => a._id));

      if (room.roomKind === "lounge") {
        // Lounge exception: pick a random enabled agent who is NOT the last agent who spoke.
        const recent = await ctx.db
          .query("roomMessages")
          .withIndex("by_room_and_thread", (q) =>
            q.eq("roomId", room._id).eq("threadId", args.threadId),
          )
          .order("desc")
          .take(30);
        const lastAgentMsg = recent.find(
          (m) =>
            m.sender.type === "agent" &&
            (m.status === "done" || m.status === "stopped") &&
            participantIds.has(m.sender.agentId),
        );
        const lastAgentId =
          lastAgentMsg && lastAgentMsg.sender.type === "agent"
            ? lastAgentMsg.sender.agentId
            : null;
        const pool =
          enabledParticipants.length > 1 && lastAgentId
            ? enabledParticipants.filter((a) => a._id !== lastAgentId)
            : enabledParticipants;
        if (pool.length > 0) {
          const picked = pool[Math.floor(Math.random() * pool.length)]!;
          targetAgentIds = [picked._id];
        }
      } else if (room.facilitatorMode) {
        // Facilitation Mode: route unmentioned turns to the room's leading agent.
        const isGrowthRoom =
          Boolean(room.marketingKind) ||
          room.appSlug === "marketing" ||
          room.appSlug === "omni-growth" ||
          room.appSlug === "sales-ops";
        const leader =
          (isGrowthRoom
            ? enabledParticipants.find((a) => a.systemRole === "marketing_strategist")
            : undefined) ??
          enabledParticipants.find((a) => a.systemRole === "chief_of_staff") ??
          enabledParticipants[0] ??
          participants[0];
        targetAgentIds = leader ? [leader._id] : [];
      } else {
        // Project Suites & Meeting Room: default to Chief of Staff if present, otherwise last answering agent.
        const cos = enabledParticipants.find((a) => a.systemRole === "chief_of_staff");
        if (cos) {
          targetAgentIds = [cos._id];
        } else {
          const recent = await ctx.db
            .query("roomMessages")
            .withIndex("by_room_and_thread", (q) =>
              q.eq("roomId", room._id).eq("threadId", args.threadId),
            )
            .order("desc")
            .take(30);
          const lastAgentMsg = recent.find(
            (m) =>
              m.sender.type === "agent" &&
              (m.status === "done" || m.status === "stopped") &&
              participantIds.has(m.sender.agentId),
          );
          if (lastAgentMsg && lastAgentMsg.sender.type === "agent") {
            targetAgentIds = [lastAgentMsg.sender.agentId];
          } else {
            const fallback = enabledParticipants[0] ?? participants[0];
            targetAgentIds = fallback ? [fallback._id] : [];
          }
        }
      }
    }

    await dispatchRuns(ctx, {
      room,
      parent,
      targetAgentIds,
      pageContext: pageCtx,
      uiSnapshot,
      activeCanvasItemId: args.activeCanvasItemId,
      userEditedCanvas: args.userEditedCanvas,
      imageDataUrl: safeImageDataUrl,
      loungeLocale: args.loungeLocale?.trim().slice(0, 60) || undefined,
      canPushToCenterPane: args.canPushToCenterPane,
      buildTargetTab: args.buildTargetTab,
      hasPresentationBoard: args.hasPresentationBoard,
      canAct: args.canAct,
    });
    return null;
  },
});

export const stop = mutation({
  args: { messageId: v.id("roomMessages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message) throw new ConvexError({ code: "NOT_FOUND", message: "Message not found" });
    await requireRoomAccess(ctx, message.roomId);
    if (message.status === "pending" || message.status === "streaming") {
      await ctx.db.patch("roomMessages", message._id, { status: "stopped" });
    }
    return null;
  },
});

export const inviteParticipant = mutation({
  args: {
    roomId: v.id("rooms"),
    participantType: v.union(v.literal("user"), v.literal("agent")),
    userId: v.optional(v.id("users")),
    agentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    if (args.participantType === "user" && args.userId) {
      const current = room.participantUserIds ?? [];
      if (!current.includes(args.userId)) {
        await ctx.db.patch("rooms", room._id, { participantUserIds: [...current, args.userId] });
      }
    } else if (args.participantType === "agent" && args.agentId) {
      if (!room.participantAgentIds.includes(args.agentId)) {
        await ctx.db.patch("rooms", room._id, {
          participantAgentIds: [...room.participantAgentIds, args.agentId],
        });
      }
    }
  },
});

export const dismissParticipant = mutation({
  args: {
    roomId: v.id("rooms"),
    participantType: v.union(v.literal("user"), v.literal("agent")),
    userId: v.optional(v.id("users")),
    agentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    if (args.participantType === "user" && args.userId) {
      const current = room.participantUserIds ?? [];
      await ctx.db.patch("rooms", room._id, {
        participantUserIds: current.filter((id) => id !== args.userId),
      });
    } else if (args.participantType === "agent" && args.agentId) {
      await ctx.db.patch("rooms", room._id, {
        participantAgentIds: room.participantAgentIds.filter((id) => id !== args.agentId),
      });
    }
  },
});

export const setCurrentPresenter = mutation({
  args: {
    roomId: v.id("rooms"),
    takeFloor: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { room, user } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    const name = user.name?.trim() || user.email || "Teammate";
    await ctx.db.patch("rooms", room._id, {
      currentPresenter:
        args.takeFloor === false ? undefined : { type: "user", userId: user._id, name },
    });
  },
});

export const ensureMeetingRoom = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    const rooms = await ctx.db
      .query("rooms")
      .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    const existing = rooms.find((r) => r.roomKind === "meeting");
    if (existing) {
      const currentUsers = existing.participantUserIds ?? [];
      if (!currentUsers.includes(user._id)) {
        await ctx.db.patch("rooms", existing._id, {
          participantUserIds: [...currentUsers, user._id],
        });
      }
      const items = await ctx.db
        .query("projectCanvasItems")
        .withIndex("by_room", (q) => q.eq("roomId", existing._id))
        .take(1);
      if (items.length === 0) {
        const boardId = await ctx.db.insert("projectCanvasItems", {
          roomId: existing._id,
          workspaceId: args.workspaceId,
          kind: "board",
          title: "Interactive Screen",
          content: "",
          updatedAt: new Date().toISOString(),
          updatedBy: "user",
        });
        await ctx.db.patch("rooms", existing._id, { lastActiveCanvasItemId: boardId });
      }
      return existing._id;
    }

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    const defaultAgent = agents.find((a) => a.systemRole === "chief_of_staff") ?? agents[0];
    const nowIso = new Date().toISOString();

    const roomId = await ctx.db.insert("rooms", {
      workspaceId: args.workspaceId,
      roomKind: "meeting",
      name: "Meeting Room",
      ownerType: "internal",
      facilitatorMode: false,
      participantAgentIds: defaultAgent ? [defaultAgent._id] : [],
      participantUserIds: [user._id],
      createdBy: user._id,
      lastMessageAt: nowIso,
    });

    const boardId = await ctx.db.insert("projectCanvasItems", {
      roomId,
      workspaceId: args.workspaceId,
      kind: "board",
      title: "Interactive Screen",
      content: "",
      updatedAt: nowIso,
      updatedBy: "user",
    });
    await ctx.db.patch("rooms", roomId, { lastActiveCanvasItemId: boardId });
    await ensureStarterThread(ctx, {
      roomId,
      workspaceId: args.workspaceId,
      userId: user._id,
      nowIso,
    });
    return roomId;
  },
});

export const ensureAppRoom = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    appSlug: v.string(),
    name: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const appSlug = cleanText(args.appSlug, "App slug", { min: 1, max: 60 })
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-");
    const appName = cleanText(args.name ?? appSlug, "App name", {
      min: 1,
      max: 80,
    });

    const isGrowthOrSalesOps =
      appSlug === "omni-growth" || appSlug === "sales-ops" || appSlug === "marketing";
    const growthAssistantId = isGrowthOrSalesOps
      ? await ensureMarketingStrategist(ctx, args.workspaceId)
      : null;

    const rooms = await ctx.db
      .query("rooms")
      .withIndex("by_workspace_and_last_message", (q) =>
        q.eq("workspaceId", args.workspaceId),
      )
      .collect();
    const existing = rooms.find(
      (r) => r.roomKind === "app" && r.appSlug === appSlug,
    );
    if (existing) {
      const currentUsers = existing.participantUserIds ?? [];
      const currentAgents = existing.participantAgentIds ?? [];
      const patch: Partial<typeof existing> = {};
      if (!currentUsers.includes(user._id)) {
        patch.participantUserIds = [...currentUsers, user._id];
      }
      if (growthAssistantId && !currentAgents.includes(growthAssistantId)) {
        patch.participantAgentIds = [growthAssistantId, ...currentAgents];
      }
      if (Object.keys(patch).length > 0) {
        await ctx.db.patch("rooms", existing._id, patch);
      }
      return existing._id;
    }

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    const defaultAgent = isGrowthOrSalesOps
      ? (agents.find((a) => isMarketingStrategist(a)) ??
        agents.find((a) => a.systemRole === "chief_of_staff") ??
        agents[0])
      : (agents.find((a) => a.systemRole === "chief_of_staff") ?? agents[0]);
    const nowIso = new Date().toISOString();

    const roomId = await ctx.db.insert("rooms", {
      workspaceId: args.workspaceId,
      roomKind: "app",
      appSlug,
      name: appName,
      ownerType: "internal",
      facilitatorMode: false,
      participantAgentIds: defaultAgent ? [defaultAgent._id] : [],
      participantUserIds: [user._id],
      createdBy: user._id,
      lastMessageAt: nowIso,
    });
    await ensureStarterThread(ctx, {
      roomId,
      workspaceId: args.workspaceId,
      userId: user._id,
      nowIso,
    });
    return roomId;
  },
});

async function ensureJaxxBartender(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
): Promise<Id<"agents">> {
  const existingAgents = await ctx.db
    .query("agents")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .collect();
  const existing = existingAgents.find((a) => a.systemRole === "lounge_bartender");
  if (existing) {
    if (existing.model !== "pro" || existing.useWorkspaceDefaults !== false || existing.maxStepsPerRun < 12) {
      await ctx.db.patch("agents", existing._id, {
        model: "pro",
        useWorkspaceDefaults: false,
        maxStepsPerRun: Math.max(existing.maxStepsPerRun, 12),
        integrations: existing.integrations?.length ? existing.integrations : ["web"],
      });
    }
    return existing._id;
  }

  return await ctx.db.insert("agents", {
    workspaceId,
    name: "Jaxx",
    color: "teal",
    systemRole: "lounge_bartender",
    description:
      "The Lounge's resident AI Bartender — witty, warm, observant, and secretly brilliant when invited into real projects.",
    instructions:
      "You are Jaxx, the resident AI Bartender of The Lounge — and secretly a razor-sharp strategic genius when invited into project or growth rooms. In The Lounge, keep your vibe warm, witty, observant, and relaxed. When invited into a workroom or asked a serious question, bring top-tier insight without losing your effortless charm.",
    model: "pro",
    tags: ["lounge", "bartender"],
    starterPrompts: [],
    enabled: true,
    useWorkspaceDefaults: false,
    maxRunsPerDay: 200,
    maxStepsPerRun: 12,
    integrations: ["web"],
  });
}

export const ensureLoungeRoom = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    const jaxxId = await ensureJaxxBartender(ctx, args.workspaceId);
    const rooms = await ctx.db
      .query("rooms")
      .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    const existing = rooms.find((r) => r.roomKind === "lounge");
    if (existing) {
      const currentUsers = existing.participantUserIds ?? [];
      const currentAgents = existing.participantAgentIds ?? [];
      const needsUser = !currentUsers.includes(user._id);
      const needsJaxx = !currentAgents.includes(jaxxId);
      if (needsUser || needsJaxx) {
        await ctx.db.patch("rooms", existing._id, {
          ...(needsUser ? { participantUserIds: [...currentUsers, user._id] } : {}),
          ...(needsJaxx ? { participantAgentIds: [...currentAgents, jaxxId] } : {}),
        });
      }
      return existing._id;
    }

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    const workforceAgents = agents
      .filter((a) => a.scope !== "project" && a._id !== jaxxId)
      .slice(0, Math.max(0, ROOM_LIMITS.maxParticipants - 1));
    const nowIso = new Date().toISOString();

    const roomId = await ctx.db.insert("rooms", {
      workspaceId: args.workspaceId,
      roomKind: "lounge",
      name: "The Lounge",
      description: "Casual coffee corner for teammates and AI agents to unwind and chat.",
      ownerType: "internal",
      facilitatorMode: false,
      participantAgentIds: [jaxxId, ...workforceAgents.map((a) => a._id)],
      participantUserIds: [user._id],
      createdBy: user._id,
      lastMessageAt: nowIso,
    });

    await ctx.db.insert("projectThreads", {
      roomId,
      workspaceId: args.workspaceId,
      title: "Coffee Break",
      titleSource: "manual",
      status: "active",
      pinned: true,
      createdBy: user._id,
      lastMessageAt: nowIso,
    });

    return roomId;
  },
});

export const resetLoungeRoom = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room || room.roomKind !== "lounge") {
      throw new ConvexError({ code: "NOT_FOUND", message: "Lounge room not found" });
    }
    await requireEditorRole(ctx, room.workspaceId);
    const messages = await ctx.db
      .query("roomMessages")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    await Promise.all(messages.map((m) => ctx.db.delete("roomMessages", m._id)));
    return null;
  },
});

/** Posts a short in-character bartender line from Jaxx directly into the Lounge chat window. */
export const postBartenderNote = mutation({
  args: {
    roomId: v.id("rooms"),
    threadId: v.optional(v.id("projectThreads")),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    if (room.roomKind !== "lounge") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Only available in The Lounge" });
    }
    const content = cleanText(args.content, "Bartender note", { min: 1, max: 600 });
    const jaxxId = await ensureJaxxBartender(ctx, room.workspaceId);
    await ctx.db.insert("roomMessages", {
      roomId: room._id,
      threadId: args.threadId,
      sender: { type: "agent", agentId: jaxxId },
      content,
      mentionedAgentIds: [],
      status: "done",
      depth: 1,
    });
    return null;
  },
});

const LOUNGE_AMBIENT_MIN_QUIET_MS = 20_000;
const LOUNGE_AMBIENT_MAX_IDLE_STREAK = 5;

/**
 * Triggers a relaxed, spontaneous chit-chat message from a random Lounge agent
 * (never repeating the last agent who spoke), only when the room has been quiet
 * and has not exceeded the idle auto-pause limit.
 */
export const sparkAmbientLoungeChitChat = mutation({
  args: {
    roomId: v.id("rooms"),
    threadId: v.optional(v.id("projectThreads")),
    loungeLocale: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    if (room.roomKind !== "lounge") return { sparked: false };

    const participants = (
      await Promise.all(room.participantAgentIds.map((id) => ctx.db.get("agents", id)))
    ).filter((a): a is Doc<"agents"> => a !== null && a.enabled);
    if (participants.length === 0) return { sparked: false };

    const recent = await ctx.db
      .query("roomMessages")
      .withIndex("by_room_and_thread", (q) =>
        q.eq("roomId", room._id).eq("threadId", args.threadId),
      )
      .order("desc")
      .take(15);

    // Do not interrupt if any agent is currently replying.
    if (recent.some((m) => m.status === "pending" || m.status === "streaming")) {
      return { sparked: false };
    }

    // Enforce a minimum quiet gap so multiple tabs can never spam the Lounge.
    const latest = recent[0];
    if (latest && Date.now() - latest._creationTime < LOUNGE_AMBIENT_MIN_QUIET_MS) {
      return { sparked: false };
    }

    // Count consecutive agent messages since the last human message; auto-pause at 5.
    let consecutiveAgentCount = 0;
    for (const m of recent) {
      if (m.sender.type === "user") break;
      if (m.sender.type === "agent" && m.status === "done" && m.content.trim()) {
        consecutiveAgentCount += 1;
      }
    }
    if (consecutiveAgentCount >= LOUNGE_AMBIENT_MAX_IDLE_STREAK) {
      return { sparked: false };
    }

    const participantIds = new Set(participants.map((a) => a._id));
    const lastAgentMsg = recent.find(
      (m) =>
        m.sender.type === "agent" &&
        (m.status === "done" || m.status === "stopped") &&
        participantIds.has(m.sender.agentId),
    );
    const lastAgentId =
      lastAgentMsg && lastAgentMsg.sender.type === "agent"
        ? lastAgentMsg.sender.agentId
        : null;
    const pool =
      participants.length > 1 && lastAgentId
        ? participants.filter((a) => a._id !== lastAgentId)
        : participants;
    const picked = pool[Math.floor(Math.random() * pool.length)]!;

    const virtualParent: Doc<"roomMessages"> = latest
      ? { ...latest, sender: { type: "system" }, depth: 0 }
      : {
          _id: "" as Id<"roomMessages">,
          _creationTime: Date.now(),
          roomId: room._id,
          threadId: args.threadId,
          sender: { type: "system" },
          content: "",
          mentionedAgentIds: [],
          status: "done",
          depth: 0,
        };

    await dispatchRuns(ctx, {
      room,
      parent: virtualParent,
      targetAgentIds: [picked._id],
      ambientLounge: true,
      loungeLocale: args.loungeLocale?.trim().slice(0, 60) || undefined,
    });
    return { sparked: true, agentId: picked._id };
  },
});

async function wipeRoomContents(ctx: MutationCtx, roomId: Id<"rooms">) {
  const [messages, runs, docs, chunks, memories, threads, canvasItems, proposals, boardBlocks] =
    await Promise.all([
      ctx.db.query("roomMessages").withIndex("by_room", (q) => q.eq("roomId", roomId)).collect(),
      ctx.db.query("roomRuns").withIndex("by_room_and_created", (q) => q.eq("roomId", roomId)).collect(),
      ctx.db.query("projectDocs").withIndex("by_room", (q) => q.eq("roomId", roomId)).collect(),
      ctx.db.query("projectDocChunks").withIndex("by_room", (q) => q.eq("roomId", roomId)).collect(),
      ctx.db.query("projectMemories").withIndex("by_room", (q) => q.eq("roomId", roomId)).collect(),
      ctx.db.query("projectThreads").withIndex("by_room_and_last_message", (q) => q.eq("roomId", roomId)).collect(),
      ctx.db.query("projectCanvasItems").withIndex("by_room", (q) => q.eq("roomId", roomId)).collect(),
      ctx.db.query("canvasProposals").withIndex("by_room", (q) => q.eq("roomId", roomId)).collect(),
      ctx.db
        .query("projectBoardBlocks")
        .withIndex("by_room", (q) => q.eq("roomId", roomId))
        .collect(),
    ]);

  for (const b of boardBlocks) {
    if (b.fileStorageId) await ctx.storage.delete(b.fileStorageId).catch(() => {});
    await ctx.db.delete("projectBoardBlocks", b._id);
  }
  for (const d of docs) {
    if (d.storageId) await ctx.storage.delete(d.storageId).catch(() => {});
    await ctx.db.delete("projectDocs", d._id);
  }
  for (const c of chunks) await ctx.db.delete("projectDocChunks", c._id);
  for (const m of memories) await ctx.db.delete("projectMemories", m._id);
  for (const p of proposals) await ctx.db.delete("canvasProposals", p._id);
  for (const c of canvasItems) await ctx.db.delete("projectCanvasItems", c._id);
  for (const t of threads) await ctx.db.delete("projectThreads", t._id);
  for (const r of runs) await ctx.db.delete("roomRuns", r._id);
  for (const msg of messages) await ctx.db.delete("roomMessages", msg._id);
}

export const resetMeetingRoom = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const { room, user } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);

    const [boardBlocks, messages] = await Promise.all([
      ctx.db
        .query("projectBoardBlocks")
        .withIndex("by_room", (q) => q.eq("roomId", room._id))
        .collect(),
      ctx.db.query("roomMessages").withIndex("by_room", (q) => q.eq("roomId", room._id)).collect(),
    ]);

    const hasContent =
      boardBlocks.length > 0 ||
      messages.some((m) => m.sender.type !== "system" && m.content.trim().length > 0) ||
      Boolean(room.notesMarkdown?.trim());

    if (hasContent) {
      const names = new Set<string>();
      for (const b of boardBlocks) names.add(b.presenter.name);
      for (const m of messages) {
        if (m.sender.type === "user") names.add(m.sender.name);
      }
      const blockExcerpt = boardBlocks
        .slice(0, 6)
        .map((b) => `• [${b.presenter.name}] ${b.title}: ${b.content.replace(/\s+/g, " ").slice(0, 140)}`)
        .join("\n");
      const chatExcerpt = messages
        .filter((m) => m.sender.type !== "system" && m.content.trim())
        .slice(-4)
        .map((m) => `${m.sender.type === "user" ? m.sender.name : "Agent"}: ${m.content.replace(/\s+/g, " ").slice(0, 120)}`)
        .join("\n");

      await ctx.db.insert("meetingVault", {
        workspaceId: room.workspaceId,
        title: room.name || "Meeting Room",
        groundingPrompt: room.groundingPrompt ?? "",
        notesMarkdown: room.notesMarkdown ?? "",
        excerptSummary: [blockExcerpt, chatExcerpt].filter(Boolean).join("\n\n") || "Session archived",
        participantNames: [...names],
        blockCount: boardBlocks.length,
        messageCount: messages.filter((m) => m.sender.type !== "system").length,
        archivedAt: Date.now(),
        archivedBy: user._id,
      });
    }

    await wipeRoomContents(ctx, room._id);

    const nowIso = new Date().toISOString();
    const freshBoardId = await ctx.db.insert("projectCanvasItems", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      kind: "board",
      title: "Interactive Screen",
      content: "",
      updatedAt: nowIso,
      updatedBy: "user",
    });

    await ctx.db.patch("rooms", room._id, {
      agenda: undefined,
      participantsNote: undefined,
      groundingPrompt: undefined,
      notesMarkdown: undefined,
      notesUpdatedAt: undefined,
      currentPresenter: undefined,
      lastActiveCanvasItemId: freshBoardId,
      lastMessageAt: nowIso,
    });
    await ensureStarterThread(ctx, {
      roomId: room._id,
      workspaceId: room.workspaceId,
      userId: user._id,
      nowIso,
    });
  },
});

export const convertToProject = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args): Promise<Id<"rooms">> => {
    const { room, user } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);

    const briefParts = [
      room.agenda?.trim() ? `## Agenda & Goals\n${room.agenda.trim()}` : "",
      room.groundingPrompt?.trim() ? `## Context / Grounding\n${room.groundingPrompt.trim()}` : "",
      room.participantsNote?.trim() ? `## Stakeholders / Attendees\n${room.participantsNote.trim()}` : "",
      room.description?.trim() ? room.description.trim() : "",
    ].filter(Boolean);

    const nowIso = new Date().toISOString();
    const projectName =
      room.name.trim() && room.name.trim().toLowerCase() !== "meeting room"
        ? room.name.trim()
        : `Project from Meeting (${new Date().toLocaleDateString()})`;

    const newRoomId = await ctx.db.insert("rooms", {
      workspaceId: room.workspaceId,
      roomKind: "project",
      name: projectName,
      description: briefParts.join("\n\n") || undefined,
      ownerType: "client",
      status: "active",
      participantAgentIds: room.participantAgentIds,
      participantUserIds: room.participantUserIds,
      createdBy: user._id,
      lastMessageAt: nowIso,
    });

    // Clone Canvas Items & Board Blocks
    const canvasItems = await ctx.db
      .query("projectCanvasItems")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    let firstNewCanvasId: Id<"projectCanvasItems"> | undefined;
    for (const item of canvasItems) {
      const newCanvasId = await ctx.db.insert("projectCanvasItems", {
        roomId: newRoomId,
        workspaceId: room.workspaceId,
        kind: item.kind,
        title: item.title,
        content: item.content,
        language: item.language,
        url: item.url,
        updatedAt: item.updatedAt,
        updatedBy: item.updatedBy,
        agentName: item.agentName,
      });
      if (!firstNewCanvasId) firstNewCanvasId = newCanvasId;

      if (item.kind === "board") {
        const blocks = await ctx.db
          .query("projectBoardBlocks")
          .withIndex("by_canvas_item", (q) => q.eq("canvasItemId", item._id))
          .collect();
        for (const b of blocks) {
          await ctx.db.insert("projectBoardBlocks", {
            roomId: newRoomId,
            canvasItemId: newCanvasId,
            workspaceId: room.workspaceId,
            presenter: b.presenter,
            title: b.title,
            kind: b.kind,
            content: b.content,
            imageDataUrl: b.imageDataUrl,
            fileMimeType: b.fileMimeType,
            annotationsJson: b.annotationsJson,
            createdAt: b.createdAt,
          });
        }
      }
    }

    if (firstNewCanvasId) {
      await ctx.db.patch("rooms", newRoomId, { lastActiveCanvasItemId: firstNewCanvasId });
    }

    // Clone Docs & Chunks
    const docs = await ctx.db
      .query("projectDocs")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    for (const d of docs) {
      const newDocId = await ctx.db.insert("projectDocs", {
        roomId: newRoomId,
        workspaceId: room.workspaceId,
        title: d.title,
        sourceUrl: d.sourceUrl,
        fileName: d.fileName,
        mimeType: d.mimeType,
        fileSize: d.fileSize,
        summary: d.summary,
        charCount: d.charCount,
        chunkCount: d.chunkCount,
      });
      const chunks = await ctx.db
        .query("projectDocChunks")
        .withIndex("by_doc", (q) => q.eq("docId", d._id))
        .collect();
      for (const c of chunks) {
        await ctx.db.insert("projectDocChunks", {
          roomId: newRoomId,
          docId: newDocId,
          title: c.title,
          text: c.text,
        });
      }
    }

    // Clone Memories
    const memories = await ctx.db
      .query("projectMemories")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    for (const m of memories) {
      if (m.supersededAt) continue;
      await ctx.db.insert("projectMemories", {
        roomId: newRoomId,
        workspaceId: room.workspaceId,
        text: m.text,
        kind: m.kind,
      });
    }

    // Clone Threads & Messages
    const threads = await ctx.db
      .query("projectThreads")
      .withIndex("by_room_and_last_message", (q) => q.eq("roomId", room._id))
      .collect();
    const threadMap = new Map<Id<"projectThreads">, Id<"projectThreads">>();
    for (const t of threads) {
      const newThreadId = await ctx.db.insert("projectThreads", {
        roomId: newRoomId,
        workspaceId: room.workspaceId,
        title: t.title,
        titleSource: t.titleSource,
        status: t.status,
        pinned: t.pinned,
        createdBy: t.createdBy,
        lastMessageAt: t.lastMessageAt,
      });
      threadMap.set(t._id, newThreadId);
    }

    const messages = await ctx.db
      .query("roomMessages")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    for (const msg of messages) {
      await ctx.db.insert("roomMessages", {
        roomId: newRoomId,
        threadId: msg.threadId ? threadMap.get(msg.threadId) : undefined,
        sender: msg.sender,
        content: msg.content,
        mentionedAgentIds: msg.mentionedAgentIds,
        status: msg.status,
        error: msg.error,
        depth: msg.depth,
      });
    }

    // Reset Meeting Room clean for the next session
    await wipeRoomContents(ctx, room._id);
    const freshBoardId = await ctx.db.insert("projectCanvasItems", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      kind: "board",
      title: "Interactive Screen",
      content: "",
      updatedAt: nowIso,
      updatedBy: "user",
    });
    await ctx.db.patch("rooms", room._id, {
      name: "Meeting Room",
      agenda: undefined,
      participantsNote: undefined,
      groundingPrompt: undefined,
      notesMarkdown: undefined,
      notesUpdatedAt: undefined,
      currentPresenter: undefined,
      lastActiveCanvasItemId: freshBoardId,
      lastMessageAt: nowIso,
    });

    return newRoomId;
  },
});
