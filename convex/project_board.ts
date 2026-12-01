import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { requireEditorRole, requireMember } from "./lib/auth";

export const listBlocks = query({
  args: { canvasItemId: v.id("projectCanvasItems") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get("projectCanvasItems", args.canvasItemId);
    if (!item) return [];
    await requireMember(ctx, item.workspaceId);
    const raw = await ctx.db
      .query("projectBoardBlocks")
      .withIndex("by_canvas_item", (q) => q.eq("canvasItemId", args.canvasItemId))
      .collect();
    raw.sort((a, b) => a.createdAt - b.createdAt);
    return await Promise.all(
      raw.map(async (b) => ({
        ...b,
        resolvedFileUrl: b.fileStorageId ? await ctx.storage.getUrl(b.fileStorageId) : null,
      })),
    );
  },
});

export const generateUploadUrl = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    return await ctx.storage.generateUploadUrl();
  },
});

export const addBlock = mutation({
  args: {
    canvasItemId: v.id("projectCanvasItems"),
    title: v.string(),
    kind: v.union(v.literal("markdown"), v.literal("html"), v.literal("image")),
    content: v.string(),
    imageDataUrl: v.optional(v.string()),
    fileStorageId: v.optional(v.id("_storage")),
    fileMimeType: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get("projectCanvasItems", args.canvasItemId);
    if (!item) throw new ConvexError({ code: "NOT_FOUND", message: "Board tab not found" });
    const { user } = await requireEditorRole(ctx, item.workspaceId);
    const name = user.name?.trim() || user.email || "Teammate";
    const presenter = { type: "user" as const, userId: user._id, name };
    return await ctx.db.insert("projectBoardBlocks", {
      roomId: item.roomId,
      canvasItemId: item._id,
      workspaceId: item.workspaceId,
      presenter,
      title: args.title.trim() || "Presented Idea",
      kind: args.kind,
      content: args.content,
      imageDataUrl: args.imageDataUrl,
      fileStorageId: args.fileStorageId,
      fileMimeType: args.fileMimeType,
      createdAt: Date.now(),
    });
  },
});

/** Appends a markdown or interactive HTML block directly to a room's Interactive Screen from an agent tool call. */
export const addBlockFromAgent = internalMutation({
  args: {
    roomId: v.id("rooms"),
    activeCanvasItemId: v.optional(v.id("projectCanvasItems")),
    agentId: v.id("agents"),
    agentName: v.string(),
    title: v.string(),
    kind: v.union(v.literal("markdown"), v.literal("html")),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get("rooms", args.roomId);
    if (!room) throw new ConvexError({ code: "NOT_FOUND", message: "Room not found" });

    let targetBoard = args.activeCanvasItemId
      ? await ctx.db.get("projectCanvasItems", args.activeCanvasItemId)
      : null;
    if (!targetBoard || targetBoard.roomId !== room._id || targetBoard.kind !== "board") {
      const items = await ctx.db
        .query("projectCanvasItems")
        .withIndex("by_room", (q) => q.eq("roomId", room._id))
        .collect();
      targetBoard = items.find((i) => i.kind === "board") ?? null;
    }

    let canvasItemId = targetBoard?._id;
    let canvasTitle = targetBoard?.title ?? "Interactive Screen";
    if (!canvasItemId) {
      const now = new Date().toISOString();
      canvasItemId = await ctx.db.insert("projectCanvasItems", {
        roomId: room._id,
        workspaceId: room.workspaceId,
        kind: "board",
        title: "Interactive Screen",
        content: "",
        updatedAt: now,
      });
      canvasTitle = "Interactive Screen";
      await ctx.db.patch("rooms", room._id, { lastActiveCanvasItemId: canvasItemId });
    }

    const presenter = { type: "agent" as const, agentId: args.agentId, name: args.agentName };
    const blockId = await ctx.db.insert("projectBoardBlocks", {
      roomId: room._id,
      canvasItemId,
      workspaceId: room.workspaceId,
      presenter,
      title: args.title.trim() || "Presented Idea",
      kind: args.kind,
      content: args.content,
      createdAt: Date.now(),
    });
    await ctx.db.patch("rooms", room._id, { currentPresenter: presenter });
    return { blockId, canvasItemId, canvasTitle };
  },
});

export const updateBlockContent = mutation({
  args: {
    blockId: v.id("projectBoardBlocks"),
    title: v.optional(v.string()),
    content: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const block = await ctx.db.get("projectBoardBlocks", args.blockId);
    if (!block) throw new ConvexError({ code: "NOT_FOUND", message: "Block not found" });
    await requireEditorRole(ctx, block.workspaceId);
    await ctx.db.patch("projectBoardBlocks", block._id, {
      ...(args.title !== undefined ? { title: args.title.trim() || "Untitled Document" } : {}),
      ...(args.content !== undefined ? { content: args.content } : {}),
    });
  },
});

export const updateBlockMarkings = mutation({
  args: {
    blockId: v.id("projectBoardBlocks"),
    annotationsJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const block = await ctx.db.get("projectBoardBlocks", args.blockId);
    if (!block) throw new ConvexError({ code: "NOT_FOUND", message: "Block not found" });
    await requireEditorRole(ctx, block.workspaceId);
    await ctx.db.patch("projectBoardBlocks", block._id, {
      ...(args.annotationsJson !== undefined ? { annotationsJson: args.annotationsJson } : {}),
    });
  },
});

export const deleteBlock = mutation({
  args: { blockId: v.id("projectBoardBlocks") },
  handler: async (ctx, args) => {
    const block = await ctx.db.get("projectBoardBlocks", args.blockId);
    if (!block) return;
    await requireEditorRole(ctx, block.workspaceId);
    if (block.fileStorageId) {
      await ctx.storage.delete(block.fileStorageId).catch(() => {});
    }
    await ctx.db.delete("projectBoardBlocks", block._id);
  },
});
