import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { requireEditorRole, requireMember, requireRoomAccess } from "./lib/auth";
import { assertWithinLimit } from "./lib/billing";
import { isChiefOfStaff } from "./lib/chief_of_staff";
import { KNOWLEDGE_LIMITS, chunkText, formatPassages, summarizeText } from "./lib/knowledge";
import { CANVAS_LIMITS, PROJECT_LIMITS } from "./lib/project_context";
import { dispatchRuns } from "./lib/room_orchestrator";
import { ROOM_LIMITS } from "./lib/room_limits";
import { cleanText } from "./lib/validation";
import { readWebStructured, searchWebStructured, type SearchResult } from "./lib/web_tools";
import { memoryKind } from "./schema/knowledge";
import { canvasItemKind } from "./schema/rooms";

export function validateCanvasUrl(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ConvexError({ code: "BAD_REQUEST", message: "Enter a valid http:// or https:// URL" });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConvexError({ code: "BAD_REQUEST", message: "Only http:// and https:// URLs are allowed" });
  }
  return parsed.toString().slice(0, CANVAS_LIMITS.url);
}

async function markSupersededMatches(
  ctx: MutationCtx,
  existing: Doc<"projectMemories">[],
  replacesText: string | undefined,
  now: string,
): Promise<void> {
  const cleaned = replacesText?.trim().toLowerCase();
  if (!cleaned) return;
  const tokens = cleaned.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
  for (const m of existing) {
    if (m.supersededAt) continue;
    const lower = m.text.toLowerCase();
    const matches =
      lower.includes(cleaned) ||
      (tokens.length >= 2 && tokens.filter((t) => lower.includes(t)).length >= 2) ||
      (tokens.length === 1 && lower.includes(tokens[0]));
    if (matches) {
      await ctx.db.patch("projectMemories", m._id, { supersededAt: now, updatedAt: now });
    }
  }
}

function assertNotArchived(room: Doc<"rooms">) {
  if (room.status === "archived") {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: "This project is archived. Restore it before making changes.",
    });
  }
}

export const listDocs = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    await requireRoomAccess(ctx, args.roomId);
    return await ctx.db
      .query("projectDocs")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .order("desc")
      .take(PROJECT_LIMITS.maxDocs);
  },
});

export const addDoc = mutation({
  args: {
    roomId: v.id("rooms"),
    title: v.string(),
    body: v.string(),
    sourceUrl: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    summary: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"projectDocs">> => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    assertNotArchived(room);
    const title = cleanText(args.title, "Document title", { min: 1, max: PROJECT_LIMITS.docTitle });
    const body = cleanText(args.body, "Document content", { min: 1, max: PROJECT_LIMITS.docBody });
    const sourceUrl = args.sourceUrl?.trim().slice(0, PROJECT_LIMITS.sourceUrl) || undefined;
    const existing = await ctx.db
      .query("projectDocs")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(PROJECT_LIMITS.maxDocs);
    if (existing.length >= PROJECT_LIMITS.maxDocs) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `This project already has the maximum of ${PROJECT_LIMITS.maxDocs} source documents.`,
      });
    }
    const chunks = chunkText(body);
    const summary = args.summary?.trim().slice(0, 320) || summarizeText(body);
    const docId = await ctx.db.insert("projectDocs", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      title,
      sourceUrl,
      storageId: args.storageId,
      fileName: args.fileName?.trim().slice(0, 140) || undefined,
      mimeType: args.mimeType?.trim().slice(0, 120) || undefined,
      fileSize: args.fileSize,
      summary,
      charCount: body.length,
      chunkCount: chunks.length,
    });
    for (const text of chunks) {
      await ctx.db.insert("projectDocChunks", {
        roomId: room._id,
        docId,
        title,
        text,
      });
    }
    return docId;
  },
});

export const getDoc = query({
  args: { docId: v.id("projectDocs") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get("projectDocs", args.docId);
    if (!doc) return null;
    await requireRoomAccess(ctx, doc.roomId);
    const chunks = await ctx.db
      .query("projectDocChunks")
      .withIndex("by_doc", (q) => q.eq("docId", args.docId))
      .take(500);
    const fileUrl = doc.storageId ? await ctx.storage.getUrl(doc.storageId) : null;
    return { ...doc, body: chunks.map((c) => c.text).join("\n\n"), fileUrl };
  },
});

export const removeDoc = mutation({
  args: { docId: v.id("projectDocs") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get("projectDocs", args.docId);
    if (!doc) throw new ConvexError({ code: "NOT_FOUND", message: "Document not found" });
    const { room } = await requireRoomAccess(ctx, doc.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    assertNotArchived(room);
    const chunks = await ctx.db
      .query("projectDocChunks")
      .withIndex("by_doc", (q) => q.eq("docId", doc._id))
      .take(500);
    await Promise.all(chunks.map((c) => ctx.db.delete("projectDocChunks", c._id)));
    if (doc.storageId) {
      await ctx.storage.delete(doc.storageId).catch(() => {});
    }
    await ctx.db.delete("projectDocs", doc._id);
    return null;
  },
});

export const listMemories = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    await requireRoomAccess(ctx, args.roomId);
    return await ctx.db
      .query("projectMemories")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .order("desc")
      .take(PROJECT_LIMITS.maxMemories);
  },
});

