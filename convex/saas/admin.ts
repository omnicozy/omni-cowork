import { ConvexError, v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireUser } from "../lib/auth";
import { getBillingRow } from "../lib/billing";
import { cleanText } from "../lib/validation";
import { isPlanId } from "../lib/plans";
import { isPlatformAdminUser, logPlatformAudit, parseEnvAdminEmails, requirePlatformAdmin } from "./auth";
import { adjustCreditWallet, applyOrderDecision, ensureSaasCatalog, getPlatformSettingsOrDefault } from "./engine";
import { saasIntervalValidator, saasSubscriptionStatusValidator } from "./schema";

export const getAdminAccess = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx).catch(() => null);
    if (!user) return { signedIn: false, isAdmin: false, canClaimInitialAdmin: false, email: null };
    const isAdmin = await isPlatformAdminUser(ctx, user);
    const anyAdmins = (await ctx.db.query("saasPlatformAdmins").take(1)).length > 0;
    const hasEnvAdmins = parseEnvAdminEmails().length > 0;
    return {
      signedIn: true,
      isAdmin,
      canClaimInitialAdmin: !isAdmin && !anyAdmins && !hasEnvAdmins && Boolean(user.email),
      email: user.email ?? null,
    };
  },
});

/** Allows bootstrapping the very first Platform Super Admin when none exist yet (never overwrites existing admins). */
export const claimInitialAdmin = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const email = user.email?.trim().toLowerCase();
    if (!email) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Your account needs an email address." });
    }
    const existing = await ctx.db.query("saasPlatformAdmins").take(1);
    if (existing.length > 0 || parseEnvAdminEmails().length > 0) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Platform Super Admin is already configured." });
    }
    const now = new Date().toISOString();
    await ctx.db.insert("saasPlatformAdmins", { email, createdAt: now });
    await ensureSaasCatalog(ctx);
    await logPlatformAudit(ctx, {
      actor: user,
      action: "claim_initial_admin",
      targetType: "platformAdmin",
      targetId: email,
      summary: `Bootstrapped initial Platform Super Admin (${email})`,
    });
    return null;
  },
});

export const ensureCatalogSeeded = mutation({
  args: {},
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    await ensureSaasCatalog(ctx);
    return null;
  },
});

export const getDashboard = query({
  args: {},
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const [workspaces, subscriptions, plans, wallets, orders, auditLogs, settings] = await Promise.all([
      ctx.db.query("workspaces").take(500),
      ctx.db.query("saasSubscriptions").take(500),
      ctx.db.query("saasPlans").collect(),
      ctx.db.query("saasCreditWallets").take(500),
      ctx.db.query("saasOrders").order("desc").take(100),
      ctx.db.query("saasAuditLogs").order("desc").take(20),
      getPlatformSettingsOrDefault(ctx),
    ]);

    const planMap = new Map(plans.map((p) => [p.slug, p]));
    const subMap = new Map(subscriptions.map((s) => [s.workspaceId, s]));

    let mrrCents = 0;
    let activePaidCount = 0;
    let trialingCount = 0;
    const expiringSoon: Array<{
      workspaceId: string;
      workspaceName: string;
      planSlug: string;
      endsAt: string;
    }> = [];

    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const nowMs = Date.now();

    for (const ws of workspaces) {
      const sub = subMap.get(ws._id);
      if (!sub) continue;
      if (sub.status === "trialing") trialingCount++;
      if (sub.status === "active") {
        const plan = planMap.get(sub.planSlug);
        const monthly =
          sub.interval === "yearly"
            ? (plan?.yearlyMonthlyCents ?? plan?.monthlyCents ?? 0)
            : (plan?.monthlyCents ?? 0);
        if (monthly > 0) {
          mrrCents += monthly;
          activePaidCount++;
        }
      }
      const endIso = sub.trialEndsAt ?? sub.currentPeriodEnd;
      if (endIso) {
        const diff = new Date(endIso).getTime() - nowMs;
        if (diff > 0 && diff <= sevenDaysMs) {
          expiringSoon.push({
            workspaceId: ws._id,
            workspaceName: ws.name,
            planSlug: sub.planSlug,
            endsAt: endIso,
          });
        }
      }
    }

    const pendingOrdersRaw = orders.filter((o) => o.status === "pending_review");
    const wsNameMap = new Map(workspaces.map((w) => [w._id, w.name]));
    const pendingOrders = await Promise.all(
      pendingOrdersRaw.map(async (o) => ({
        ...o,
        workspaceName: wsNameMap.get(o.workspaceId) ?? "Unknown Business",
        proofUrl: o.proofStorageId ? await ctx.storage.getUrl(o.proofStorageId) : null,
      })),
    );

    const totalCreditsBalance = wallets.reduce((acc, w) => acc + w.balance, 0);
    const totalCreditsSpent = wallets.reduce((acc, w) => acc + w.lifetimeSpent, 0);

    return {
      kpis: {
        totalBusinesses: workspaces.length,
        activePaidBusinesses: activePaidCount,
        trialingBusinesses: trialingCount,
        mrrCents,
        arrCents: mrrCents * 12,
        pendingApprovals: pendingOrders.length,
        totalCreditsBalance,
        totalCreditsSpent,
      },
      expiringSoon,
      pendingOrders,
      recentAuditLogs: auditLogs,
      settings,
    };
  },
});

