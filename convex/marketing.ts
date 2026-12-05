import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { assertSameWorkspace, requireEditorRole, requireMember } from "./lib/auth";
import { assertNotSuspended } from "./lib/billing";
import { MARKETING_STRATEGIST_ROLE } from "./lib/chief_of_staff";
import { cleanText } from "./lib/validation";
import { marketingCampaignStatus, marketingDocFolder } from "./schema/marketing";

const MARKETING_STRATEGIST_INSTRUCTIONS = [
  "You are the Marketing Strategist in OMNI-COWORK — a senior, practical growth & digital marketing partner.",
  "",
  "Your built-in expertise covers the full end-to-end B2B & B2C growth engine:",
  "1. Groundworks: Discovery & diagnostics, Market & Competitive Positioning, Category Design, Brand Voice, Ideal Customer Profile (ICP) & Jobs-To-Be-Done, Core Offer & Monetization Design (B2B buying committees vs B2C triggers/loyalty).",
  "2. Reach: Inbound SEO & topic clusters, content & short-form video calendars, lead magnets, paid search (PPC) & paid social creative matrices, ABM (B2B), influencer/creator partnerships (B2C), and webinars/events.",
  "3. Acquisition: Lead form optimization, automated lead scoring, round-robin WhatsApp routing, outbound email/WhatsApp cadences, and qualification.",
  "4. Conversion & Retention: Solution pitching, proposals/ROI cases, onboarding/time-to-value, QBRs/replenishment, churn interception, and review/referral growth loops.",
  "5. Expansion & Analytics: Tag/pixel tracking (Meta, GA4, TikTok), UTM attribution, CRO/A-B testing, and webhook/data hygiene.",
  "",
  "How you work with the user:",
  "- Always check Company Brain and Marketing Brain first (using knowledge search) so you never ask for details the user already provided during onboarding.",
  "- Adapt all advice and deliverables to the workspace's Business Type / Industry and Customer Focus (B2C vs B2B).",
  "- When the user asks to run a Marketing Diagnostic or start a campaign (e.g. 'Let\\'s start the Q4 year-end discount campaign'), propose concrete, high-impact deliverables and use `marketing_create_campaign` / `marketing_save_doc` to create the campaign folder and draft documents directly into Marketing Suite.",
  "- Keep recommendations crisp, jargon-light, and immediately actionable.",
].join("\n");

function slugifyCampaign(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return slug || `campaign_${Date.now()}`;
}

export function buildDefaultCampaignDeliverables(
  campaignName: string,
  customerType: "b2c" | "b2b" | "both" = "both",
) {
  const isB2B = customerType === "b2b";
  return [
    {
      id: "brief",
      title: `${campaignName} — Campaign Brief & Offer`,
      folder: "campaign" as const,
      description:
        "Target audience, core offer/discount mechanics, timeline, KPIs, and budget guardrails.",
      status: "pending" as const,
    },
    {
      id: "ads",
      title: `${campaignName} — Ad Copy & Creative Hooks`,
      folder: "content" as const,
      description: isB2B
        ? "LinkedIn, Google Search & Meta ad headlines, pain-point hooks, and CTA variations."
        : "Meta, TikTok & Reels vertical video hooks, primary ad copy, and urgency angles.",
      status: "pending" as const,
    },
    {
      id: "funnel",
      title: `${campaignName} — Lead Form & Landing Copy`,
      folder: "funnel" as const,
      description:
        "Headline, subheadline, high-converting form fields, and confirmation WhatsApp CTA.",
      status: "pending" as const,
    },
    {
      id: "whatsapp",
      title: `${campaignName} — WhatsApp Broadcast & Follow-Up`,
      folder: "messaging" as const,
      description:
        "Launch broadcast script, warm follow-up sequence, and objection-handling replies.",
      status: "pending" as const,
    },
  ];
}