export const addMemory = mutation({
  args: {
    roomId: v.id("rooms"),
    text: v.string(),
    kind: v.optional(memoryKind),
    replaces: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"projectMemories">> => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    assertNotArchived(room);
    const text = cleanText(args.text, "Memory note", { min: 1, max: PROJECT_LIMITS.memoryText })
      .replace(/\s+/g, " ");
    const existing = await ctx.db
      .query("projectMemories")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .order("desc")
      .take(PROJECT_LIMITS.maxMemories + 20);
    const dup = existing.find((m) => !m.supersededAt && m.text.toLowerCase() === text.toLowerCase());
    if (dup) return dup._id;
    const now = new Date().toISOString();
    await markSupersededMatches(ctx, existing, args.replaces, now);
    const id = await ctx.db.insert("projectMemories", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      text,
      kind: args.kind,
      updatedAt: now,
      source: "user",
    });
    for (const old of existing.slice(PROJECT_LIMITS.maxMemories + 19)) {
      await ctx.db.delete("projectMemories", old._id);
    }
    return id;
  },
});

export const setMemorySuperseded = mutation({
  args: { memoryId: v.id("projectMemories"), superseded: v.boolean() },
  handler: async (ctx, args) => {
    const memory = await ctx.db.get("projectMemories", args.memoryId);
    if (!memory) throw new ConvexError({ code: "NOT_FOUND", message: "Memory not found" });
    const { room } = await requireRoomAccess(ctx, memory.roomId);
    assertNotArchived(room);
    const now = new Date().toISOString();
    await ctx.db.patch("projectMemories", memory._id, {
      supersededAt: args.superseded ? now : undefined,
      updatedAt: now,
    });
    return null;
  },
});

export const removeMemory = mutation({
  args: { memoryId: v.id("projectMemories") },
  handler: async (ctx, args) => {
    const memory = await ctx.db.get("projectMemories", args.memoryId);
    if (!memory) throw new ConvexError({ code: "NOT_FOUND", message: "Memory not found" });
    const { room } = await requireRoomAccess(ctx, memory.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    assertNotArchived(room);
    await ctx.db.delete("projectMemories", memory._id);
    return null;
  },
});

export const clearMemories = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    assertNotArchived(room);
    const items = await ctx.db
      .query("projectMemories")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(PROJECT_LIMITS.maxMemories + 50);
    await Promise.all(items.map((m) => ctx.db.delete("projectMemories", m._id)));
    return null;
  },
});

/** Internal tool runner: searches ONLY this project's source documents. */
export const runSearch = internalQuery({
  args: { roomId: v.id("rooms"), query: v.string() },
  handler: async (ctx, args): Promise<string> => {
    const q = args.query.trim().slice(0, 300);
    if (!q) return "Provide a search query.";
    const hits = await ctx.db
      .query("projectDocChunks")
      .withSearchIndex("search_text", (s) => s.search("text", q).eq("roomId", args.roomId))
      .take(PROJECT_LIMITS.topK);
    return formatPassages(hits.map((h) => ({ title: h.title, text: h.text })));
  },
});

/** Internal tool runner: saves a lasting fact into ONLY this project's memory. */
export const runRemember = internalMutation({
  args: {
    roomId: v.id("rooms"),
    workspaceId: v.id("workspaces"),
    agentName: v.string(),
    fact: v.string(),
    kind: v.optional(memoryKind),
    replaces: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<string> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room || room.workspaceId !== args.workspaceId || room.status === "archived") {
      return "Project memory is not available.";
    }
    const text = args.fact.trim().replace(/\s+/g, " ").slice(0, PROJECT_LIMITS.memoryText);
    if (!text) return "Nothing to save.";
    const existing = await ctx.db
      .query("projectMemories")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .order("desc")
      .take(PROJECT_LIMITS.maxMemories + 20);
    if (existing.some((m) => !m.supersededAt && m.text.toLowerCase() === text.toLowerCase())) {
      return "Already saved in project memory.";
    }
    const now = new Date().toISOString();
    await markSupersededMatches(ctx, existing, args.replaces, now);
    await ctx.db.insert("projectMemories", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      text,
      kind: args.kind,
      updatedAt: now,
      source: "agent",
      agentName: args.agentName.slice(0, 60),
    });
    for (const old of existing.slice(PROJECT_LIMITS.maxMemories + 19)) {
      await ctx.db.delete("projectMemories", old._id);
    }
    return args.replaces ? "Updated project memory and marked older matching note as outdated." : "Saved to project memory.";
  },
});

// --- Project Chat Threads (multiple conversations per project) ---

export const listThreads = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    await requireRoomAccess(ctx, args.roomId);
    const rows = await ctx.db
      .query("projectThreads")
      .withIndex("by_room_and_last_message", (q) => q.eq("roomId", args.roomId))
      .order("desc")
      .take(100);
    return rows.sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      const timeDiff = b.lastMessageAt.localeCompare(a.lastMessageAt);
      if (timeDiff !== 0) return timeDiff;
      return b._creationTime - a._creationTime;
    });
  },
});

export const createThread = mutation({
  args: { roomId: v.id("rooms"), title: v.optional(v.string()) },
  handler: async (ctx, args): Promise<Id<"projectThreads">> => {
    const { room, user } = await requireRoomAccess(ctx, args.roomId);
    assertNotArchived(room);
    const customTitle = args.title?.trim().slice(0, 80);
    const title = customTitle || "New chat";
    return await ctx.db.insert("projectThreads", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      title,
      titleSource: customTitle ? "manual" : "default",
      status: "active",
      pinned: false,
      createdBy: user._id,
      lastMessageAt: new Date().toISOString(),
    });
  },
});

