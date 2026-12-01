import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAgentAccess, requireEditorRole, requireMember } from "./lib/auth";
import { KNOWLEDGE_LIMITS, chunkText, summarizeText } from "./lib/knowledge";
import { cleanText } from "./lib/validation";
import { docVisibility } from "./schema/knowledge";

const MAX_AGENT_FILES = 25;
const MAX_CHUNKS_PER_DOC = 400;

export const listFiles = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    const { membership } = await requireMember(ctx, agent.workspaceId);
    const isProjectAgent = agent.scope === "project";

    const [companyDocs, agentDocs, rooms] = await Promise.all([
      isProjectAgent
        ? Promise.resolve([])
        : ctx.db
            .query("knowledgeDocs")
            .withIndex("by_workspace", (q) => q.eq("workspaceId", agent.workspaceId))
            .order("desc")
            .take(KNOWLEDGE_LIMITS.maxDocs),
      ctx.db
        .query("agentDocs")
        .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
        .order("desc")
        .take(MAX_AGENT_FILES),
      isProjectAgent
        ? agent.projectRoomId
          ? ctx.db.get("rooms", agent.projectRoomId).then((r) => (r ? [r] : []))
          : Promise.resolve([])
        : ctx.db
            .query("rooms")
            .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", agent.workspaceId))
            .order("desc")
            .take(30),
    ]);

    const agentRooms = isProjectAgent
      ? rooms
      : rooms.filter((r) => r.participantAgentIds.includes(args.agentId));
    const canvasGroups = await Promise.all(
      agentRooms.map(async (room) => {
        const items = await ctx.db
          .query("projectCanvasItems")
          .withIndex("by_room", (q) => q.eq("roomId", room._id))
          .order("desc")
          .take(15);
        return items.map((item) => ({
          _id: item._id,
          title: item.title,
          kind: item.kind,
          roomId: room._id,
          roomName: room.name,
          updatedAt: item.updatedAt,
        }));
      }),
    );

    const producedItems = canvasGroups
      .flat()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 30);

    return {
      workspaceId: agent.workspaceId,
      canEdit: membership.role !== "viewer",
      companyDocs,
      agentDocs,
      producedItems,
    };
  },
});

export const getAgentDoc = query({
  args: { docId: v.id("agentDocs") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get("agentDocs", args.docId);
    if (!doc) return null;
    await requireMember(ctx, doc.workspaceId);
    const chunks = await ctx.db
      .query("agentChunks")
      .withIndex("by_doc", (q) => q.eq("docId", args.docId))
      .take(MAX_CHUNKS_PER_DOC);
    const fileUrl = doc.storageId ? await ctx.storage.getUrl(doc.storageId) : null;
    return { ...doc, body: chunks.map((c) => c.text).join("\n\n"), fileUrl };
  },
});

export const addAgentDoc = mutation({
  args: {
    agentId: v.id("agents"),
    title: v.string(),
    body: v.string(),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    summary: v.optional(v.string()),
    visibility: v.optional(docVisibility),
  },
  handler: async (ctx, args): Promise<Id<"agentDocs">> => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireEditorRole(ctx, agent.workspaceId);

    const title = cleanText(args.title, "Title", { min: 1, max: KNOWLEDGE_LIMITS.title });
    const body = cleanText(args.body, "Content", { min: 1, max: KNOWLEDGE_LIMITS.body });

    const existing = await ctx.db
      .query("agentDocs")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .take(MAX_AGENT_FILES);
    if (existing.length >= MAX_AGENT_FILES) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `Each agent can keep up to ${MAX_AGENT_FILES} reference files`,
      });
    }

    const chunks = chunkText(body);
    if (chunks.length > MAX_CHUNKS_PER_DOC) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "This file is too large to index" });
    }

    const summary = args.summary?.trim().slice(0, 320) || summarizeText(body);
    const docId = await ctx.db.insert("agentDocs", {
      workspaceId: agent.workspaceId,
      agentId: args.agentId,
      title,
      storageId: args.storageId,
      fileName: args.fileName?.trim().slice(0, 140) || undefined,
      mimeType: args.mimeType?.trim().slice(0, 120) || undefined,
      fileSize: args.fileSize,
      summary,
      visibility: args.visibility ?? "internal",
      charCount: body.length,
      chunkCount: chunks.length,
    });

    for (const text of chunks) {
      await ctx.db.insert("agentChunks", {
        workspaceId: agent.workspaceId,
        agentId: args.agentId,
        docId,
        title,
        text,
      });
    }
    return docId;
  },
});

export const setAgentDocVisibility = mutation({
  args: { docId: v.id("agentDocs"), visibility: docVisibility },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get("agentDocs", args.docId);
    if (!doc) throw new ConvexError({ code: "NOT_FOUND", message: "File not found" });
    await requireEditorRole(ctx, doc.workspaceId);
    await ctx.db.patch("agentDocs", args.docId, { visibility: args.visibility });
    return null;
  },
});

export const removeAgentDoc = mutation({
  args: { docId: v.id("agentDocs") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get("agentDocs", args.docId);
    if (!doc) throw new ConvexError({ code: "NOT_FOUND", message: "File not found" });
    await requireEditorRole(ctx, doc.workspaceId);
    const chunks = await ctx.db
      .query("agentChunks")
      .withIndex("by_doc", (q) => q.eq("docId", args.docId))
      .take(MAX_CHUNKS_PER_DOC);
    for (const c of chunks) await ctx.db.delete("agentChunks", c._id);
    if (doc.storageId) {
      await ctx.storage.delete(doc.storageId).catch(() => {});
    }
    await ctx.db.delete("agentDocs", args.docId);
    return null;
  },
});
