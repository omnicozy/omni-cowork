import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireMember } from "./lib/auth";
import { cleanText } from "./lib/validation";
import { VALUE_LIMITS } from "./lib/company_values";

const valueFields = { name: v.string(), description: v.string() };

function cleanFields(args: { name: string; description: string }) {
  return {
    name: cleanText(args.name, "Name", { min: 1, max: VALUE_LIMITS.name }),
    description: cleanText(args.description, "Description", { min: 1, max: VALUE_LIMITS.description }),
  };
}

async function requireValue(ctx: MutationCtx, id: Id<"companyValues">): Promise<Doc<"companyValues">> {
  const value = await ctx.db.get("companyValues", id);
  if (!value) throw new ConvexError({ code: "NOT_FOUND", message: "Value not found" });
  await requireMember(ctx, value.workspaceId);
  return value;
}

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db
      .query("companyValues")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(VALUE_LIMITS.maxValues);
  },
});

export const create = mutation({
  args: { workspaceId: v.id("workspaces"), ...valueFields },
  handler: async (ctx, args): Promise<Id<"companyValues">> => {
    await requireMember(ctx, args.workspaceId);
    const existing = await ctx.db
      .query("companyValues")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(VALUE_LIMITS.maxValues);
    if (existing.length >= VALUE_LIMITS.maxValues) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `You can have up to ${VALUE_LIMITS.maxValues} values.`,
      });
    }
    return await ctx.db.insert("companyValues", {
      workspaceId: args.workspaceId,
      ...cleanFields(args),
    });
  },
});

export const update = mutation({
  args: { id: v.id("companyValues"), ...valueFields },
  handler: async (ctx, args) => {
    await requireValue(ctx, args.id);
    await ctx.db.patch("companyValues", args.id, cleanFields(args));
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("companyValues") },
  handler: async (ctx, args) => {
    await requireValue(ctx, args.id);
    await ctx.db.delete("companyValues", args.id);
    return null;
  },
});