export const renameThread = mutation({
  args: { threadId: v.id("projectThreads"), title: v.string() },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get("projectThreads", args.threadId);
    if (!thread) throw new ConvexError({ code: "NOT_FOUND", message: "Chat thread not found" });
    await requireRoomAccess(ctx, thread.roomId);
    const title = cleanText(args.title, "Chat title", { min: 1, max: 80 });
    await ctx.db.patch("projectThreads", thread._id, { title, titleSource: "manual" });
    return null;
  },
});

export const setThreadPinned = mutation({
  args: { threadId: v.id("projectThreads"), pinned: v.boolean() },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get("projectThreads", args.threadId);
    if (!thread) throw new ConvexError({ code: "NOT_FOUND", message: "Chat thread not found" });
    await requireRoomAccess(ctx, thread.roomId);
    await ctx.db.patch("projectThreads", thread._id, { pinned: args.pinned });
    return null;
  },
});

export const setThreadArchived = mutation({
  args: { threadId: v.id("projectThreads"), archived: v.boolean() },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get("projectThreads", args.threadId);
    if (!thread) throw new ConvexError({ code: "NOT_FOUND", message: "Chat thread not found" });
    await requireRoomAccess(ctx, thread.roomId);
    await ctx.db.patch("projectThreads", thread._id, {
      status: args.archived ? "archived" : "active",
      archivedAt: args.archived ? new Date().toISOString() : undefined,
    });
    return null;
  },
});

export const deleteThread = mutation({
  args: { threadId: v.id("projectThreads") },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get("projectThreads", args.threadId);
    if (!thread) throw new ConvexError({ code: "NOT_FOUND", message: "Chat thread not found" });
    const { room } = await requireRoomAccess(ctx, thread.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    const messages = await ctx.db
      .query("roomMessages")
      .withIndex("by_room_and_thread", (q) =>
        q.eq("roomId", thread.roomId).eq("threadId", thread._id),
      )
      .take(500);
    await Promise.all(messages.map((m) => ctx.db.delete("roomMessages", m._id)));
    if (room.briefThreadId === thread._id) {
      await ctx.db.patch("rooms", room._id, { briefThreadId: undefined });
    }
    await ctx.db.delete("projectThreads", thread._id);
    return null;
  },
});

export const ensureFreshThread = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args): Promise<Id<"projectThreads"> | null> => {
    const { room, user } = await requireRoomAccess(ctx, args.roomId);
    if (room.roomKind === "lounge") return null;

    const now = new Date().toISOString();

    // Migrate any legacy threadless ("Main chat") messages into a normal deletable thread.
    const legacyMsgs = await ctx.db
      .query("roomMessages")
      .withIndex("by_room_and_thread", (q) => q.eq("roomId", room._id).eq("threadId", undefined))
      .order("asc")
      .take(500);
    if (legacyMsgs.length > 0) {
      const firstUser = legacyMsgs.find((m) => m.sender.type === "user" && m.content.trim());
      const snippet = firstUser
        ? firstUser.content
            .replace(/^\[Selected excerpt from "[^"]*":[\s\S]*?\]\s*/i, "")
            .replace(/\[Quote from [\s\S]*?\]\s*/gi, "")
            .replace(/@[a-z0-9_-]+/gi, "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 48)
        : "";
      const legacyThreadId = await ctx.db.insert("projectThreads", {
        roomId: room._id,
        workspaceId: room.workspaceId,
        title: snippet || "Previous chat",
        titleSource: "auto",
        status: "active",
        pinned: false,
        createdBy: user._id,
        lastMessageAt: now,
      });
      await Promise.all(
        legacyMsgs.map((m) => ctx.db.patch("roomMessages", m._id, { threadId: legacyThreadId })),
      );
      const completed = legacyMsgs.filter(
        (m) => m.status === "done" && (m.sender.type === "user" || m.sender.type === "agent"),
      );
      if (completed.length >= 2) {
        await ctx.scheduler.runAfter(0, internal.room_runs.synthesizeThreadTitle, {
          threadId: legacyThreadId,
        });
      }
    }

    const activeThreads = (
      await ctx.db
        .query("projectThreads")
        .withIndex("by_room_and_last_message", (q) => q.eq("roomId", room._id))
        .order("desc")
        .take(100)
    ).filter((t) => t.status === "active");

    // Reuse an existing empty "New chat" thread rather than creating empty duplicates.
    for (const thread of activeThreads) {
      if (thread.pinned || thread.title !== "New chat" || thread.titleSource === "manual") continue;
      const existingMsgs = await ctx.db
        .query("roomMessages")
        .withIndex("by_room_and_thread", (q) => q.eq("roomId", room._id).eq("threadId", thread._id))
        .take(1);
      if (existingMsgs.length === 0) {
        return thread._id;
      }
    }

    if (room.status === "archived") {
      return activeThreads[0]?._id ?? null;
    }

    return await ctx.db.insert("projectThreads", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      title: "New chat",
      titleSource: "default",
      status: "active",
      pinned: false,
      createdBy: user._id,
      lastMessageAt: now,
    });
  },
});

export const listCanvasItems = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    await requireRoomAccess(ctx, args.roomId);
    return await ctx.db
      .query("projectCanvasItems")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .take(CANVAS_LIMITS.maxItems);
  },
});