export const listCatalog = query({
  args: {},
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const [plans, creditPacks] = await Promise.all([
      ctx.db.query("saasPlans").collect(),
      ctx.db.query("saasCreditPacks").withIndex("by_sort").collect(),
    ]);
    return {
      plans: plans.sort((a, b) => a.sortOrder - b.sortOrder),
      creditPacks: creditPacks.sort((a, b) => a.sortOrder - b.sortOrder),
    };
  },
});

export const upsertPlan = mutation({
  args: {
    planId: v.optional(v.id("saasPlans")),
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
  },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const slug = cleanText(args.slug.toLowerCase(), "Plan slug", { min: 1, max: 40 });
    const name = cleanText(args.name, "Plan name", { min: 1, max: 60 });
    const tagline = cleanText(args.tagline, "Tagline", { min: 1, max: 160 });
    const now = new Date().toISOString();

    const doc = {
      slug,
      name,
      tagline,
      monthlyCents: args.monthlyCents,
      yearlyMonthlyCents: args.yearlyMonthlyCents,
      trialDays: Math.max(0, Math.round(args.trialDays)),
      includedCredits: Math.max(0, Math.round(args.includedCredits)),
      limits: args.limits,
      features: args.features.map((f) => f.trim()).filter(Boolean),
      highlight: args.highlight,
      isActive: args.isActive,
      isPublic: args.isPublic,
      sortOrder: args.sortOrder,
      updatedAt: now,
    };

    let targetId = args.planId;
    if (args.planId) {
      await ctx.db.patch("saasPlans", args.planId, doc);
    } else {
      const dup = await ctx.db
        .query("saasPlans")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (dup) {
        throw new ConvexError({ code: "BAD_REQUEST", message: `Plan slug "${slug}" already exists.` });
      }
      targetId = await ctx.db.insert("saasPlans", doc);
    }

    await logPlatformAudit(ctx, {
      actor,
      action: args.planId ? "update_plan" : "create_plan",
      targetType: "saasPlan",
      targetId: String(targetId),
      summary: `${args.planId ? "Updated" : "Created"} plan "${name}" (${slug})`,
    });
    return targetId;
  },
});

export const deletePlan = mutation({
  args: { planId: v.id("saasPlans") },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const plan = await ctx.db.get("saasPlans", args.planId);
    if (!plan) return null;
    if (plan.slug === "free") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "The Free base plan cannot be deleted." });
    }
    await ctx.db.delete("saasPlans", args.planId);
    await logPlatformAudit(ctx, {
      actor,
      action: "delete_plan",
      targetType: "saasPlan",
      targetId: args.planId,
      summary: `Deleted plan "${plan.name}"`,
    });
    return null;
  },
});

