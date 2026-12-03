import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { requireMember, requireOwner } from "../lib/auth";
import { getBillingRow } from "../lib/billing";
import { cleanText } from "../lib/validation";
import { saasIntervalValidator } from "./schema";
import {
  applyOrderDecision,
  DEFAULT_CREDIT_PACKS,
  DEFAULT_SAAS_PLANS,
  getOrCreateCreditWallet,
  getPlatformSettingsOrDefault,
} from "./engine";
import { detectGatewayProvider } from "./secrets";

async function resolveGatewayMode(ctx: QueryCtx): Promise<"none" | "sandbox" | "stripe" | "midtrans"> {
  const envVal = process.env.PAYMENT_SECRET_KEY?.trim();
  if (envVal) return detectGatewayProvider(envVal);
  const row = await ctx.db
    .query("saasPlatformSecrets")
    .withIndex("by_key", (q) => q.eq("key", "PAYMENT_SECRET_KEY"))
    .unique();
  return detectGatewayProvider(row?.value);
}

/** Customer-facing SaaS billing overview: active plan, Universal Credit Wallet, catalog, bank info, and orders. */
export const getCustomerOverview = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const [sub, legacyBilling, wallet, ledger, plans, packs, orders, settings, gatewayMode] = await Promise.all([
      ctx.db
        .query("saasSubscriptions")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .unique(),
      getBillingRow(ctx, args.workspaceId),
      ctx.db
        .query("saasCreditWallets")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .unique(),
      ctx.db
        .query("saasCreditLedger")
        .withIndex("by_workspace_and_created", (q) => q.eq("workspaceId", args.workspaceId))
        .order("desc")
        .take(25),
      ctx.db.query("saasPlans").collect(),
      ctx.db.query("saasCreditPacks").withIndex("by_sort").collect(),
      ctx.db
        .query("saasOrders")
        .withIndex("by_workspace_and_created", (q) => q.eq("workspaceId", args.workspaceId))
        .order("desc")
        .take(20),
      getPlatformSettingsOrDefault(ctx),
      resolveGatewayMode(ctx),
    ]);

    const activePlanSlug = sub?.planSlug ?? legacyBilling?.plan ?? "free";
    const resolvedPlans =
      plans.length > 0
        ? plans
            .filter((p) => p.isActive && p.isPublic)
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : DEFAULT_SAAS_PLANS.map((p, idx) => ({
            ...p,
            _id: `seed-plan-${idx}`,
            features: [...p.features],
            updatedAt: new Date(0).toISOString(),
          }));

    const resolvedPacks =
      packs.length > 0
        ? packs.filter((p) => p.isActive && p.isPublic).sort((a, b) => a.sortOrder - b.sortOrder)
        : DEFAULT_CREDIT_PACKS.map((p, idx) => ({
            ...p,
            _id: `seed-pack-${idx}`,
            isActive: true,
            isPublic: true,
            updatedAt: new Date(0).toISOString(),
          }));

    const ordersWithProof = await Promise.all(
      orders.map(async (o) => ({
        ...o,
        proofUrl: o.proofStorageId ? await ctx.storage.getUrl(o.proofStorageId) : null,
      })),
    );

    return {
      planSlug: activePlanSlug,
      subscription: sub,
      wallet: wallet ?? {
        balance: resolvedPlans.find((p) => p.slug === activePlanSlug)?.includedCredits ?? 100,
        monthlyAllowance: resolvedPlans.find((p) => p.slug === activePlanSlug)?.includedCredits ?? 100,
        lifetimePurchased: 0,
        lifetimeSpent: 0,
      },
      ledger,
      plans: resolvedPlans,
      creditPacks: resolvedPacks,
      orders: ordersWithProof,
      gatewayMode,
      settings: {
        brandName: settings.brandName,
        currency: settings.currency,
        currencySymbol: settings.currencySymbol,
        bankAccounts: settings.bankAccounts,
      },
    };
  },
});

export const generateProofUploadUrl = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireOwner(ctx, args.workspaceId);
    return await ctx.storage.generateUploadUrl();
  },
});

