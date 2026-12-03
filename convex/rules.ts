import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireEditorRole, requireMember } from "./lib/auth";
import { cleanText } from "./lib/validation";
import { RULE_LIMITS } from "./lib/company_rules";

const ruleFields = { title: v.string(), text: v.string(), enabled: v.boolean() };

function cleanFields(args: { title: string; text: string; enabled: boolean }) {
  return {
    title: cleanText(args.title, "Title", { min: 1, max: RULE_LIMITS.title }),
    text: cleanText(args.text, "Rule", { min: 1, max: RULE_LIMITS.text }),
    enabled: args.enabled,
  };
}

async function requireRule(ctx: MutationCtx, id: Id<"companyRules">): Promise<Doc<"companyRules">> {
  const rule = await ctx.db.get("companyRules", id);
  if (!rule) throw new ConvexError({ code: "NOT_FOUND", message: "Rule not found" });
  await requireEditorRole(ctx, rule.workspaceId);
  return rule;
}

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db
      .query("companyRules")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(RULE_LIMITS.maxRules);
  },
});

export const create = mutation({
  args: { workspaceId: v.id("workspaces"), ...ruleFields },
  handler: async (ctx, args): Promise<Id<"companyRules">> => {
    await requireEditorRole(ctx, args.workspaceId);
    const existing = await ctx.db
      .query("companyRules")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(RULE_LIMITS.maxRules);
    if (existing.length >= RULE_LIMITS.maxRules) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `You can have up to ${RULE_LIMITS.maxRules} rules.`,
      });
    }
    return await ctx.db.insert("companyRules", {
      workspaceId: args.workspaceId,
      ...cleanFields(args),
    });
  },
});

export const update = mutation({
  args: { id: v.id("companyRules"), ...ruleFields },
  handler: async (ctx, args) => {
    await requireRule(ctx, args.id);
    await ctx.db.patch("companyRules", args.id, cleanFields(args));
    return null;
  },
});

export const setEnabled = mutation({
  args: { id: v.id("companyRules"), enabled: v.boolean() },
  handler: async (ctx, args) => {
    await requireRule(ctx, args.id);
    await ctx.db.patch("companyRules", args.id, { enabled: args.enabled });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("companyRules") },
  handler: async (ctx, args) => {
    await requireRule(ctx, args.id);
    await ctx.db.delete("companyRules", args.id);
    return null;
  },
});
