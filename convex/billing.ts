import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireOwner, requireMember, requireUser } from "./lib/auth";
import { cleanText } from "./lib/validation";
import { getBillingRow, getMessagesUsed } from "./lib/billing";
import { isSystemAgent } from "./lib/chief_of_staff";
import { limitMessage, PLANS, type LimitKey } from "./lib/plans";
import { intervalValidator, planIdValidator } from "./schema/billing";

const COUNT_CAP = 500;

/** Current plan, limits and usage for a workspace. Visible to every member so they see upgrade prompts. */
export const get = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const row = await getBillingRow(ctx, args.workspaceId);
    const plan = row?.plan ?? "free";
    const [agents, members, docs, messages] = await Promise.all([
      ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(COUNT_CAP),
      ctx.db
        .query("workspaceMembers")
        .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", args.workspaceId))
        .take(COUNT_CAP),
      ctx.db.query("knowledgeDocs").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(COUNT_CAP),
      getMessagesUsed(ctx, args.workspaceId),
    ]);
    return {
      plan,
      interval: row?.interval ?? "monthly",
      cancelAtPeriodEnd: row?.cancelAtPeriodEnd ?? false,
      source: row?.source ?? "self",
      role: membership.role,
      usage: {
        agents: agents.filter((a) => !isSystemAgent(a)).length,
        members: members.length,
        knowledgeDocs: docs.length,
        messagesPerMonth: messages,
      } satisfies Record<LimitKey, number>,
    };
  },
});

/**
 * Switches a workspace back to the Free plan (downgrade).
 * Paid plan upgrades must go through a verified SaaS payment order (`saas/orders.ts`).
 */
export const changePlan = mutation({
  args: { workspaceId: v.id("workspaces"), plan: planIdValidator, interval: intervalValidator },
  handler: async (ctx, args) => {
    await requireOwner(ctx, args.workspaceId);
    if (args.plan === "enterprise") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Enterprise plans are set up with our sales team" });
    }
    if (args.plan !== "free") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Paid plan upgrades require a verified payment order in Billing & Plan.",
      });
    }
    const [agents, members, docs] = await Promise.all([
      ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(COUNT_CAP),
      ctx.db
        .query("workspaceMembers")
        .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", args.workspaceId))
        .take(COUNT_CAP),
      ctx.db.query("knowledgeDocs").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(COUNT_CAP),
    ]);
    const counts: Record<"agents" | "members" | "knowledgeDocs", number> = {
      agents: agents.filter((a) => !isSystemAgent(a)).length,
      members: members.length,
      knowledgeDocs: docs.length,
    };
    for (const key of ["agents", "members", "knowledgeDocs"] as const) {
      const limit = PLANS[args.plan].limits[key];
      if (limit !== null && counts[key] > limit) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: `You have ${counts[key]} ${key === "knowledgeDocs" ? "documents" : key}. ${limitMessage(args.plan, key)} Remove some first.`,
        });
      }
    }
    const existing = await getBillingRow(ctx, args.workspaceId);
    const fields = {
      plan: args.plan,
      interval: args.interval,
      cancelAtPeriodEnd: false,
      source: "self" as const,
      updatedAt: new Date().toISOString(),
    };
    if (existing) await ctx.db.patch("workspaceBilling", existing._id, fields);
    else await ctx.db.insert("workspaceBilling", { workspaceId: args.workspaceId, ...fields });
    return null;
  },
});

export const setCancel = mutation({
  args: { workspaceId: v.id("workspaces"), cancel: v.boolean() },
  handler: async (ctx, args) => {
    await requireOwner(ctx, args.workspaceId);
    const existing = await getBillingRow(ctx, args.workspaceId);
    if (!existing || existing.plan === "free") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "There is no paid plan to cancel" });
    }
    await ctx.db.patch("workspaceBilling", existing._id, {
      cancelAtPeriodEnd: args.cancel,
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const requestEnterprise = mutation({
  args: {
    name: v.string(),
    email: v.string(),
    company: v.string(),
    teamSize: v.string(),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const email = cleanText(args.email, "Email", { min: 3, max: 200 });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Enter a valid email address" });
    }
    const recent = await ctx.db
      .query("salesLeads")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(5);
    if (recent.length >= 5) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "We already have your requests. We will be in touch." });
    }
    await ctx.db.insert("salesLeads", {
      userId: user._id,
      name: cleanText(args.name, "Name", { min: 1, max: 100 }),
      email,
      company: cleanText(args.company, "Company", { min: 1, max: 100 }),
      teamSize: cleanText(args.teamSize, "Team size", { min: 1, max: 40 }),
      message: cleanText(args.message, "Message", { max: 2000 }),
    });
    return null;
  },
});