async function insertOrderRecord(
  ctx: MutationCtx,
  args: {
    workspaceId: Id<"workspaces">;
    userId: Id<"users">;
    kind: "plan" | "credit_pack";
    planSlug?: string;
    interval?: "monthly" | "yearly";
    creditPackId?: Id<"saasCreditPacks">;
    paymentMethod: "manual_transfer" | "gateway";
  },
) {
  await getOrCreateCreditWallet(ctx, args.workspaceId);
  const settings = await getPlatformSettingsOrDefault(ctx);
  const now = new Date().toISOString();

  let amountCents: number;
  let creditsAmount: number | undefined;
  let planSlug = args.planSlug;
  let interval = args.interval;
  let description: string;

  if (args.kind === "plan") {
    if (!planSlug) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Choose a plan first." });
    }
    const plan = await ctx.db
      .query("saasPlans")
      .withIndex("by_slug", (q) => q.eq("slug", planSlug!))
      .unique();
    if (!plan || !plan.isActive) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Selected plan is unavailable." });
    }
    if (plan.monthlyCents === null) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Enterprise plans require custom sales onboarding." });
    }
    interval = interval ?? "monthly";
    const unitCents = interval === "yearly" ? (plan.yearlyMonthlyCents ?? plan.monthlyCents) : plan.monthlyCents;
    amountCents = interval === "yearly" ? unitCents * 12 : unitCents;
    if (amountCents <= 0) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Free plan does not require a paid order." });
    }
    description = `${plan.name} Plan (${interval})`;
  } else {
    if (!args.creditPackId) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Choose a credit pack first." });
    }
    const pack = await ctx.db.get("saasCreditPacks", args.creditPackId);
    if (!pack || !pack.isActive) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Credit pack is unavailable." });
    }
    amountCents = pack.priceCents;
    creditsAmount = pack.credits;
    planSlug = undefined;
    interval = undefined;
    description = `${pack.name} (+${pack.credits.toLocaleString()} credits)`;
  }

  const orderId = await ctx.db.insert("saasOrders", {
    workspaceId: args.workspaceId,
    userId: args.userId,
    kind: args.kind,
    planSlug,
    interval,
    creditPackId: args.creditPackId,
    creditsAmount,
    amountCents,
    currency: settings.currency,
    paymentMethod: args.paymentMethod,
    status: "awaiting_payment",
    createdAt: now,
    updatedAt: now,
  });
  return { orderId, amountCents, currency: settings.currency, description };
}

/** Creates a Plan Upgrade or Credit Top-Up order (manual bank transfer or gateway). */
export const createOrder = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    kind: v.union(v.literal("plan"), v.literal("credit_pack")),
    planSlug: v.optional(v.string()),
    interval: v.optional(saasIntervalValidator),
    creditPackId: v.optional(v.id("saasCreditPacks")),
    paymentMethod: v.union(v.literal("manual_transfer"), v.literal("gateway")),
  },
  handler: async (ctx, args) => {
    const { user } = await requireOwner(ctx, args.workspaceId);
    const { orderId } = await insertOrderRecord(ctx, { ...args, userId: user._id });
    return orderId;
  },
});

/** Internal helper for the online checkout action to create a gateway order. */
export const createGatewayOrder = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    kind: v.union(v.literal("plan"), v.literal("credit_pack")),
    planSlug: v.optional(v.string()),
    interval: v.optional(saasIntervalValidator),
    creditPackId: v.optional(v.id("saasCreditPacks")),
  },
  handler: async (ctx, args) => {
    const { user } = await requireOwner(ctx, args.workspaceId);
    const result = await insertOrderRecord(ctx, {
      ...args,
      userId: user._id,
      paymentMethod: "gateway",
    });
    return {
      ...result,
      customerEmail: user.email ?? undefined,
      customerName: user.name ?? undefined,
    };
  },
});

/** Completes a simulated online checkout when PAYMENT_SECRET_KEY is in sandbox mode. */
export const completeSandboxOrder = mutation({
  args: {
    orderId: v.id("saasOrders"),
    outcome: v.union(v.literal("approved"), v.literal("rejected")),
    simulatedMethod: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const order = await ctx.db.get("saasOrders", args.orderId);
    if (!order) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Order not found." });
    }
    const { user } = await requireOwner(ctx, order.workspaceId);
    const mode = await resolveGatewayMode(ctx);
    if (mode !== "sandbox") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Sandbox simulator is only available when PAYMENT_SECRET_KEY is set to a sandbox key.",
      });
    }
    if (order.status !== "awaiting_payment") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Order is already completed." });
    }
    const methodLabel = args.simulatedMethod?.trim()
      ? cleanText(args.simulatedMethod, "Payment method", { min: 1, max: 40 })
      : "Card";
    await applyOrderDecision(ctx, {
      order,
      decision: args.outcome,
      actorUserId: user._id,
      reviewNote:
        args.outcome === "approved"
          ? `Sandbox Simulator (${methodLabel})`
          : `Sandbox Simulator (${methodLabel}) — Payment failed`,
    });
    return null;
  },
});

/** Idempotent webhook fulfillment for Stripe / Midtrans gateway callbacks. */
export const fulfillGatewayOrder = internalMutation({
  args: {
    orderId: v.id("saasOrders"),
    outcome: v.union(v.literal("approved"), v.literal("rejected")),
    reviewNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const order = await ctx.db.get("saasOrders", args.orderId);
    if (!order) return null;
    if (order.status === "approved" || order.status === "rejected") return null;
    await applyOrderDecision(ctx, {
      order,
      decision: args.outcome,
      reviewNote: args.reviewNote,
    });
    return null;
  },
});

/** Customer uploads transfer receipt/proof, moving order to pending_review for Super Admin approval. */
export const submitTransferProof = mutation({
  args: {
    orderId: v.id("saasOrders"),
    proofStorageId: v.id("_storage"),
    proofNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const order = await ctx.db.get("saasOrders", args.orderId);
    if (!order) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Order not found." });
    }
    await requireOwner(ctx, order.workspaceId);
    if (order.status !== "awaiting_payment" && order.status !== "rejected") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Order is already submitted or completed." });
    }
    const proofNote = args.proofNote?.trim()
      ? cleanText(args.proofNote, "Transfer note", { min: 1, max: 300 })
      : undefined;
    await ctx.db.patch("saasOrders", order._id, {
      proofStorageId: args.proofStorageId,
      proofNote,
      status: "pending_review",
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});