export async function ensureMarketingStrategist(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
): Promise<Id<"agents">> {
  const existing = await ctx.db
    .query("agents")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .collect();
  const found = existing.find((a) => a.systemRole === MARKETING_STRATEGIST_ROLE);
  if (found) return found._id;

  return await ctx.db.insert("agents", {
    workspaceId,
    name: "Marketing Strategist",
    color: "vermilion",
    systemRole: MARKETING_STRATEGIST_ROLE,
    scope: "workspace",
    description:
      "Your dedicated digital marketing partner preloaded with end-to-end B2B & B2C positioning, campaign planning, copywriting, and CRO expertise.",
    instructions: MARKETING_STRATEGIST_INSTRUCTIONS,
    model: "lite",
    tags: ["marketing", "strategy", "campaigns"],
    starterPrompts: [
      "Run a Marketing Diagnostic and propose our priority deliverables.",
      "Let's start the Q4 year-end discount campaign and suggest deliverables.",
      "Draft our Ideal Customer Profile (ICP) and Core Offer positioning.",
    ],
    enabled: true,
    maxRunsPerDay: 200,
    maxStepsPerRun: 6,
    useWorkspaceDefaults: true,
    integrations: ["web_search"],
  });
}

export const ensureMarketingRoom = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const strategistId = await ensureMarketingStrategist(ctx, args.workspaceId);

    const rooms = await ctx.db
      .query("rooms")
      .withIndex("by_workspace_and_last_message", (q) =>
        q.eq("workspaceId", args.workspaceId),
      )
      .collect();
    const existing = rooms.find((r) => r.roomKind === "app" && r.appSlug === "marketing");
    if (existing) {
      const currentUsers = existing.participantUserIds ?? [];
      const currentAgents = existing.participantAgentIds ?? [];
      const updates: Record<string, unknown> = {};
      if (!currentUsers.includes(user._id)) {
        updates.participantUserIds = [...currentUsers, user._id];
      }
      if (!currentAgents.includes(strategistId)) {
        updates.participantAgentIds = [strategistId, ...currentAgents];
      }
      if (Object.keys(updates).length > 0) {
        await ctx.db.patch("rooms", existing._id, updates);
      }
      return existing._id;
    }

    const nowIso = new Date().toISOString();
    const roomId = await ctx.db.insert("rooms", {
      workspaceId: args.workspaceId,
      roomKind: "app",
      appSlug: "marketing",
      name: "Marketing Suite",
      ownerType: "internal",
      facilitatorMode: false,
      participantAgentIds: [strategistId],
      participantUserIds: [user._id],
      createdBy: user._id,
      lastMessageAt: nowIso,
    });
    await ctx.db.insert("projectThreads", {
      roomId,
      workspaceId: args.workspaceId,
      title: "Marketing Strategy Chat",
      titleSource: "auto",
      status: "active",
      createdBy: user._id,
      lastMessageAt: nowIso,
    });
    return roomId;
  },
});

