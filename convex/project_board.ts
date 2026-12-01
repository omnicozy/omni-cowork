import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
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
