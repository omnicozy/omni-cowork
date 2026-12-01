import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAdminRole, requireMember, requireOwner, requireUser } from "./lib/auth";
import { assertWithinLimit } from "./lib/billing";
import { inviteRole } from "./schema/workspaces";

const MAX_MEMBERS_LISTED = 100;
const MAX_PENDING_INVITES = 20;
const INVITE_DAYS = 7;

function newToken(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
}

async function countMembers(ctx: MutationCtx, workspaceId: Id<"workspaces">): Promise<number> {
  const members = await ctx.db
    .query("workspaceMembers")
    .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", workspaceId))
    .take(MAX_MEMBERS_LISTED);
  return members.length;
}

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const rows = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", args.workspaceId))
      .take(MAX_MEMBERS_LISTED);
    const members = await Promise.all(
      rows.map(async (m) => {
        const user = await ctx.db.get("users", m.userId);
        return {
          membershipId: m._id,
          userId: m.userId,
          name: user?.name ?? null,
          email: user?.email ?? null,
          role: m.role,
          phoneNumber: m.phoneNumber ?? null,
        };
      }),
    );
    return { members, myRole: membership.role, myUserId: membership.userId };
  },
});

export const listInvites = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    const now = new Date().toISOString();
    const invites = await ctx.db
      .query("workspaceInvites")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(MAX_PENDING_INVITES + 5);
    return invites.map((i) => ({
      _id: i._id,
      token: i.token,
      role: i.role,
      email: i.email ?? null,
      expiresAt: i.expiresAt,
      expired: i.expiresAt < now,
    }));
  },
});

export const createInvite = mutation({
  args: { workspaceId: v.id("workspaces"), role: inviteRole, email: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user, membership } = await requireAdminRole(ctx, args.workspaceId);
    if (args.role === "admin" && membership.role !== "owner") {
      throw new ConvexError({ code: "FORBIDDEN", message: "Only the owner can invite admins" });
    }
    const email = args.email?.trim().toLowerCase() || undefined;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Enter a valid email address" });
    }
    const pending = await ctx.db
      .query("workspaceInvites")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(MAX_PENDING_INVITES + 1);
    if (pending.length >= MAX_PENDING_INVITES) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Revoke an old invite before creating another" });
    }
    // Fail early so an owner doesn't send a link nobody can use.
    await assertWithinLimit(ctx, args.workspaceId, "members", await countMembers(ctx, args.workspaceId));
    const token = newToken();
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString();
    await ctx.db.insert("workspaceInvites", {
      workspaceId: args.workspaceId,
      token,
      role: args.role,
      email,
      createdBy: user._id,
      expiresAt,
    });
    return token;
  },
});

/** Directly adds an existing user by email, or creates an invite link if they don't have an account yet. */
export const addByEmail = mutation({
  args: { workspaceId: v.id("workspaces"), email: v.string(), role: inviteRole },
  handler: async (ctx, args) => {
    const { user, membership } = await requireAdminRole(ctx, args.workspaceId);
    if (args.role === "admin" && membership.role !== "owner") {
      throw new ConvexError({ code: "FORBIDDEN", message: "Only the owner can add admins" });
    }
    const email = args.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Enter a valid email address" });
    }
    const allUsers = await ctx.db.query("users").collect();
    const targetUser = allUsers.find(
      (u) => typeof u.email === "string" && u.email.trim().toLowerCase() === email,
    );

    if (targetUser) {
      const existing = await ctx.db
        .query("workspaceMembers")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", args.workspaceId).eq("userId", targetUser._id),
        )
        .unique();
      if (existing) {
        return { status: "already_member" as const, name: targetUser.name ?? null, email };
      }
      await assertWithinLimit(ctx, args.workspaceId, "members", await countMembers(ctx, args.workspaceId));
      await ctx.db.insert("workspaceMembers", {
        workspaceId: args.workspaceId,
        userId: targetUser._id,
        role: args.role,
      });
      return { status: "added" as const, name: targetUser.name ?? null, email };
    }

    // No account yet — create an email-locked invite link automatically.
    const pending = await ctx.db
      .query("workspaceInvites")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(MAX_PENDING_INVITES + 1);
    if (pending.length >= MAX_PENDING_INVITES) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Revoke an old invite before creating another" });
    }
    await assertWithinLimit(ctx, args.workspaceId, "members", await countMembers(ctx, args.workspaceId));
    const token = newToken();
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString();
    await ctx.db.insert("workspaceInvites", {
      workspaceId: args.workspaceId,
      token,
      role: args.role,
      email,
      createdBy: user._id,
      expiresAt,
    });
    return { status: "needs_invite" as const, token, email };
  },
});

export const revokeInvite = mutation({
  args: { inviteId: v.id("workspaceInvites") },
  handler: async (ctx, args) => {
    const invite = await ctx.db.get("workspaceInvites", args.inviteId);
    if (!invite) return null;
    await requireAdminRole(ctx, invite.workspaceId);
    await ctx.db.delete("workspaceInvites", invite._id);
    return null;
  },
});

