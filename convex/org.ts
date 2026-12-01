import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMember } from "./lib/auth";
import { orgPermission } from "./schema/org";

const MAX_NODES = 300;

async function requirePlacement(
  ctx: MutationCtx,
  id: Id<"orgPlacements">,
): Promise<Doc<"orgPlacements">> {
  const placement = await ctx.db.get("orgPlacements", id);
  if (!placement) throw new ConvexError({ code: "NOT_FOUND", message: "Not found on the chart" });
  await requireMember(ctx, placement.workspaceId);
  return placement;
}

export const get = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const [placements, members, agents] = await Promise.all([
      ctx.db.query("orgPlacements").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(MAX_NODES),
      ctx.db.query("teamMembers").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(MAX_NODES),
      ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(MAX_NODES),
    ]);
    return {
      placements,
      members: members.map((m) => ({ _id: m._id, name: m.name, title: m.title })),
      agents: agents.map((a) => ({ _id: a._id, name: a.name, color: a.color, description: a.description })),
    };
  },
});

export const place = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    teamMemberId: v.optional(v.id("teamMembers")),
    agentId: v.optional(v.id("agents")),
    parentId: v.optional(v.id("orgPlacements")),
  },
  handler: async (ctx, args): Promise<Id<"orgPlacements">> => {
    await requireMember(ctx, args.workspaceId);
    if ((args.teamMemberId === undefined) === (args.agentId === undefined)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Pick one person or agent" });
    }
    const ref = args.teamMemberId ? await ctx.db.get("teamMembers", args.teamMemberId) : args.agentId ? await ctx.db.get("agents", args.agentId) : null;
    if (!ref || ref.workspaceId !== args.workspaceId) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Person or agent not found" });
    }
    if (args.parentId) {
      const parent = await ctx.db.get("orgPlacements", args.parentId);
      if (!parent || parent.workspaceId !== args.workspaceId) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Manager not found" });
      }
    }
    const existing = await ctx.db.query("orgPlacements").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(MAX_NODES);
    if (existing.length >= MAX_NODES) throw new ConvexError({ code: "BAD_REQUEST", message: "The chart is full" });
    if (existing.some((p) => (args.teamMemberId && p.teamMemberId === args.teamMemberId) || (args.agentId && p.agentId === args.agentId))) {
      throw new ConvexError({ code: "CONFLICT", message: "Already on the chart" });
    }
    return await ctx.db.insert("orgPlacements", {
      workspaceId: args.workspaceId,
      teamMemberId: args.teamMemberId,
      agentId: args.agentId,
      parentId: args.parentId,
      permission: args.agentId ? "viewer" : "editor",
    });
  },
});

export const setParent = mutation({
  args: { id: v.id("orgPlacements"), parentId: v.optional(v.id("orgPlacements")) },
  handler: async (ctx, args) => {
    const node = await requirePlacement(ctx, args.id);
    // Walk up from the new manager; reaching this node would create a loop.
    let cursor = args.parentId;
    for (let i = 0; cursor && i <= MAX_NODES; i++) {
      if (cursor === args.id) throw new ConvexError({ code: "BAD_REQUEST", message: "That would create a reporting loop" });
      const up: Doc<"orgPlacements"> | null = await ctx.db.get("orgPlacements", cursor);
      if (!up || up.workspaceId !== node.workspaceId) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Manager not found" });
      }
      cursor = up.parentId;
    }
    await ctx.db.patch("orgPlacements", args.id, { parentId: args.parentId });
    return null;
  },
});

export const setPermission = mutation({
  args: { id: v.id("orgPlacements"), permission: orgPermission },
  handler: async (ctx, args) => {
    await requirePlacement(ctx, args.id);
    await ctx.db.patch("orgPlacements", args.id, { permission: args.permission });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("orgPlacements") },
  handler: async (ctx, args) => {
    const node = await requirePlacement(ctx, args.id);
    const all = await ctx.db.query("orgPlacements").withIndex("by_workspace", (q) => q.eq("workspaceId", node.workspaceId)).take(MAX_NODES);
    // Reports move up to the removed node's manager.
    for (const child of all.filter((p) => p.parentId === args.id)) {
      await ctx.db.patch("orgPlacements", child._id, { parentId: node.parentId });
    }
    await ctx.db.delete("orgPlacements", args.id);
    return null;
  },
});