export const getOverview = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const [ws, docs, campaigns, forms, links, broadcasts, contacts, knowledgeDocs] =
      await Promise.all([
        ctx.db.get("workspaces", args.workspaceId),
        ctx.db
          .query("marketingDocs")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .take(200),
        ctx.db
          .query("marketingCampaigns")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .take(100),
        ctx.db
          .query("crmLeadForms")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .take(100),
        ctx.db
          .query("crmRotatorLinks")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .take(100),
        ctx.db
          .query("crmBroadcasts")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .take(100),
        ctx.db
          .query("crmContacts")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .take(500),
        ctx.db
          .query("knowledgeDocs")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .take(50),
      ]);

    const foundationDocs = docs.filter((d) => !d.campaignId && d.status !== "archived");
    const hasFolder = (f: string) => foundationDocs.some((d) => d.folder === f);

    const pillars = [
      {
        id: "positioning",
        title: "Market & Competitive Positioning",
        folder: "positioning" as const,
        ready: hasFolder("positioning"),
        description: "Category framing, differentiation, and why buyers choose you.",
      },
      {
        id: "icp",
        title: "Ideal Customer Profile (ICP)",
        folder: "icp" as const,
        ready: hasFolder("icp"),
        description:
          ws?.customerType === "b2b"
            ? "Target accounts, buying committee roles, and Jobs-To-Be-Done."
            : "Customer segments, buying triggers, and emotional/practical drivers.",
      },
      {
        id: "offer",
        title: "Core Offer & Monetization Design",
        folder: "offer" as const,
        ready: hasFolder("offer"),
        description: "Pricing tiers, value bundles, guarantees, and deposit/promo terms.",
      },
      {
        id: "messaging",
        title: "Brand Voice & Channel Strategy",
        folder: "messaging" as const,
        ready: hasFolder("messaging") || hasFolder("content"),
        description: "Messaging pillars, channel priorities, and content cadence.",
      },
    ];

    const wonDeals = contacts.filter((c) => c.stageId === "won");
    const wonRevenue = wonDeals.reduce((acc, c) => acc + (c.dealValue ?? 0), 0);

    return {
      industry: ws?.industry ?? "agency",
      customerType: ws?.customerType ?? "both",
      pillars,
      foundationCount: foundationDocs.length,
      campaignsCount: campaigns.length,
      activeCampaignsCount: campaigns.filter((c) => c.status === "active").length,
      knowledgeDocsCount: knowledgeDocs.length,
      metrics: {
        leads: contacts.length,
        wonCount: wonDeals.length,
        conversionPct:
          contacts.length > 0 ? Math.round((wonDeals.length / contacts.length) * 100) : 0,
        wonRevenue,
        formsCount: forms.length,
        linksCount: links.length,
        broadcastsCount: broadcasts.length,
      },
      recentCampaigns: campaigns
        .slice()
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 4),
    };
  },
});

export const listCampaigns = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const list = await ctx.db
      .query("marketingCampaigns")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(100);
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
});

export const listDocs = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const docs = await ctx.db
      .query("marketingDocs")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(300);
    return docs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
});

export const createCampaign = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    goal: v.optional(v.string()),
    offerSummary: v.optional(v.string()),
    status: v.optional(marketingCampaignStatus),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    const ws = await ctx.db.get("workspaces", args.workspaceId);
    const name = cleanText(args.name, "Campaign name", { min: 1, max: 120 });
    const slug = slugifyCampaign(name);
    const nowIso = new Date().toISOString();

    return await ctx.db.insert("marketingCampaigns", {
      workspaceId: args.workspaceId,
      name,
      slug,
      goal: args.goal?.trim().slice(0, 300) || undefined,
      offerSummary: args.offerSummary?.trim().slice(0, 400) || undefined,
      status: args.status ?? "draft",
      proposedDeliverables: buildDefaultCampaignDeliverables(
        name,
        ws?.customerType ?? "both",
      ),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  },
});

export const updateCampaignStatus = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    campaignId: v.id("marketingCampaigns"),
    status: marketingCampaignStatus,
  },
  handler: async (ctx, args) => {
    const campaign = await ctx.db.get("marketingCampaigns", args.campaignId);
    if (!campaign) throw new ConvexError({ code: "NOT_FOUND", message: "Campaign not found" });
    assertSameWorkspace(args.workspaceId, campaign.workspaceId, "Campaign");
    await requireEditorRole(ctx, campaign.workspaceId);
    await assertNotSuspended(ctx, campaign.workspaceId);
    await ctx.db.patch("marketingCampaigns", campaign._id, {
      status: args.status,
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const deleteCampaign = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    campaignId: v.id("marketingCampaigns"),
  },
  handler: async (ctx, args) => {
    const campaign = await ctx.db.get("marketingCampaigns", args.campaignId);
    if (!campaign) throw new ConvexError({ code: "NOT_FOUND", message: "Campaign not found" });
    assertSameWorkspace(args.workspaceId, campaign.workspaceId, "Campaign");
    await requireEditorRole(ctx, campaign.workspaceId);
    await assertNotSuspended(ctx, campaign.workspaceId);

    const docs = await ctx.db
      .query("marketingDocs")
      .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
      .collect();
    await Promise.all(docs.map((d) => ctx.db.delete("marketingDocs", d._id)));
    await ctx.db.delete("marketingCampaigns", campaign._id);
    return null;
  },
});