export const createCanvasItem = mutation({
  args: {
    roomId: v.id("rooms"),
    kind: canvasItemKind,
    title: v.string(),
    content: v.optional(v.string()),
    language: v.optional(v.string()),
    url: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"projectCanvasItems">> => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    assertNotArchived(room);
    const existing = await ctx.db
      .query("projectCanvasItems")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(CANVAS_LIMITS.maxItems);
    if (existing.length >= CANVAS_LIMITS.maxItems) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `You can keep up to ${CANVAS_LIMITS.maxItems} canvas tabs per project.`,
      });
    }
    const title = cleanText(args.title, "Tab title", { min: 1, max: CANVAS_LIMITS.title });
    const content = (args.content ?? "").slice(0, CANVAS_LIMITS.content);
    const language = args.language?.trim().slice(0, CANVAS_LIMITS.language) || undefined;
    const url = validateCanvasUrl(args.url);
    return await ctx.db.insert("projectCanvasItems", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      kind: args.kind,
      title,
      content,
      language,
      url,
      updatedAt: new Date().toISOString(),
      updatedBy: "user",
    });
  },
});

export const updateCanvasItem = mutation({
  args: {
    itemId: v.id("projectCanvasItems"),
    title: v.optional(v.string()),
    content: v.optional(v.string()),
    language: v.optional(v.string()),
    url: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get("projectCanvasItems", args.itemId);
    if (!item) throw new ConvexError({ code: "NOT_FOUND", message: "Canvas tab not found" });
    const { room } = await requireRoomAccess(ctx, item.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    assertNotArchived(room);

    const patch: {
      title?: string;
      content?: string;
      language?: string;
      url?: string;
      updatedAt: string;
      updatedBy: "user";
    } = {
      updatedAt: new Date().toISOString(),
      updatedBy: "user",
    };

    if (args.title !== undefined) {
      patch.title = cleanText(args.title, "Tab title", { min: 1, max: CANVAS_LIMITS.title });
    }
    if (args.content !== undefined) {
      patch.content = args.content.slice(0, CANVAS_LIMITS.content);
    }
    if (args.language !== undefined) {
      patch.language = args.language.trim().slice(0, CANVAS_LIMITS.language) || undefined;
    }
    if (args.url !== undefined) {
      patch.url = validateCanvasUrl(args.url);
    }

    await ctx.db.patch("projectCanvasItems", item._id, patch);
    if (patch.content !== undefined && room.briefCanvasItemId === item._id) {
      await ctx.db.patch("rooms", room._id, { briefContent: patch.content });
    }
    return null;
  },
});

export const openDocInCanvas = mutation({
  args: { docId: v.id("projectDocs") },
  handler: async (
    ctx,
    args,
  ): Promise<{
    itemId: Id<"projectCanvasItems">;
    kind: "doc" | "code" | "web";
    reused: boolean;
  }> => {
    const doc = await ctx.db.get("projectDocs", args.docId);
    if (!doc) throw new ConvexError({ code: "NOT_FOUND", message: "Source document not found" });
    const { room } = await requireRoomAccess(ctx, doc.roomId);
    assertNotArchived(room);

    const chunks = await ctx.db
      .query("projectDocChunks")
      .withIndex("by_doc", (q) => q.eq("docId", doc._id))
      .take(200);
    const body = chunks.map((c) => c.text).join("\n\n").slice(0, CANVAS_LIMITS.content);

    const trimmedUrl = doc.sourceUrl?.trim();
    const isWeb = Boolean(trimmedUrl && /^https?:\/\//i.test(trimmedUrl));
    const isHtml =
      !isWeb &&
      (/\.(html?|htm)$/i.test(doc.title.trim()) ||
        /^\s*(<!doctype\s+html|<html[\s>])/i.test(body));
    const kind: "doc" | "code" | "web" = isWeb ? "web" : isHtml ? "code" : "doc";

    const existingItems = await ctx.db
      .query("projectCanvasItems")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(CANVAS_LIMITS.maxItems);
    const existing = existingItems.find(
      (i) =>
        i.kind === kind &&
        (kind === "web" && trimmedUrl ? i.url === trimmedUrl : i.title === doc.title),
    );
    if (existing) {
      await ctx.db.patch("rooms", room._id, { lastActiveCanvasItemId: existing._id });
      return { itemId: existing._id, kind, reused: true };
    }

    if (existingItems.length >= CANVAS_LIMITS.maxItems) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `You can have up to ${CANVAS_LIMITS.maxItems} canvas tabs per project. Close one first.`,
      });
    }

    const itemId = await ctx.db.insert("projectCanvasItems", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      kind,
      title: doc.title.slice(0, CANVAS_LIMITS.title),
      content: body,
      language: kind === "code" ? "html" : undefined,
      url: kind === "web" ? trimmedUrl : undefined,
      updatedAt: new Date().toISOString(),
      updatedBy: "user",
    });
    await ctx.db.patch("rooms", room._id, { lastActiveCanvasItemId: itemId });
    return { itemId, kind, reused: false };
  },
});

export const setActiveCanvasItem = mutation({
  args: {
    roomId: v.id("rooms"),
    itemId: v.id("projectCanvasItems"),
  },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    const item = await ctx.db.get("projectCanvasItems", args.itemId);
    if (!item || item.roomId !== room._id) return null;
    await ctx.db.patch("rooms", room._id, { lastActiveCanvasItemId: item._id });
    return null;
  },
});

