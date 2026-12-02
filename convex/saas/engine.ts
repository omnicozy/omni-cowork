import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getBillingRow } from "../lib/billing";
import { isPlanId, PLANS, type PlanId } from "../lib/plans";

export const DEFAULT_SAAS_PLANS = [
  {
    slug: "free",
    name: PLANS.free.name,
    tagline: PLANS.free.tagline,
    monthlyCents: PLANS.free.monthlyCents,
    yearlyMonthlyCents: PLANS.free.yearlyMonthlyCents,
    trialDays: 0,
    includedCredits: 100,
    limits: { ...PLANS.free.limits, storageMb: 250 },
    features: PLANS.free.features,
    highlight: false,
    isActive: true,
    isPublic: true,
    sortOrder: 1,
  },
  {
    slug: "pro",
    name: PLANS.pro.name,
    tagline: PLANS.pro.tagline,
    monthlyCents: PLANS.pro.monthlyCents,
    yearlyMonthlyCents: PLANS.pro.yearlyMonthlyCents,
    trialDays: 14,
    includedCredits: 2000,
    limits: { ...PLANS.pro.limits, storageMb: 5120 },
    features: PLANS.pro.features,
    highlight: true,
    isActive: true,
    isPublic: true,
    sortOrder: 2,
  },
  {
    slug: "team",
    name: PLANS.team.name,
    tagline: PLANS.team.tagline,
    monthlyCents: PLANS.team.monthlyCents,
    yearlyMonthlyCents: PLANS.team.yearlyMonthlyCents,
    trialDays: 14,
    includedCredits: 15000,
    limits: { ...PLANS.team.limits, storageMb: 20480 },
    features: PLANS.team.features,
    highlight: false,
    isActive: true,
    isPublic: true,
    sortOrder: 3,
  },
  {
    slug: "enterprise",
    name: PLANS.enterprise.name,
    tagline: PLANS.enterprise.tagline,
    monthlyCents: null,
    yearlyMonthlyCents: null,
    trialDays: 30,
    includedCredits: 50000,
    limits: { ...PLANS.enterprise.limits, storageMb: 102400 },
    features: PLANS.enterprise.features,
    highlight: false,
    isActive: true,
    isPublic: true,
    sortOrder: 4,
  },
] as const;

export const DEFAULT_CREDIT_PACKS = [
  { name: "Starter Top-Up", credits: 1000, priceCents: 900, sortOrder: 1 },
  { name: "Growth Top-Up", credits: 5000, priceCents: 3900, sortOrder: 2 },
  { name: "Scale Top-Up", credits: 15000, priceCents: 9900, sortOrder: 3 },
] as const;

/** Idempotently seeds default plans, credit packs, and platform settings on first run. */
export async function ensureSaasCatalog(ctx: MutationCtx) {
  const now = new Date().toISOString();
  const existingPlans = await ctx.db.query("saasPlans").take(1);
  if (existingPlans.length === 0) {
    for (const plan of DEFAULT_SAAS_PLANS) {
      await ctx.db.insert("saasPlans", { ...plan, features: [...plan.features], updatedAt: now });
    }
  }
  const existingPacks = await ctx.db.query("saasCreditPacks").take(1);
  if (existingPacks.length === 0) {
    for (const pack of DEFAULT_CREDIT_PACKS) {
      await ctx.db.insert("saasCreditPacks", {
        ...pack,
        isActive: true,
        isPublic: true,
        updatedAt: now,
      });
    }
  }
  const existingSettings = await ctx.db
    .query("saasPlatformSettings")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  if (!existingSettings) {
    await ctx.db.insert("saasPlatformSettings", {
      key: "default",
      brandName: "GrowthAgents",
      currency: "USD",
      currencySymbol: "$",
      defaultTrialDays: 14,
      gracePeriodDays: 3,
      bankAccounts: [],
      updatedAt: now,
    });
  }
}

export async function getPlatformSettingsOrDefault(ctx: QueryCtx) {
  const row = await ctx.db
    .query("saasPlatformSettings")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  return (
    row ?? {
      key: "default" as const,
      brandName: "GrowthAgents",
      currency: "USD",
      currencySymbol: "$",
      defaultTrialDays: 14,
      gracePeriodDays: 3,
      bankAccounts: [],
      updatedAt: new Date(0).toISOString(),
    }
  );
}

export async function getOrCreateCreditWallet(ctx: MutationCtx, workspaceId: Id<"workspaces">) {
  const existing = await ctx.db
    .query("saasCreditWallets")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .unique();
  if (existing) return existing;

  const sub = await ctx.db
    .query("saasSubscriptions")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .unique();
  const legacyBilling = sub ? null : await getBillingRow(ctx, workspaceId);
  const planSlug = sub?.planSlug ?? legacyBilling?.plan ?? "free";
  const planRow = await ctx.db
    .query("saasPlans")
    .withIndex("by_slug", (q) => q.eq("slug", planSlug))
    .unique();
  const allowance =
    planRow?.includedCredits ??
    (planSlug in PLANS ? PLANS[planSlug as PlanId].limits.messagesPerMonth ?? 100 : 100);

  const now = new Date().toISOString();
  const walletId = await ctx.db.insert("saasCreditWallets", {
    workspaceId,
    balance: allowance,
    monthlyAllowance: allowance,
    lifetimePurchased: 0,
    lifetimeSpent: 0,
    updatedAt: now,
  });
  await ctx.db.insert("saasCreditLedger", {
    workspaceId,
    delta: allowance,
    balanceAfter: allowance,
    reason: "monthly_grant",
    description: `Initial ${planRow?.name ?? planSlug} credit allowance`,
    createdAt: now,
  });
  return (await ctx.db.get("saasCreditWallets", walletId))!;
}