/** Preview for the invite landing page. Any signed-in person holding the link may read it. */
export const previewInvite = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const invite = await ctx.db
      .query("workspaceInvites")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();
    if (!invite) return null;
    const workspace = await ctx.db.get("workspaces", invite.workspaceId);
    if (!workspace) return null;
    const membership = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", workspace._id).eq("userId", user._id))
      .unique();
    return {
      workspaceId: workspace._id,
      workspaceName: workspace.name,
      role: invite.role,
      expired: invite.expiresAt < new Date().toISOString(),
      alreadyMember: membership !== null,
      restrictedToEmail: invite.email !== undefined,
    };
  },
});

export const acceptInvite = mutation({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<Id<"workspaces">> => {
    const user = await requireUser(ctx);
    const invite = await ctx.db
      .query("workspaceInvites")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();
    if (!invite || invite.expiresAt < new Date().toISOString()) {
      throw new ConvexError({ code: "NOT_FOUND", message: "This invite link is no longer valid" });
    }
    if (invite.email && invite.email !== user.email?.toLowerCase()) {
      throw new ConvexError({ code: "FORBIDDEN", message: "This invite was sent to a different email address" });
    }
    const existing = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", invite.workspaceId).eq("userId", user._id))
      .unique();
    if (existing) return invite.workspaceId;
    await assertWithinLimit(ctx, invite.workspaceId, "members", await countMembers(ctx, invite.workspaceId));
    await ctx.db.insert("workspaceMembers", { workspaceId: invite.workspaceId, userId: user._id, role: invite.role });
    // Email-specific invites are single use. Open links stay valid until they expire or are revoked.
    if (invite.email) await ctx.db.delete("workspaceInvites", invite._id);
    return invite.workspaceId;
  },
});

export const updateRole = mutation({
  args: { workspaceId: v.id("workspaces"), userId: v.id("users"), role: inviteRole },
  handler: async (ctx, args) => {
    await requireOwner(ctx, args.workspaceId);
    const target = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.userId))
      .unique();
    if (!target) throw new ConvexError({ code: "NOT_FOUND", message: "Member not found" });
    if (target.role === "owner") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "The owner's role cannot be changed" });
    }
    await ctx.db.patch("workspaceMembers", target._id, { role: args.role });
    return null;
  },
});

export const remove = mutation({
  args: { workspaceId: v.id("workspaces"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const { user, membership } = await requireAdminRole(ctx, args.workspaceId);
    const target = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.userId))
      .unique();
    if (!target) throw new ConvexError({ code: "NOT_FOUND", message: "Member not found" });
    if (target.userId === user._id) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Use Leave workspace to remove yourself" });
    }
    if (target.role === "owner") {
      throw new ConvexError({ code: "FORBIDDEN", message: "The owner cannot be removed" });
    }
    if (target.role === "admin" && membership.role !== "owner") {
      throw new ConvexError({ code: "FORBIDDEN", message: "Only the owner can remove admins" });
    }
    await ctx.db.delete("workspaceMembers", target._id);
    return null;
  },
});

export const leave = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    if (membership.role === "owner") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "The owner cannot leave. Delete the workspace instead.",
      });
    }
    await ctx.db.delete("workspaceMembers", membership._id);
    return null;
  },
});

export const transferOwnership = mutation({
  args: { workspaceId: v.id("workspaces"), targetUserId: v.id("users") },
  handler: async (ctx, args) => {
    const { user, membership } = await requireOwner(ctx, args.workspaceId);
    if (args.targetUserId === user._id) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "You are already the owner" });
    }
    const target = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", args.targetUserId),
      )
      .unique();
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Target member not found" });
    }
    await ctx.db.patch("workspaces", args.workspaceId, { ownerId: args.targetUserId });
    await ctx.db.patch("workspaceMembers", target._id, { role: "owner" });
    await ctx.db.patch("workspaceMembers", membership._id, { role: "admin" });
    return null;
  },
});

export const getMyMembership = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    return {
      role: membership.role,
      phoneNumber: membership.phoneNumber ?? "",
    };
  },
});

export const updatePhoneNumber = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.optional(v.id("users")),
    phoneNumber: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, membership } = await requireMember(ctx, args.workspaceId);
    const targetUserId = args.userId ?? user._id;
    if (targetUserId !== user._id) {
      if (membership.role !== "owner" && membership.role !== "admin") {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "Only workspace owners and admins can edit another member's phone number",
        });
      }
    }
    const target =
      targetUserId === user._id
        ? membership
        : await ctx.db
            .query("workspaceMembers")
            .withIndex("by_workspace_and_user", (q) =>
              q.eq("workspaceId", args.workspaceId).eq("userId", targetUserId),
            )
            .unique();
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Member not found" });
    }
    const digits = args.phoneNumber.replace(/\D/g, "");
    if (digits.length > 0 && (digits.length < 6 || digits.length > 20)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Enter a valid phone number (6–20 digits) or leave blank to clear",
      });
    }
    await ctx.db.patch("workspaceMembers", target._id, {
      phoneNumber: digits || undefined,
    });
    return digits || null;
  },
});
