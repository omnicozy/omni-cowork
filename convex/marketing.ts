import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { assertSameWorkspace, requireEditorRole, requireMember } from "./lib/auth";
import { assertNotSuspended } from "./lib/billing";
import {
  GROWTH_ASSISTANT_COLOR,
  GROWTH_ASSISTANT_CORE_INSTRUCTIONS,
  GROWTH_ASSISTANT_DEFAULT_NAME,
  GROWTH_ASSISTANT_DESCRIPTION,
  GROWTH_ASSISTANT_STARTER_PROMPTS,
  MARKETING_STRATEGIST_ROLE,
} from "./lib/chief_of_staff";
import { cleanText } from "./lib/validation";
import { marketingCampaignStatus, marketingDocFolder } from "./schema/marketing";

const LEGACY_MARKETING_STRATEGIST_PREFIX =
  "You are the Marketing Strategist in OMNI-COWORK";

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
  if (found) {
    const patch: Partial<typeof found> = {};
    if (found.name === "Marketing Strategist") {
      patch.name = GROWTH_ASSISTANT_DEFAULT_NAME;
    }
    if (!found.enabled) {
      patch.enabled = true;
    }
    if (found.model === "lite") {
      patch.model = "pro";
    }
    if (!found.tags.includes("built-in")) {
      patch.tags = [...found.tags.filter((t) => t !== "built-in"), "built-in"].slice(0, 10);
    }
    if (!found.instructions.includes(GROWTH_ASSISTANT_CORE_INSTRUCTIONS)) {
      const trimmed = found.instructions.trim();
      const isLegacyOnly =
        trimmed.startsWith(LEGACY_MARKETING_STRATEGIST_PREFIX) &&
        !trimmed.includes("---");
      patch.instructions =
        !trimmed || isLegacyOnly
          ? GROWTH_ASSISTANT_CORE_INSTRUCTIONS
          : `${GROWTH_ASSISTANT_CORE_INSTRUCTIONS}\n\n${trimmed}`;
    }
    if (found.integrations?.includes("web_search")) {
      patch.integrations = found.integrations.map((s) =>
        s === "web_search" ? "web" : s,
      );
    }
    if (Object.keys(patch).length > 0) {
      await ctx.db.patch("agents", found._id, patch);
    }
    return found._id;
  }

  return await ctx.db.insert("agents", {
    workspaceId,
    name: GROWTH_ASSISTANT_DEFAULT_NAME,
    color: GROWTH_ASSISTANT_COLOR,
    systemRole: MARKETING_STRATEGIST_ROLE,
    scope: "workspace",
    description: GROWTH_ASSISTANT_DESCRIPTION,
    instructions: GROWTH_ASSISTANT_CORE_INSTRUCTIONS,
    model: "pro",
    tags: ["growth-assistant", "marketing", "built-in"],
    starterPrompts: GROWTH_ASSISTANT_STARTER_PROMPTS,
    enabled: true,
    maxRunsPerDay: 200,
    maxStepsPerRun: 6,
    useWorkspaceDefaults: true,
    integrations: ["web"],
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

async function provisionMarketingProjectRoom(
  ctx: MutationCtx,
  {
    workspaceId,
    userId,
    name,
    description,
    marketingKind,
    marketingCampaignId,
    utmCampaign,
    starterDocs,
  }: {
    workspaceId: Id<"workspaces">;
    userId: Id<"users">;
    name: string;
    description?: string;
    marketingKind: "evergreen" | "campaign";
    marketingCampaignId?: Id<"marketingCampaigns">;
    utmCampaign?: string;
    starterDocs?: Array<{ title: string; content: string }>;
  },
): Promise<Id<"rooms">> {
  const growthAssistantId = await ensureMarketingStrategist(ctx, workspaceId);
  const nowIso = new Date().toISOString();
  const roomId = await ctx.db.insert("rooms", {
    workspaceId,
    roomKind: "project",
    marketingKind,
    marketingCampaignId,
    utmCampaign,
    name,
    description,
    ownerType: "internal",
    department: "Marketing",
    status: "active",
    participantAgentIds: [growthAssistantId],
    participantUserIds: [userId],
    createdBy: userId,
    lastMessageAt: nowIso,
  });

  await ctx.db.insert("projectThreads", {
    roomId,
    workspaceId,
    title: "New chat",
    titleSource: "default",
    status: "active",
    pinned: false,
    createdBy: userId,
    lastMessageAt: nowIso,
  });

  let firstCanvasId: Id<"projectCanvasItems"> | undefined;
  if (starterDocs && starterDocs.length > 0) {
    for (let i = 0; i < starterDocs.length; i++) {
      const doc = starterDocs[i]!;
      const id = await ctx.db.insert("projectCanvasItems", {
        roomId,
        workspaceId,
        kind: "doc",
        title: doc.title.slice(0, 120),
        content: doc.content.slice(0, 50_000),
        updatedBy: "user",
        updatedAt: nowIso,
      });
      if (!firstCanvasId) firstCanvasId = id;
    }
    if (firstCanvasId) {
      await ctx.db.patch("rooms", roomId, { lastActiveCanvasItemId: firstCanvasId });
    }
  }

  return roomId;
}

function buildCampaignBriefMarkdown(
  name: string,
  slug: string,
  goal: string | undefined,
  offerSummary: string | undefined,
  deliverables: Array<{ title: string; description: string }>,
): string {
  return [
    `# ${name}`,
    "",
    `- **UTM Campaign Tag:** \`utm_campaign=${slug}\``,
    goal ? `- **Primary Goal:** ${goal}` : null,
    offerSummary ? `- **Core Offer / Hook:** ${offerSummary}` : null,
    "",
    "## Suggested Deliverables",
    ...deliverables.map((d) => `- [ ] **${d.title}** — ${d.description}`),
    "",
    "---",
    "*Ask Growth Assistant in the chat on the right to draft any of these deliverables directly into this Campaign window.*",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

export const ensureMarketingProjects = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const [rooms, campaigns, docs] = await Promise.all([
      ctx.db
        .query("rooms")
        .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId))
        .collect(),
      ctx.db
        .query("marketingCampaigns")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .collect(),
      ctx.db
        .query("marketingDocs")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .collect(),
    ]);

    let evergreenRoom = rooms.find((r) => r.marketingKind === "evergreen");
    if (!evergreenRoom) {
      const foundationDocs = docs
        .filter((d) => !d.campaignId && d.status !== "archived")
        .map((d) => ({ title: d.title, content: d.content }));
      const evergreenId = await provisionMarketingProjectRoom(ctx, {
        workspaceId: args.workspaceId,
        userId: user._id,
        name: "General (Evergreen)",
        description:
          "Always-on brand positioning, ICP, core offer, messaging voice, and evergreen assets shared across Marketing & Sales.",
        marketingKind: "evergreen",
        starterDocs:
          foundationDocs.length > 0
            ? foundationDocs
            : [
                {
                  title: "Brand & Growth Foundations",
                  content:
                    "# Brand & Growth Foundations\n\nKeep your evergreen Positioning, Ideal Customer Profile (ICP), Core Offer, and Brand Voice here so every campaign and Sales & Operations agent stays aligned.\n",
                },
              ],
      });
      evergreenRoom = (await ctx.db.get("rooms", evergreenId)) ?? undefined;
    }

    for (const c of campaigns) {
      if (c.roomId) continue;
      const existingByCampaign = rooms.find((r) => r.marketingCampaignId === c._id);
      if (existingByCampaign) {
        await ctx.db.patch("marketingCampaigns", c._id, { roomId: existingByCampaign._id });
        continue;
      }
      const campaignDocs = docs
        .filter((d) => d.campaignId === c._id && d.status !== "archived")
        .map((d) => ({ title: d.title, content: d.content }));
      const briefContent = buildCampaignBriefMarkdown(
        c.name,
        c.slug,
        c.goal,
        c.offerSummary,
        c.proposedDeliverables,
      );
      const roomId = await provisionMarketingProjectRoom(ctx, {
        workspaceId: args.workspaceId,
        userId: user._id,
        name: c.name,
        description: c.offerSummary || c.goal || `Marketing campaign (${c.slug})`,
        marketingKind: "campaign",
        marketingCampaignId: c._id,
        utmCampaign: c.slug,
        starterDocs:
          campaignDocs.length > 0
            ? [{ title: "Campaign Brief & Deliverables", content: briefContent }, ...campaignDocs]
            : [{ title: "Campaign Brief & Deliverables", content: briefContent }],
      });
      await ctx.db.patch("marketingCampaigns", c._id, { roomId });
    }

    return { evergreenRoomId: evergreenRoom?._id ?? null };
  },
});