export const removeCanvasItem = mutation({
  args: { itemId: v.id("projectCanvasItems") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get("projectCanvasItems", args.itemId);
    if (!item) throw new ConvexError({ code: "NOT_FOUND", message: "Canvas tab not found" });
    const { room } = await requireRoomAccess(ctx, item.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    await ctx.db.delete("projectCanvasItems", item._id);
    return null;
  },
});

export const undoCanvasUpdate = mutation({
  args: { itemId: v.id("projectCanvasItems") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get("projectCanvasItems", args.itemId);
    if (!item) throw new ConvexError({ code: "NOT_FOUND", message: "Canvas tab not found" });
    const { room } = await requireRoomAccess(ctx, item.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    assertNotArchived(room);
    if (item.previousContent === undefined) {
      return null;
    }
    await ctx.db.patch("projectCanvasItems", item._id, {
      content: item.previousContent,
      previousContent: undefined,
      updatedBy: "user",
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const runCreateCanvasItem = internalMutation({
  args: {
    roomId: v.id("rooms"),
    workspaceId: v.id("workspaces"),
    agentName: v.string(),
    messageId: v.optional(v.id("roomMessages")),
    kind: canvasItemKind,
    title: v.string(),
    content: v.optional(v.string()),
    language: v.optional(v.string()),
    url: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<string> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room || room.workspaceId !== args.workspaceId) {
      return "Project not found.";
    }
    if (room.status === "archived") {
      return "This project is archived, so the canvas cannot be edited.";
    }
    if (!(args.content ?? "").trim()) {
      return "Error: content cannot be empty.";
    }
    const existing = await ctx.db
      .query("projectCanvasItems")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(CANVAS_LIMITS.maxItems);
    if (existing.length >= CANVAS_LIMITS.maxItems) {
      return `Canvas tab limit reached (${CANVAS_LIMITS.maxItems}). Ask the user to close an old tab first.`;
    }
    const title = args.title.trim().slice(0, CANVAS_LIMITS.title) || "Agent Draft";
    const content = (args.content ?? "").slice(0, CANVAS_LIMITS.content);

    // Direct AI Push for Document tabs when invoked from a room chat message; Code & Web stay automatic.
    if (args.messageId && args.kind === "doc") {
      const msg = await ctx.db.get("roomMessages", args.messageId);
      if (msg) {
        await ctx.db.patch("roomMessages", args.messageId, {
          directPush: {
            id: crypto.randomUUID(),
            title,
            content: content.trim().slice(0, 30_000),
            status: "pending",
          },
        });
      }
      return `Pushed "${title}" directly into the user's center pane.`;
    }

    const language = args.language?.trim().slice(0, CANVAS_LIMITS.language) || (args.kind === "code" ? "html" : undefined);
    let url: string | undefined;
    if (args.url?.trim()) {
      try {
        url = validateCanvasUrl(args.url);
      } catch {
        return "Invalid URL. Only http:// or https:// URLs are allowed.";
      }
    }
    const id = await ctx.db.insert("projectCanvasItems", {
      roomId: room._id,
      workspaceId: room.workspaceId,
      kind: args.kind,
      title,
      content,
      language,
      url,
      updatedAt: new Date().toISOString(),
      updatedBy: "agent",
      agentName: args.agentName,
    });
    return `Created ${args.kind} canvas tab "${title}" (id: ${id}).`;
  },
});

export const runUpdateCanvasItem = internalMutation({
  args: {
    roomId: v.id("rooms"),
    workspaceId: v.id("workspaces"),
    agentName: v.string(),
    messageId: v.optional(v.id("roomMessages")),
    itemId: v.optional(v.string()),
    activeCanvasItemId: v.optional(v.id("projectCanvasItems")),
    title: v.optional(v.string()),
    content: v.string(),
    mode: v.optional(v.union(v.literal("replace"), v.literal("append"))),
  },
  handler: async (ctx, args): Promise<string> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room || room.workspaceId !== args.workspaceId) {
      return "Project not found.";
    }
    if (room.status === "archived") {
      return "This project is archived, so the canvas cannot be edited.";
    }
    if (!(args.content ?? "").trim()) {
      return "Error: content cannot be empty.";
    }
    const items = await ctx.db
      .query("projectCanvasItems")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(CANVAS_LIMITS.maxItems);

    const target =
      (args.itemId ? items.find((i) => i._id === args.itemId) : undefined) ??
      (args.activeCanvasItemId ? items.find((i) => i._id === args.activeCanvasItemId) : undefined) ??
      items[0];

    const now = new Date().toISOString();
    const mode = args.mode === "append" ? "append" : "replace";
    const nextTitle = args.title?.trim().slice(0, CANVAS_LIMITS.title);

    // Direct AI Push for Document tabs when invoked from a room chat message; Code & Web stay automatic.
    if (args.messageId && (!target || target.kind === "doc")) {
      const pushTitle = nextTitle || target?.title || "Agent Draft";
      const msg = await ctx.db.get("roomMessages", args.messageId);
      if (msg) {
        await ctx.db.patch("roomMessages", args.messageId, {
          directPush: {
            id: crypto.randomUUID(),
            title: pushTitle,
            content: args.content.trim().slice(0, 30_000),
            status: "pending",
          },
        });
      }
      return `Pushed "${pushTitle}" directly into the user's center pane.`;
    }

    if (!target) {
      const title = nextTitle || "Agent Draft";
      const id = await ctx.db.insert("projectCanvasItems", {
        roomId: room._id,
        workspaceId: room.workspaceId,
        kind: "doc",
        title,
        content: args.content.slice(0, CANVAS_LIMITS.content),
        updatedAt: now,
        updatedBy: "agent",
        agentName: args.agentName,
      });
      return `Created new canvas document "${title}" (id: ${id}) and wrote your content.`;
    }

    const nextContent =
      mode === "append" && target.content.trim()
        ? `${target.content.trimEnd()}\n\n${args.content}`.slice(0, CANVAS_LIMITS.content)
        : args.content.slice(0, CANVAS_LIMITS.content);

    await ctx.db.patch("projectCanvasItems", target._id, {
      previousContent: target.content,
      content: nextContent,
      ...(nextTitle ? { title: nextTitle } : {}),
      updatedAt: now,
      updatedBy: "agent",
      agentName: args.agentName,
    });
    if (room.briefCanvasItemId === target._id) {
      await ctx.db.patch("rooms", room._id, { briefContent: nextContent });
    }

    return `Updated canvas tab "${nextTitle ?? target.title}".`;
  },
});

export const listCanvasProposals = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const { room } = await requireRoomAccess(ctx, args.roomId);
    return await ctx.db
      .query("canvasProposals")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .order("desc")
      .take(40);
  },
});

export const resolveCanvasProposal = mutation({
  args: {
    proposalId: v.id("canvasProposals"),
    action: v.union(v.literal("apply"), v.literal("apply_new"), v.literal("dismiss")),
  },
  handler: async (ctx, args): Promise<Id<"projectCanvasItems"> | null> => {
    const proposal = await ctx.db.get("canvasProposals", args.proposalId);
    if (!proposal) throw new ConvexError("Proposal not found");
    const { room } = await requireRoomAccess(ctx, proposal.roomId);
    if (room.status === "archived") throw new ConvexError("This project is archived.");
    if (proposal.status !== "pending") return proposal.targetItemId ?? null;

    if (args.action === "dismiss") {
      await ctx.db.patch("canvasProposals", proposal._id, { status: "dismissed" });
      return null;
    }

    const now = new Date().toISOString();
    const proposalMsg = await ctx.db.get("roomMessages", proposal.messageId);
    const linkedThreadId = proposalMsg?.threadId;
    let resultItemId: Id<"projectCanvasItems"> | null = null;

    if (args.action === "apply" && proposal.targetItemId) {
      const target = await ctx.db.get("projectCanvasItems", proposal.targetItemId);
      if (target && target.roomId === room._id) {
        const nextContent =
          proposal.mode === "append" && target.content.trim()
            ? `${target.content.trimEnd()}\n\n${proposal.content}`.slice(0, CANVAS_LIMITS.content)
            : proposal.content.slice(0, CANVAS_LIMITS.content);
        await ctx.db.patch("projectCanvasItems", target._id, {
          previousContent: target.content,
          content: nextContent,
          title: proposal.title || target.title,
          updatedAt: now,
          updatedBy: "agent",
          agentName: proposal.agentName,
          ...(linkedThreadId ? { lastThreadId: linkedThreadId } : {}),
        });
        if (room.briefCanvasItemId === target._id) {
          await ctx.db.patch("rooms", room._id, { briefContent: nextContent });
        }
        resultItemId = target._id;
      }
    }

    if (!resultItemId) {
      resultItemId = await ctx.db.insert("projectCanvasItems", {
        roomId: room._id,
        workspaceId: room.workspaceId,
        kind: "doc",
        title: proposal.title || "Agent Draft",
        content: proposal.content.slice(0, CANVAS_LIMITS.content),
        updatedAt: now,
        updatedBy: "agent",
        agentName: proposal.agentName,
        ...(linkedThreadId ? { lastThreadId: linkedThreadId } : {}),
      });
    }

    await ctx.db.patch("canvasProposals", proposal._id, { status: "applied" });
    return resultItemId;
  },
});

export const assertMemberForWeb = internalQuery({
  args: { roomId: v.id("rooms"), userId: v.id("users") },
  handler: async (ctx, args): Promise<boolean> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) return false;
    const membership = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", room.workspaceId).eq("userId", args.userId),
      )
      .unique();
    return Boolean(membership);
  },
});

