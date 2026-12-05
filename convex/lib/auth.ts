import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export async function getCurrentUser(
  ctx: QueryCtx,
): Promise<Doc<"users"> | null> {
  const userId = await getAuthUserId(ctx);
  if (userId) {
    const normalizedId = ctx.db.normalizeId("users", userId);
    if (normalizedId) {
      const byId = await ctx.db.get("users", normalizedId);
      if (byId) return byId;
    }
  }
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier),
    )
    .unique();
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) {
    throw new ConvexError({
      code: "UNAUTHENTICATED",
      message: "You need to sign in first",
    });
  }
  return user;
}

export async function requireMember(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
): Promise<{ user: Doc<"users">; membership: Doc<"workspaceMembers"> }> {
  const user = await requireUser(ctx);
  const membership = await ctx.db
    .query("workspaceMembers")
    .withIndex("by_workspace_and_user", (q) =>
      q.eq("workspaceId", workspaceId).eq("userId", user._id),
    )
    .unique();
  if (!membership) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "You don't have access to this workspace",
    });
  }
  return { user, membership };
}

/** Owners and admins only: member management, billing views, invites. */
export async function requireAdminRole(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
): Promise<{ user: Doc<"users">; membership: Doc<"workspaceMembers"> }> {
  const result = await requireMember(ctx, workspaceId);
  if (result.membership.role !== "owner" && result.membership.role !== "admin") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Only workspace owners and admins can do this",
    });
  }
  return result;
}

/** Owners, admins, and members (excludes read-only viewers). */
export async function requireEditorRole(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
): Promise<{ user: Doc<"users">; membership: Doc<"workspaceMembers"> }> {
  const result = await requireMember(ctx, workspaceId);
  if (result.membership.role === "viewer") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Viewers have read-only access and cannot make changes",
    });
  }
  return result;
}

/** Owner only: billing changes, rename, delete. */
export async function requireOwner(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
): Promise<{ user: Doc<"users">; membership: Doc<"workspaceMembers"> }> {
  const result = await requireMember(ctx, workspaceId);
  if (result.membership.role !== "owner") {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Only the workspace owner can do this",
    });
  }
  return result;
}

export async function requireRoomAccess(
  ctx: QueryCtx,
  roomId: Id<"rooms">,
): Promise<{ room: Doc<"rooms">; user: Doc<"users"> }> {
  const room = await ctx.db.get("rooms", roomId);
  if (!room) {
    throw new ConvexError({ code: "NOT_FOUND", message: "Room not found" });
  }
  const { user } = await requireMember(ctx, room.workspaceId);
  return { room, user };
}

export async function requireAgentAccess(
  ctx: QueryCtx,
  agentId: Id<"agents">,
): Promise<Doc<"agents">> {
  const agent = await ctx.db.get("agents", agentId);
  if (!agent) {
    throw new ConvexError({ code: "NOT_FOUND", message: "Agent not found" });
  }
  await requireMember(ctx, agent.workspaceId);
  return agent;
}

/** Ensures a resource belongs to the expected workspace, throwing FORBIDDEN otherwise. */
export function assertSameWorkspace(
  expectedWorkspaceId: Id<"workspaces">,
  actualWorkspaceId: Id<"workspaces"> | null | undefined,
  resourceName = "Resource",
): void {
  if (!actualWorkspaceId || actualWorkspaceId !== expectedWorkspaceId) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: `${resourceName} does not belong to this workspace`,
    });
  }
}