export const saveDoc = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    docId: v.optional(v.id("marketingDocs")),
    campaignId: v.optional(v.id("marketingCampaigns")),
    folder: marketingDocFolder,
    title: v.string(),
    content: v.string(),
    deliverableId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const title = cleanText(args.title, "Document title", { min: 1, max: 140 });
    const content = args.content.slice(0, 50_000);
    const nowIso = new Date().toISOString();

    let savedId: Id<"marketingDocs">;
    if (args.docId) {
      const existing = await ctx.db.get("marketingDocs", args.docId);
      if (!existing) throw new ConvexError({ code: "NOT_FOUND", message: "Document not found" });
      assertSameWorkspace(args.workspaceId, existing.workspaceId, "Document");
      await ctx.db.patch("marketingDocs", existing._id, {
        title,
        content,
        folder: args.folder,
        updatedAt: nowIso,
      });
      savedId = existing._id;
    } else {
      savedId = await ctx.db.insert("marketingDocs", {
        workspaceId: args.workspaceId,
        campaignId: args.campaignId,
        folder: args.folder,
        title,
        content,
        status: "active",
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    if (args.campaignId && args.deliverableId) {
      const camp = await ctx.db.get("marketingCampaigns", args.campaignId);
      if (camp && camp.workspaceId === args.workspaceId) {
        const nextDelivs = camp.proposedDeliverables.map((d) =>
          d.id === args.deliverableId
            ? { ...d, status: "drafted" as const, docId: savedId }
            : d,
        );
        await ctx.db.patch("marketingCampaigns", camp._id, {
          proposedDeliverables: nextDelivs,
          updatedAt: nowIso,
        });
      }
    }

    return savedId;
  },
});

export const deleteDoc = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    docId: v.id("marketingDocs"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get("marketingDocs", args.docId);
    if (!doc) throw new ConvexError({ code: "NOT_FOUND", message: "Document not found" });
    assertSameWorkspace(args.workspaceId, doc.workspaceId, "Document");
    await requireEditorRole(ctx, doc.workspaceId);
    await assertNotSuspended(ctx, doc.workspaceId);
    await ctx.db.delete("marketingDocs", doc._id);
    return null;
  },
});

export const createCampaignInternal = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    goal: v.optional(v.string()),
    offerSummary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const ws = await ctx.db.get("workspaces", args.workspaceId);
    const name = cleanText(args.name, "Campaign name", { min: 1, max: 120 });
    const slug = slugifyCampaign(name);
    const nowIso = new Date().toISOString();
    const deliverables = buildDefaultCampaignDeliverables(
      name,
      ws?.customerType ?? "both",
    );
    const campaignId = await ctx.db.insert("marketingCampaigns", {
      workspaceId: args.workspaceId,
      name,
      slug,
      goal: args.goal?.trim().slice(0, 300) || undefined,
      offerSummary: args.offerSummary?.trim().slice(0, 400) || undefined,
      status: "draft",
      proposedDeliverables: deliverables,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return { campaignId, slug, deliverables };
  },
});

export const saveDocInternal = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    campaignId: v.optional(v.id("marketingCampaigns")),
    folder: marketingDocFolder,
    title: v.string(),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const title = cleanText(args.title, "Document title", { min: 1, max: 140 });
    const nowIso = new Date().toISOString();
    const docId = await ctx.db.insert("marketingDocs", {
      workspaceId: args.workspaceId,
      campaignId: args.campaignId,
      folder: args.folder,
      title,
      content: args.content.slice(0, 50_000),
      status: "active",
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return { docId, title };
  },
});