export const upsertCreditPack = mutation({
  args: {
    packId: v.optional(v.id("saasCreditPacks")),
    name: v.string(),
    credits: v.number(),
    priceCents: v.number(),
    isActive: v.boolean(),
    isPublic: v.boolean(),
    sortOrder: v.number(),
  },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const name = cleanText(args.name, "Pack name", { min: 1, max: 60 });
    const now = new Date().toISOString();
    const doc = {
      name,
      credits: Math.max(1, Math.round(args.credits)),
      priceCents: Math.max(1, Math.round(args.priceCents)),
      isActive: args.isActive,
      isPublic: args.isPublic,
      sortOrder: args.sortOrder,
      updatedAt: now,
    };
    let targetId = args.packId;
    if (args.packId) {
      await ctx.db.patch("saasCreditPacks", args.packId, doc);
    } else {
      targetId = await ctx.db.insert("saasCreditPacks", doc);
    }
    await logPlatformAudit(ctx, {
      actor,
      action: args.packId ? "update_credit_pack" : "create_credit_pack",
      targetType: "saasCreditPack",
      targetId: String(targetId),
      summary: `${args.packId ? "Updated" : "Created"} credit pack "${name}" (${doc.credits} credits)`,
    });
    return targetId;
  },
});

export const deleteCreditPack = mutation({
  args: { packId: v.id("saasCreditPacks") },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const pack = await ctx.db.get("saasCreditPacks", args.packId);
    if (!pack) return null;
    await ctx.db.delete("saasCreditPacks", args.packId);
    await logPlatformAudit(ctx, {
      actor,
      action: "delete_credit_pack",
      targetType: "saasCreditPack",
      targetId: args.packId,
      summary: `Deleted credit pack "${pack.name}"`,
    });
    return null;
  },
});

export const listBusinesses = query({
  args: {},
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const [workspaces, subscriptions, legacyBillings, wallets, members, agents] = await Promise.all([
      ctx.db.query("workspaces").take(300),
      ctx.db.query("saasSubscriptions").take(300),
      ctx.db.query("workspaceBilling").take(300),
      ctx.db.query("saasCreditWallets").take(300),
      ctx.db.query("workspaceMembers").take(1000),
      ctx.db.query("agents").take(1000),
    ]);

    const subMap = new Map(subscriptions.map((s) => [s.workspaceId, s]));
    const legacyMap = new Map(legacyBillings.map((b) => [b.workspaceId, b]));
    const walletMap = new Map(wallets.map((w) => [w.workspaceId, w]));

    const ownerIds = new Set<string>();
    const memberCount = new Map<string, number>();
    const ownerMap = new Map<string, string>();
    for (const m of members) {
      memberCount.set(m.workspaceId, (memberCount.get(m.workspaceId) ?? 0) + 1);
      if (m.role === "owner") {
        ownerMap.set(m.workspaceId, m.userId);
        ownerIds.add(m.userId);
      }
    }
    const agentCount = new Map<string, number>();
    for (const a of agents) {
      agentCount.set(a.workspaceId, (agentCount.get(a.workspaceId) ?? 0) + 1);
    }

    const users = await Promise.all(
      [...ownerIds].map((id) => ctx.db.get("users", id as never)),
    );
    const userMap = new Map(
      users.filter((u): u is NonNullable<typeof u> => u !== null).map((u) => [u._id, u]),
    );

    return workspaces.map((ws) => {
      const sub = subMap.get(ws._id);
      const legacy = legacyMap.get(ws._id);
      const wallet = walletMap.get(ws._id);
      const ownerId = ownerMap.get(ws._id);
      const owner = ownerId ? userMap.get(ownerId as never) : undefined;
      return {
        workspaceId: ws._id,
        name: ws.name,
        createdAt: ws._creationTime,
        ownerName: owner?.name ?? owner?.email ?? "Owner",
        ownerEmail: owner?.email ?? "",
        planSlug: sub?.planSlug ?? legacy?.plan ?? "free",
        interval: sub?.interval ?? legacy?.interval ?? "monthly",
        status: sub?.status ?? "active",
        trialEndsAt: sub?.trialEndsAt,
        currentPeriodEnd: sub?.currentPeriodEnd,
        creditBalance: wallet?.balance ?? 0,
        memberCount: memberCount.get(ws._id) ?? 0,
        agentCount: agentCount.get(ws._id) ?? 0,
      };
    });
  },
});

