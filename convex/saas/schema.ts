import { defineTable } from "convex/server";
import { v } from "convex/values";

export const saasIntervalValidator = v.union(v.literal("monthly"), v.literal("yearly"));

export const saasSubscriptionStatusValidator = v.union(
  v.literal("trialing"),
  v.literal("active"),
  v.literal("past_due"),
  v.literal("expired"),
  v.literal("canceled"),
);

export const saasOrderStatusValidator = v.union(
  v.literal("awaiting_payment"),
  v.literal("pending_review"),
  v.literal("approved"),
  v.literal("rejected"),
);

export const saasTables = {
  // Database-driven subscription plans (editable from /admin without redeploying).
  saasPlans: defineTable({
    slug: v.string(),
    name: v.string(),
    tagline: v.string(),
    monthlyCents: v.union(v.number(), v.null()),
    yearlyMonthlyCents: v.union(v.number(), v.null()),
    trialDays: v.number(),
    includedCredits: v.number(),
    limits: v.object({
      agents: v.union(v.number(), v.null()),
      members: v.union(v.number(), v.null()),
      messagesPerMonth: v.union(v.number(), v.null()),
      knowledgeDocs: v.union(v.number(), v.null()),
      storageMb: v.union(v.number(), v.null()),
    }),
    features: v.array(v.string()),
    highlight: v.optional(v.boolean()),
    isActive: v.boolean(),
    isPublic: v.boolean(),
    sortOrder: v.number(),
    updatedAt: v.string(),
  }).index("by_slug", ["slug"]),

  // Standalone universal AI credit top-up packs.
  saasCreditPacks: defineTable({
    name: v.string(),
    credits: v.number(),
    priceCents: v.number(),
    isActive: v.boolean(),
    isPublic: v.boolean(),
    sortOrder: v.number(),
    updatedAt: v.string(),
  }).index("by_sort", ["sortOrder"]),

  // Business-bound subscription (subscriptions always bind to workspace/business, never personal user).
  saasSubscriptions: defineTable({
    workspaceId: v.id("workspaces"),
    planSlug: v.string(),
    interval: saasIntervalValidator,
    status: saasSubscriptionStatusValidator,
    source: v.union(v.literal("self"), v.literal("admin"), v.literal("order")),
    currentPeriodStart: v.string(),
    currentPeriodEnd: v.optional(v.string()),
    trialEndsAt: v.optional(v.string()),
    updatedAt: v.string(),
  })
    .index("by_workspace", ["workspaceId"])
    .index("by_status", ["status"]),

  // One universal credit wallet per Business/Workspace.
  saasCreditWallets: defineTable({
    workspaceId: v.id("workspaces"),
    balance: v.number(),
    monthlyAllowance: v.number(),
    lifetimePurchased: v.number(),
    lifetimeSpent: v.number(),
    updatedAt: v.string(),
  }).index("by_workspace", ["workspaceId"]),

  // Immutable credit ledger for full customer & admin visibility.
  saasCreditLedger: defineTable({
    workspaceId: v.id("workspaces"),
    delta: v.number(),
    balanceAfter: v.number(),
    reason: v.union(
      v.literal("monthly_grant"),
      v.literal("topup_order"),
      v.literal("ai_usage"),
      v.literal("admin_adjustment"),
    ),
    description: v.string(),
    actorUserId: v.optional(v.id("users")),
    orderId: v.optional(v.id("saasOrders")),
    createdAt: v.string(),
  }).index("by_workspace_and_created", ["workspaceId", "createdAt"]),

  // Unified orders table for both automated payment gateways and manual bank transfer approvals.
  saasOrders: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    kind: v.union(v.literal("plan"), v.literal("credit_pack")),
    planSlug: v.optional(v.string()),
    interval: v.optional(saasIntervalValidator),
    creditPackId: v.optional(v.id("saasCreditPacks")),
    creditsAmount: v.optional(v.number()),
    amountCents: v.number(),
    currency: v.string(),
    paymentMethod: v.union(v.literal("manual_transfer"), v.literal("gateway")),
    status: saasOrderStatusValidator,
    proofStorageId: v.optional(v.id("_storage")),
    proofNote: v.optional(v.string()),
    reviewNote: v.optional(v.string()),
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_workspace_and_created", ["workspaceId", "createdAt"])
    .index("by_status_and_created", ["status", "createdAt"]),

  // Lean 3-section platform config (Brand/Currency, Bank Accounts, Trial/Grace Rules).
  saasPlatformSettings: defineTable({
    key: v.literal("default"),
    brandName: v.string(),
    currency: v.string(),
    currencySymbol: v.string(),
    defaultTrialDays: v.number(),
    gracePeriodDays: v.number(),
    bankAccounts: v.array(
      v.object({
        bankName: v.string(),
        accountNumber: v.string(),
        accountHolder: v.string(),
      }),
    ),
    updatedAt: v.string(),
  }).index("by_key", ["key"]),

  // Platform Super Admins (supplemented by PLATFORM_ADMIN_EMAILS env var).
  saasPlatformAdmins: defineTable({
    email: v.string(),
    addedBy: v.optional(v.id("users")),
    createdAt: v.string(),
  }).index("by_email", ["email"]),

  // Decision lineage & admin audit log.
  saasAuditLogs: defineTable({
    actorUserId: v.id("users"),
    actorEmail: v.string(),
    action: v.string(),
    targetType: v.string(),
    targetId: v.string(),
    summary: v.string(),
    createdAt: v.string(),
  }).index("by_created", ["createdAt"]),

  // Write-only backend secret vault for no-terminal "Setup Once & Forget" integration keys.
  // Never exposed to clients; only masked hints are returned to Platform Super Admins.
  saasPlatformSecrets: defineTable({
    key: v.string(),
    value: v.string(),
    maskedHint: v.string(),
    updatedBy: v.id("users"),
    updatedAt: v.string(),
  }).index("by_key", ["key"]),
};