export const listMarketingProjects = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const [allRooms, allCampaigns] = await Promise.all([
      ctx.db
        .query("rooms")
        .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId))
        .order("desc")
        .take(150),
      ctx.db
        .query("marketingCampaigns")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(150),
    ]);

    const campaignMap = new Map(allCampaigns.map((c) => [c._id, c]));
    const marketingRooms = allRooms.filter(
      (r) => r.marketingKind === "evergreen" || r.marketingKind === "campaign",
    );

    const enriched = await Promise.all(
      marketingRooms.map(async (r) => {
        const [sourceDocs, canvasItems, memories] = await Promise.all([
          ctx.db
            .query("projectDocs")
            .withIndex("by_room", (q) => q.eq("roomId", r._id))
            .take(100),
          ctx.db
            .query("projectCanvasItems")
            .withIndex("by_room", (q) => q.eq("roomId", r._id))
            .take(100),
          ctx.db
            .query("projectMemories")
            .withIndex("by_room", (q) => q.eq("roomId", r._id))
            .take(100),
        ]);
        const linkedCampaign = r.marketingCampaignId
          ? campaignMap.get(r.marketingCampaignId)
          : undefined;
        return {
          _id: r._id,
          name: r.name,
          description: r.description ?? "",
          marketingKind: r.marketingKind!,
          marketingCampaignId: r.marketingCampaignId ?? null,
          utmCampaign: r.utmCampaign ?? linkedCampaign?.slug ?? null,
          campaignStatus: linkedCampaign?.status ?? null,
          status: r.status ?? ("active" as const),
          participantAgentIds: r.participantAgentIds,
          docCount: sourceDocs.length + canvasItems.length,
          sourceDocCount: sourceDocs.length,
          canvasCount: canvasItems.length,
          memoryCount: memories.filter((m) => !m.supersededAt).length,
          lastMessageAt: r.lastMessageAt,
        };
      }),
    );

    return {
      evergreen: enriched.find((r) => r.marketingKind === "evergreen") ?? null,
      campaigns: enriched.filter((r) => r.marketingKind === "campaign"),
    };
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
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    const ws = await ctx.db.get("workspaces", args.workspaceId);
    const name = cleanText(args.name, "Campaign name", { min: 1, max: 120 });
    const slug = slugifyCampaign(name);
    const goal = args.goal?.trim().slice(0, 300) || undefined;
    const offerSummary = args.offerSummary?.trim().slice(0, 400) || undefined;
    const nowIso = new Date().toISOString();
    const deliverables = buildDefaultCampaignDeliverables(
      name,
      ws?.customerType ?? "both",
    );

    const campaignId = await ctx.db.insert("marketingCampaigns", {
      workspaceId: args.workspaceId,
      name,
      slug,
      goal,
      offerSummary,
      status: args.status ?? "draft",
      proposedDeliverables: deliverables,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const roomId = await provisionMarketingProjectRoom(ctx, {
      workspaceId: args.workspaceId,
      userId: user._id,
      name,
      description: offerSummary || goal || `Marketing campaign (${slug})`,
      marketingKind: "campaign",
      marketingCampaignId: campaignId,
      utmCampaign: slug,
      starterDocs: [
        {
          title: "Campaign Brief & Deliverables",
          content: buildCampaignBriefMarkdown(
            name,
            slug,
            goal,
            offerSummary,
            deliverables,
          ),
        },
      ],
    });
    await ctx.db.patch("marketingCampaigns", campaignId, { roomId });
    return { campaignId, roomId };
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
    const goal = args.goal?.trim().slice(0, 300) || undefined;
    const offerSummary = args.offerSummary?.trim().slice(0, 400) || undefined;
    const nowIso = new Date().toISOString();
    const deliverables = buildDefaultCampaignDeliverables(
      name,
      ws?.customerType ?? "both",
    );
    const campaignId = await ctx.db.insert("marketingCampaigns", {
      workspaceId: args.workspaceId,
      name,
      slug,
      goal,
      offerSummary,
      status: "draft",
      proposedDeliverables: deliverables,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    if (ws?.ownerId) {
      const roomId = await provisionMarketingProjectRoom(ctx, {
        workspaceId: args.workspaceId,
        userId: ws.ownerId,
        name,
        description: offerSummary || goal || `Marketing campaign (${slug})`,
        marketingKind: "campaign",
        marketingCampaignId: campaignId,
        utmCampaign: slug,
        starterDocs: [
          {
            title: "Campaign Brief & Deliverables",
            content: buildCampaignBriefMarkdown(
              name,
              slug,
              goal,
              offerSummary,
              deliverables,
            ),
          },
        ],
      });
      await ctx.db.patch("marketingCampaigns", campaignId, { roomId });
    }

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
    const content = args.content.slice(0, 50_000);
    const docId = await ctx.db.insert("marketingDocs", {
      workspaceId: args.workspaceId,
      campaignId: args.campaignId,
      folder: args.folder,
      title,
      content,
      status: "active",
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Mirror into the Campaign or General (Evergreen) Marketing Project room canvas.
    let targetRoomId: Id<"rooms"> | undefined;
    if (args.campaignId) {
      const campaign = await ctx.db.get("marketingCampaigns", args.campaignId);
      targetRoomId = campaign?.roomId;
    } else {
      const rooms = await ctx.db
        .query("rooms")
        .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId))
        .collect();
      targetRoomId = rooms.find((r) => r.marketingKind === "evergreen")?._id;
    }
    if (targetRoomId) {
      const existingItems = await ctx.db
        .query("projectCanvasItems")
        .withIndex("by_room", (q) => q.eq("roomId", targetRoomId))
        .collect();
      const ws = await ctx.db.get("workspaces", args.workspaceId);
      if (ws?.ownerId) {
        const canvasId = await ctx.db.insert("projectCanvasItems", {
          roomId: targetRoomId,
          workspaceId: args.workspaceId,
          kind: "doc",
          title: title.slice(0, 120),
          content,
          updatedBy: "agent",
          agentName: "Growth Assistant",
          updatedAt: nowIso,
        });
        await ctx.db.patch("rooms", targetRoomId, { lastActiveCanvasItemId: canvasId });
      }
    }

    return { docId, title };
  },
});