/** Atomically credits or debits a Business's Universal Credit Wallet and appends a ledger record. */
export async function adjustCreditWallet(
  ctx: MutationCtx,
  args: {
    workspaceId: Id<"workspaces">;
    delta: number;
    reason: "monthly_grant" | "topup_order" | "ai_usage" | "admin_adjustment";
    description: string;
    actorUserId?: Id<"users">;
    orderId?: Id<"saasOrders">;
    monthlyAllowance?: number;
  },
): Promise<{ balance: number }> {
  const wallet = await getOrCreateCreditWallet(ctx, args.workspaceId);
  const nextBalance = wallet.balance + args.delta;
  if (nextBalance < 0) {
    throw new ConvexError({
      code: "RESOURCE_EXHAUSTED",
      message: "AI credits exhausted. Top up credits or upgrade your plan to continue.",
    });
  }
  const now = new Date().toISOString();
  await ctx.db.patch("saasCreditWallets", wallet._id, {
    balance: nextBalance,
    monthlyAllowance: args.monthlyAllowance ?? wallet.monthlyAllowance,
    lifetimePurchased:
      args.reason === "topup_order" && args.delta > 0
        ? wallet.lifetimePurchased + args.delta
        : wallet.lifetimePurchased,
    lifetimeSpent:
      args.reason === "ai_usage" && args.delta < 0
        ? wallet.lifetimeSpent + Math.abs(args.delta)
        : wallet.lifetimeSpent,
    updatedAt: now,
  });
  await ctx.db.insert("saasCreditLedger", {
    workspaceId: args.workspaceId,
    delta: args.delta,
    balanceAfter: nextBalance,
    reason: args.reason,
    description: args.description,
    actorUserId: args.actorUserId,
    orderId: args.orderId,
    createdAt: now,
  });
  return { balance: nextBalance };
}

/** Atomically applies an approved or rejected decision to a SaaS order (plan activation or credit top-up). */
export async function applyOrderDecision(
  ctx: MutationCtx,
  args: {
    order: Doc<"saasOrders">;
    decision: "approved" | "rejected";
    actorUserId?: Id<"users">;
    reviewNote?: string;
  },
) {
  const { order } = args;
  const now = new Date();
  const nowIso = now.toISOString();

  await ctx.db.patch("saasOrders", order._id, {
    status: args.decision,
    reviewNote: args.reviewNote,
    reviewedBy: args.actorUserId,
    reviewedAt: nowIso,
    updatedAt: nowIso,
  });

  if (args.decision !== "approved") return;

  if (order.kind === "plan" && order.planSlug) {
    const plan = await ctx.db
      .query("saasPlans")
      .withIndex("by_slug", (q) => q.eq("slug", order.planSlug!))
      .unique();
    const interval = order.interval ?? "monthly";
    const periodMs = interval === "yearly" ? 365 * 86_400_000 : 30 * 86_400_000;
    const currentPeriodEnd = new Date(now.getTime() + periodMs).toISOString();

    const existingSub = await ctx.db
      .query("saasSubscriptions")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", order.workspaceId))
      .unique();
    const subFields = {
      planSlug: order.planSlug,
      interval,
      status: "active" as const,
      source: "order" as const,
      currentPeriodStart: nowIso,
      currentPeriodEnd,
      trialEndsAt: undefined,
      updatedAt: nowIso,
    };
    if (existingSub) await ctx.db.patch("saasSubscriptions", existingSub._id, subFields);
    else await ctx.db.insert("saasSubscriptions", { workspaceId: order.workspaceId, ...subFields });

    if (isPlanId(order.planSlug)) {
      const legacy = await getBillingRow(ctx, order.workspaceId);
      const legacyFields = {
        plan: order.planSlug,
        interval,
        cancelAtPeriodEnd: false,
        source: "admin" as const,
        updatedAt: nowIso,
      };
      if (legacy) await ctx.db.patch("workspaceBilling", legacy._id, legacyFields);
      else await ctx.db.insert("workspaceBilling", { workspaceId: order.workspaceId, ...legacyFields });
    }

    if (plan && plan.includedCredits > 0) {
      await adjustCreditWallet(ctx, {
        workspaceId: order.workspaceId,
        delta: plan.includedCredits,
        reason: "monthly_grant",
        description: `${plan.name} plan activated (${interval})`,
        actorUserId: args.actorUserId,
        orderId: order._id,
        monthlyAllowance: plan.includedCredits,
      });
    }
  } else if (order.kind === "credit_pack" && order.creditsAmount) {
    await adjustCreditWallet(ctx, {
      workspaceId: order.workspaceId,
      delta: order.creditsAmount,
      reason: "topup_order",
      description: `Credit top-up approved (+${order.creditsAmount.toLocaleString()} credits)`,
      actorUserId: args.actorUserId,
      orderId: order._id,
    });
  }
}