export const assertEditorForRoomAction = internalQuery({
  args: { roomId: v.id("rooms"), userId: v.id("users") },
  handler: async (ctx, args): Promise<boolean> => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) return false;
    const membership = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", room.workspaceId).eq("userId", args.userId),
      )
      .unique();
    return Boolean(membership && membership.role !== "viewer");
  },
});

export const searchWeb = action({
  args: { roomId: v.id("rooms"), query: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ results: SearchResult[]; error?: string }> => {
    const user = await ctx.runQuery(api.users.getCurrentUser, {});
    if (!user) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in first" });
    const allowed = await ctx.runQuery(internal.projects.assertMemberForWeb, {
      roomId: args.roomId,
      userId: user._id,
    });
    if (!allowed) throw new ConvexError({ code: "FORBIDDEN", message: "Access denied" });
    try {
      const results = await searchWebStructured(args.query);
      return { results };
    } catch (error) {
      return {
        results: [],
        error: error instanceof Error ? error.message : "Web search is unavailable right now.",
      };
    }
  },
});

export const readWeb = action({
  args: { roomId: v.id("rooms"), url: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ ok: boolean; title?: string; url: string; text: string }> => {
    const user = await ctx.runQuery(api.users.getCurrentUser, {});
    if (!user) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in first" });
    const allowed = await ctx.runQuery(internal.projects.assertMemberForWeb, {
      roomId: args.roomId,
      userId: user._id,
    });
    if (!allowed) throw new ConvexError({ code: "FORBIDDEN", message: "Access denied" });
    return await readWebStructured(args.url);
  },
});