export const overrideBusinessSubscription = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    planSlug: v.string(),
    interval: saasIntervalValidator,
    status: saasSubscriptionStatusValidator,
    trialDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const ws = await ctx.db.get("workspaces", args.workspaceId);
    if (!ws) throw new ConvexError({ code: "NOT_FOUND", message: "Business not found." });

    const now = new Date();
    const nowIso = now.toISOString();
    const trialEndsAt =
      args.status === "trialing" && args.trialDays
        ? new Date(now.getTime() + args.trialDays * 86_400_000).toISOString()
        : undefined;
    const periodMs = args.interval === "yearly" ? 365 * 86_400_000 : 30 * 86_400_000;
    const currentPeriodEnd = new Date(now.getTime() + periodMs).toISOString();

    const existing = await ctx.db
      .query("saasSubscriptions")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();

    const fields = {
      planSlug: args.planSlug,
      interval: args.interval,
      status: args.status,
      source: "admin" as const,
      currentPeriodStart: nowIso,
      currentPeriodEnd,
      trialEndsAt,
      updatedAt: nowIso,
    };
    if (existing) await ctx.db.patch("saasSubscriptions", existing._id, fields);
    else await ctx.db.insert("saasSubscriptions", { workspaceId: args.workspaceId, ...fields });

    // Sync legacy workspaceBilling so GrowthAgents' existing quota checks stay in lockstep.
    if (isPlanId(args.planSlug)) {
      const legacy = await getBillingRow(ctx, args.workspaceId);
      const legacyFields = {
        plan: args.planSlug,
        interval: args.interval,
        cancelAtPeriodEnd: false,
        source: "admin" as const,
        updatedAt: nowIso,
      };
      if (legacy) await ctx.db.patch("workspaceBilling", legacy._id, legacyFields);
      else await ctx.db.insert("workspaceBilling", { workspaceId: args.workspaceId, ...legacyFields });
    }

    await logPlatformAudit(ctx, {
      actor,
      action: "override_subscription",
      targetType: "workspace",
      targetId: args.workspaceId,
      summary: `Set "${ws.name}" to ${args.planSlug} (${args.status}, ${args.interval})`,
    });
    return null;
  },
});

export const adjustBusinessCredits = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    delta: v.number(),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const ws = await ctx.db.get("workspaces", args.workspaceId);
    if (!ws) throw new ConvexError({ code: "NOT_FOUND", message: "Business not found." });
    const note = cleanText(args.note, "Adjustment note", { min: 1, max: 200 });
    const res = await adjustCreditWallet(ctx, {
      workspaceId: args.workspaceId,
      delta: Math.round(args.delta),
      reason: "admin_adjustment",
      description: note,
      actorUserId: actor._id,
    });
    await logPlatformAudit(ctx, {
      actor,
      action: "adjust_credits",
      targetType: "workspace",
      targetId: args.workspaceId,
      summary: `Adjusted credits for "${ws.name}" by ${args.delta >= 0 ? "+" : ""}${Math.round(args.delta)} (${note})`,
    });
    return res;
  },
});

