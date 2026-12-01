import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMember } from "./lib/auth";

const MAX_MEMBERS = 200;

const memberFields = {
  name: v.string(),
  title: v.string(),
  department: v.optional(v.string()),
  email: v.optional(v.string()),
  jobDescription: v.optional(v.string()),
};

function clean(value: string | undefined, max: number): string | undefined {
  const t = value?.trim().slice(0, max);
  return t ? t : undefined;
}

function requireText(value: string, label: string, max: number): string {
  const t = value.trim().slice(0, max);
  if (!t) throw new ConvexError({ code: "BAD_REQUEST", message: `${label} is required` });
  return t;
}

async function requireTeamMember(
  ctx: MutationCtx,
  id: Id<"teamMembers">,
): Promise<Doc<"teamMembers">> {
  const member = await ctx.db.get("teamMembers", id);
  if (!member) throw new ConvexError({ code: "NOT_FOUND", message: "Person not found" });
  await requireMember(ctx, member.workspaceId);
  return member;
}

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db
      .query("teamMembers")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(MAX_MEMBERS);
  },
});

export const create = mutation({
  args: { workspaceId: v.id("workspaces"), ...memberFields },
  handler: async (ctx, args): Promise<Id<"teamMembers">> => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db.insert("teamMembers", {
      workspaceId: args.workspaceId,
      name: requireText(args.name, "Name", 100),
      title: requireText(args.title, "Job title", 100),
      department: clean(args.department, 100),
      email: clean(args.email, 200),
      jobDescription: clean(args.jobDescription, 8000),
    });
  },
});

export const update = mutation({
  args: { id: v.id("teamMembers"), ...memberFields },
  handler: async (ctx, args) => {
    await requireTeamMember(ctx, args.id);
    await ctx.db.patch("teamMembers", args.id, {
      name: requireText(args.name, "Name", 100),
      title: requireText(args.title, "Job title", 100),
      department: clean(args.department, 100),
      email: clean(args.email, 200),
      jobDescription: clean(args.jobDescription, 8000),
    });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("teamMembers") },
  handler: async (ctx, args) => {
    await requireTeamMember(ctx, args.id);
    await ctx.db.delete("teamMembers", args.id);
    return null;
  },
});