export const listPromotionsByRoom = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    await requireRoomAccess(ctx, args.roomId);
    return await ctx.db
      .query("companyPromotionRequests")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .order("desc")
      .take(100);
  },
});

export const listPendingPromotions = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db
      .query("companyPromotionRequests")
      .withIndex("by_workspace_and_status", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("status", "pending"),
      )
      .order("desc")
      .take(100);
  },
});

export const requestPromotionToCompany = mutation({
  args: {
    roomId: v.id("rooms"),
    kind: v.union(v.literal("doc"), v.literal("memory")),
    sourceId: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"companyPromotionRequests">> => {
    const { room, user } = await requireRoomAccess(ctx, args.roomId);
    await requireEditorRole(ctx, room.workspaceId);
    if (room.ownerType !== "internal") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Only Internal / Department projects can promote docs or memories into Company Memory.",
      });
    }
    const existing = await ctx.db
      .query("companyPromotionRequests")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(100);
    const dup = existing.find(
      (r) => r.kind === args.kind && r.sourceId === args.sourceId && r.status !== "rejected",
    );
    if (dup) return dup._id;

    let title: string;
    let content: string;
    let memoryKindVal: Doc<"projectMemories">["kind"];

    if (args.kind === "doc") {
      const doc = await ctx.db.get("projectDocs", args.sourceId as Id<"projectDocs">);
      if (!doc || doc.roomId !== room._id) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Project document not found" });
      }
      const chunks = await ctx.db
        .query("projectDocChunks")
        .withIndex("by_doc", (q) => q.eq("docId", doc._id))
        .take(200);
      title = doc.title;
      content = chunks.map((c) => c.text).join("\n\n").slice(0, KNOWLEDGE_LIMITS.body);
      if (!content.trim()) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Document has no text content to promote." });
      }
    } else {
      const memory = await ctx.db.get("projectMemories", args.sourceId as Id<"projectMemories">);
      if (!memory || memory.roomId !== room._id) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Project memory not found" });
      }
      title = memory.text.slice(0, 80);
      content = memory.text;
      memoryKindVal = memory.kind;
    }

    const userSettings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    const requestedByName =
      userSettings?.displayName?.trim() || user.name?.trim() || user.email?.trim() || "Team Member";

    return await ctx.db.insert("companyPromotionRequests", {
      workspaceId: room.workspaceId,
      roomId: room._id,
      roomName: room.name,
      kind: args.kind,
      sourceId: args.sourceId,
      title,
      content,
      memoryKind: memoryKindVal,
      requestedBy: user._id,
      requestedByName,
      status: "pending",
      createdAt: new Date().toISOString(),
    });
  },
});

export const reviewPromotion = mutation({
  args: {
    requestId: v.id("companyPromotionRequests"),
    decision: v.union(v.literal("approved"), v.literal("rejected")),
  },
  handler: async (ctx, args) => {
    const req = await ctx.db.get("companyPromotionRequests", args.requestId);
    if (!req) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Promotion request not found" });
    }
    const { user, membership } = await requireMember(ctx, req.workspaceId);
    if (membership.role !== "owner" && membership.role !== "admin") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Only workspace owners or admins can approve promotions into Company Memory.",
      });
    }
    if (req.status !== "pending") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "This request has already been reviewed." });
    }

    const now = new Date().toISOString();
    if (args.decision === "approved") {
      if (req.kind === "doc") {
        const existingDocs = await ctx.db
          .query("knowledgeDocs")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", req.workspaceId))
          .take(KNOWLEDGE_LIMITS.maxDocs);
        await assertWithinLimit(ctx, req.workspaceId, "knowledgeDocs", existingDocs.length);
        const title = cleanText(req.title, "Title", { min: 1, max: KNOWLEDGE_LIMITS.title });
        const body = cleanText(req.content, "Content", { min: 1, max: KNOWLEDGE_LIMITS.body });
        const chunks = chunkText(body);
        const docId = await ctx.db.insert("knowledgeDocs", {
          workspaceId: req.workspaceId,
          title,
          charCount: body.length,
          chunkCount: chunks.length,
        });
        for (const text of chunks) {
          await ctx.db.insert("knowledgeChunks", {
            workspaceId: req.workspaceId,
            docId,
            title,
            text,
          });
        }
      } else {
        await ctx.db.insert("companyMemories", {
          workspaceId: req.workspaceId,
          text: req.content.slice(0, KNOWLEDGE_LIMITS.memoryText),
          kind: req.memoryKind,
          sourceRoomName: req.roomName,
          approvedBy: user._id,
          createdAt: now,
        });
      }
    }

    await ctx.db.patch("companyPromotionRequests", req._id, {
      status: args.decision,
      reviewedBy: user._id,
      reviewedAt: now,
    });

    const userSettings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    const actorName =
      userSettings?.displayName?.trim() || user.name?.trim() || user.email?.trim() || "Team Member";

    await ctx.db.insert("decisionLineage", {
      workspaceId: req.workspaceId,
      userId: user._id,
      actorName,
      action: "company_promotion_review",
      summary: `${args.decision === "approved" ? "Approved" : "Rejected"} ${req.kind} promotion from "${req.roomName}": ${req.title}`.slice(0, 240),
      outcome: args.decision === "approved" ? "allowed" : "blocked",
      createdAt: now,
    });
    return null;
  },
});