export const startSupportView = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const ws = await ctx.db.get("workspaces", args.workspaceId);
    if (!ws) throw new ConvexError({ code: "NOT_FOUND", message: "Business not found." });
    await logPlatformAudit(ctx, {
      actor,
      action: "support_view",
      targetType: "workspace",
      targetId: args.workspaceId,
      summary: `Opened Support View for "${ws.name}"`,
    });
    return { workspaceId: ws._id, name: ws.name };
  },
});

export const listOrders = query({
  args: {},
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    const [orders, workspaces] = await Promise.all([
      ctx.db.query("saasOrders").order("desc").take(200),
      ctx.db.query("workspaces").take(300),
    ]);
    const wsMap = new Map(workspaces.map((w) => [w._id, w.name]));
    return await Promise.all(
      orders.map(async (o) => ({
        ...o,
        workspaceName: wsMap.get(o.workspaceId) ?? "Unknown Business",
        proofUrl: o.proofStorageId ? await ctx.storage.getUrl(o.proofStorageId) : null,
      })),
    );
  },
});

/** Approves or rejects a customer order (Manual Transfer or Gateway), activating plan/credits atomically. */
export const reviewOrder = mutation({
  args: {
    orderId: v.id("saasOrders"),
    decision: v.union(v.literal("approved"), v.literal("rejected")),
    reviewNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const order = await ctx.db.get("saasOrders", args.orderId);
    if (!order) throw new ConvexError({ code: "NOT_FOUND", message: "Order not found." });
    if (order.status === "approved" || order.status === "rejected") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Order has already been reviewed." });
    }

    const reviewNote = args.reviewNote?.trim()
      ? cleanText(args.reviewNote, "Review note", { min: 1, max: 300 })
      : undefined;

    await applyOrderDecision(ctx, {
      order,
      decision: args.decision,
      actorUserId: actor._id,
      reviewNote,
    });

    await logPlatformAudit(ctx, {
      actor,
      action: args.decision === "approved" ? "approve_order" : "reject_order",
      targetType: "saasOrder",
      targetId: order._id,
      summary: `${args.decision === "approved" ? "Approved" : "Rejected"} ${order.kind} order (${order._id})`,
    });
    return null;
  },
});

export const getSettings = query({
  args: {},
  handler: async (ctx) => {
    await requirePlatformAdmin(ctx);
    return await getPlatformSettingsOrDefault(ctx);
  },
});

export const updateSettings = mutation({
  args: {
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
  },
  handler: async (ctx, args) => {
    const actor = await requirePlatformAdmin(ctx);
    const now = new Date().toISOString();
    const doc = {
      key: "default" as const,
      brandName: cleanText(args.brandName, "Brand name", { min: 1, max: 60 }),
      currency: cleanText(args.currency.toUpperCase(), "Currency", { min: 3, max: 6 }),
      currencySymbol: cleanText(args.currencySymbol, "Currency symbol", { min: 1, max: 5 }),
      defaultTrialDays: Math.max(0, Math.round(args.defaultTrialDays)),
      gracePeriodDays: Math.max(0, Math.round(args.gracePeriodDays)),
      bankAccounts: args.bankAccounts.map((b) => ({
        bankName: cleanText(b.bankName, "Bank name", { min: 1, max: 60 }),
        accountNumber: cleanText(b.accountNumber, "Account number", { min: 1, max: 40 }),
        accountHolder: cleanText(b.accountHolder, "Account holder", { min: 1, max: 80 }),
      })),
      updatedAt: now,
    };
    const existing = await ctx.db
      .query("saasPlatformSettings")
      .withIndex("by_key", (q) => q.eq("key", "default"))
      .unique();
    if (existing) await ctx.db.patch("saasPlatformSettings", existing._id, doc);
    else await ctx.db.insert("saasPlatformSettings", doc);

    await logPlatformAudit(ctx, {
      actor,
      action: "update_platform_settings",
      targetType: "saasPlatformSettings",
      targetId: "default",
      summary: `Updated platform settings (${doc.brandName}, ${doc.currency})`,
    });
    return null;
  },
});