function buildStarterBriefMarkdown(room: Doc<"rooms">): string {
  const scopeLabel =
    room.ownerType === "internal"
      ? `Internal / Department${room.department ? ` (${room.department})` : ""}`
      : `Client${room.clientName ? ` (${room.clientName})` : ""}`;
  return [
    `# Project Brief — ${room.name}`,
    "",
    `**Type:** ${scopeLabel}`,
    "",
    "## Executive Summary",
    room.description?.trim() || "_To be refined together in Project Brief chat._",
    "",
    "## Goals & Success Metrics",
    "- What does a clear win look like?",
    "",
    "## Audience & Key Stakeholders",
    room.primaryContact ? `- Primary contact: ${room.primaryContact}` : "- Who is this for and who approves?",
    "",
    "## Scope & Key Deliverables",
    "- What belongs in Phase 1 vs. later?",
    "",
    "## Constraints, Risks & Open Questions",
    "- Timeline, budget, brand rules, or open unknowns.",
    "",
    "## Recommended First Milestones",
    "1. Align on brief and key assumptions.",
  ].join("\n");
}

export const startOrRevisitBrief = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const { room, user } = await requireRoomAccess(ctx, args.roomId);
    assertNotArchived(room);
    const now = new Date().toISOString();

    // 1. Ensure Living Brief canvas tab exists (recreate from saved briefContent if previously closed).
    let briefCanvasItemId = room.briefCanvasItemId;
    let existingTab = briefCanvasItemId
      ? await ctx.db.get("projectCanvasItems", briefCanvasItemId)
      : null;
    if (!existingTab || existingTab.roomId !== room._id) {
      const initialContent = (room.briefContent?.trim() || buildStarterBriefMarkdown(room)).slice(
        0,
        CANVAS_LIMITS.content,
      );
      briefCanvasItemId = await ctx.db.insert("projectCanvasItems", {
        roomId: room._id,
        workspaceId: room.workspaceId,
        kind: "doc",
        title: "Project Brief",
        content: initialContent,
        updatedAt: now,
        updatedBy: "user",
      });
      existingTab = await ctx.db.get("projectCanvasItems", briefCanvasItemId);
    }
    const savedBriefContent = existingTab?.content ?? room.briefContent ?? buildStarterBriefMarkdown(room);

    // 2. Ensure dedicated "Project Brief" chat thread exists and is active.
    let briefThreadId = room.briefThreadId;
    const existingThread = briefThreadId
      ? await ctx.db.get("projectThreads", briefThreadId)
      : null;
    if (!existingThread || existingThread.roomId !== room._id) {
      briefThreadId = await ctx.db.insert("projectThreads", {
        roomId: room._id,
        workspaceId: room.workspaceId,
        title: "Project Brief",
        status: "active",
        pinned: true,
        createdBy: user._id,
        lastMessageAt: now,
      });
    } else if (existingThread.status === "archived") {
      await ctx.db.patch("projectThreads", existingThread._id, {
        status: "active",
        archivedAt: undefined,
        lastMessageAt: now,
      });
    }

    // 3. Ensure Chief of Staff is a participant so COS can facilitate live.
    const workspaceAgents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", room.workspaceId))
      .take(50);
    const cos = workspaceAgents.find((a) => isChiefOfStaff(a));
    let participantAgentIds = room.participantAgentIds;
    if (
      cos &&
      !participantAgentIds.includes(cos._id) &&
      participantAgentIds.length < ROOM_LIMITS.maxParticipants
    ) {
      participantAgentIds = [cos._id, ...participantAgentIds];
    }

    await ctx.db.patch("rooms", room._id, {
      briefCanvasItemId,
      briefThreadId,
      briefContent: savedBriefContent,
      participantAgentIds,
      lastMessageAt: now,
    });

    const updatedRoom = await ctx.db.get("rooms", room._id);
    if (!updatedRoom) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Project not found" });
    }

    // 4. Kick off COZ AIFOS + grill-me facilitation on first start (when thread has no messages yet).
    const existingMsgs = await ctx.db
      .query("roomMessages")
      .withIndex("by_room_and_thread", (q) =>
        q.eq("roomId", room._id).eq("threadId", briefThreadId),
      )
      .take(2);
    const isRevisit = existingMsgs.length > 0;

    if (!isRevisit) {
      const targetId =
        (cos && updatedRoom.participantAgentIds.includes(cos._id) ? cos._id : undefined) ??
        updatedRoom.participantAgentIds[0];
      const userName = user.name ?? user.email ?? "Someone";
      const kickoffText = `Let's build our Project Brief for "${updatedRoom.name}". Act as my AIFOS + grill-me facilitator: check what we already know, ask 1–2 sharp questions at a time to uncover goals, audience, scope, and blind spots, and update the Project Brief document in the center canvas live as we align.`;
      const parentId = await ctx.db.insert("roomMessages", {
        roomId: room._id,
        threadId: briefThreadId,
        sender: { type: "user", userId: user._id, name: userName },
        content: kickoffText,
        mentionedAgentIds: targetId ? [targetId] : [],
        status: "done",
        depth: 0,
      });
      const parent = await ctx.db.get("roomMessages", parentId);
      if (parent && targetId) {
        await dispatchRuns(ctx, {
          room: updatedRoom,
          parent,
          targetAgentIds: [targetId],
          activeCanvasItemId: briefCanvasItemId,
        });
      }
    }

    return {
      briefCanvasItemId,
      briefThreadId,
      isRevisit,
    };
  },
});
