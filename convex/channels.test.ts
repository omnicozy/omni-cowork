import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("company & agent channels", () => {
  it("enforces RBAC on workspace channel creation, agent overrides, and deletion", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "owner", tokenIdentifier: "test|owner", name: "Owner" });
    const member = t.withIdentity({ subject: "member", tokenIdentifier: "test|member", name: "Editor" });
    const viewer = t.withIdentity({ subject: "viewer", tokenIdentifier: "test|viewer", name: "Guest" });

    await owner.mutation(api.users.updateCurrentUser, {});
    const memberId = await member.mutation(api.users.updateCurrentUser, {});
    const viewerId = await viewer.mutation(api.users.updateCurrentUser, {});

    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
    const specialistId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "Research Analyst",
      description: "Market research",
    });

    await t.run(async (ctx) => {
      await ctx.db.insert("workspaceMembers", {
        workspaceId,
        userId: memberId,
        role: "member",
      });
      await ctx.db.insert("workspaceMembers", {
        workspaceId,
        userId: viewerId,
        role: "viewer",
      });
    });

    // Member & Viewer cannot create a company channel
    await expect(
      member.mutation(api.channels.createWorkspaceWhatsAppChannel, {
        workspaceId,
        label: "Unauthorized Line",
      }),
    ).rejects.toThrow();
    await expect(
      viewer.mutation(api.channels.createWorkspaceWhatsAppChannel, {
        workspaceId,
        label: "Unauthorized Line",
      }),
    ).rejects.toThrow();

    // Owner creates a company channel
    const channelId = await owner.mutation(api.channels.createWorkspaceWhatsAppChannel, {
      workspaceId,
      label: "Main Support",
      routingMode: "team",
      defaultAgentId: specialistId,
    });

    // Member can save a per-agent override, Viewer cannot
    await member.mutation(api.channels.upsertAgentChannelOverride, {
      channelId,
      agentId: specialistId,
      enabled: true,
      dailyLimitEnabled: true,
      dailyLimitCount: 5,
    });
    await expect(
      viewer.mutation(api.channels.upsertAgentChannelOverride, {
        channelId,
        agentId: specialistId,
        enabled: true,
        dailyLimitEnabled: true,
        dailyLimitCount: 2,
      }),
    ).rejects.toThrow();

    // Member cannot delete a company channel; Owner can (and cleans up overrides)
    await expect(member.mutation(api.channels.removeChannel, { channelId })).rejects.toThrow();
    await owner.mutation(api.channels.removeChannel, { channelId });

    const remaining = await owner.query(api.channels.listWorkspaceChannels, { workspaceId });
    expect(remaining.channels).toHaveLength(0);
    const overrides = await t.run(async (ctx) =>
      ctx.db
        .query("agentChannelOverrides")
        .withIndex("by_channel", (q) => q.eq("channelId", channelId))
        .collect(),
    );
    expect(overrides).toHaveLength(0);
  });

  it("routes single vs team/front-desk messages, internal name-calling, and enforces agent daily cap overrides", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "owner", tokenIdentifier: "test|owner", name: "Nico" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "OmniCorp" });

    const cosId = await owner.mutation(api.agents.ensureChiefOfStaff, { workspaceId });
    const researchId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "Research Analyst",
      description: "Researches topics",
    });
    const unallowedId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "Finance Bot",
      description: "Private finance",
    });

    // Save Nico's internal WhatsApp clearance number
    await t.run(async (ctx) => {
      const m = await ctx.db
        .query("workspaceMembers")
        .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", workspaceId))
        .first();
      if (m) {
        await ctx.db.patch("workspaceMembers", m._id, { phoneNumber: "6281234567890" });
      }
    });

    const channelId = await owner.mutation(api.channels.createWorkspaceWhatsAppChannel, {
      workspaceId,
      label: "Main Hotline",
      routingMode: "team",
      defaultAgentId: cosId,
      allowedAgentIds: [researchId],
    });

    // 1. External sender goes to Front-Desk (Chief of Staff) even if they mention Research
    const extPrep = await t.mutation(internal.channels.prepareInboundReply, {
      channelId,
      remoteJid: "628999999999@s.whatsapp.net",
      isGroup: false,
      senderName: "Customer",
      text: "Research, can you tell me your pricing?",
    });
    expect(extPrep?.ok).toBe(true);
    if (extPrep?.ok) {
      expect(extPrep.agentId).toBe(cosId);
      expect(extPrep.trace.audience).toBe("external");
    }

    // 2. Internal teammate calling allowed specialist by name routes directly to Research Analyst
    const intPrep = await t.mutation(internal.channels.prepareInboundReply, {
      channelId,
      remoteJid: "6281234567890@s.whatsapp.net",
      isGroup: false,
      senderName: "Nico",
      text: "Research, summarize market trends",
    });
    expect(intPrep?.ok).toBe(true);
    if (intPrep?.ok) {
      expect(intPrep.agentId).toBe(researchId);
      expect(intPrep.trace.audience).toBe("internal");
    }

    // 3. Internal teammate calling a NON-allowed specialist falls back to Front-Desk (Chief of Staff)
    const blockedSpecPrep = await t.mutation(internal.channels.prepareInboundReply, {
      channelId,
      remoteJid: "6281234567890@s.whatsapp.net",
      isGroup: false,
      senderName: "Nico",
      text: "Finance, show margins",
    });
    expect(blockedSpecPrep?.ok).toBe(true);
    if (blockedSpecPrep?.ok) {
      expect(blockedSpecPrep.agentId).toBe(cosId);
    }

    // 4. Per-agent override daily cap blocks Research Analyst at 1 reply/day while channel default is unlimited
    await owner.mutation(api.channels.upsertAgentChannelOverride, {
      channelId,
      agentId: researchId,
      enabled: true,
      dailyLimitEnabled: true,
      dailyLimitCount: 1,
    });

    const firstResearch = await t.mutation(internal.channels.prepareInboundReply, {
      channelId,
      remoteJid: "6281234567890@s.whatsapp.net",
      isGroup: false,
      senderName: "Nico",
      text: "Research, check 1",
    });
    expect(firstResearch?.ok).toBe(true);
    if (firstResearch?.ok) {
      await t.mutation(internal.channels.finalizeInboundReply, {
        channelId,
        agentId: firstResearch.agentId,
        workspaceId,
        remoteJid: "6281234567890@s.whatsapp.net",
        reply: "Done!",
        today: firstResearch.today,
        nextSentCount: firstResearch.nextSentCount,
        overrideId: firstResearch.overrideId,
        overrideHasDailyLimit: firstResearch.overrideHasDailyLimit,
      });
    }

    const secondResearch = await t.mutation(internal.channels.prepareInboundReply, {
      channelId,
      remoteJid: "6281234567890@s.whatsapp.net",
      isGroup: false,
      senderName: "Nico",
      text: "Research, check 2",
    });
    expect(secondResearch).toEqual({ ok: false, skipReason: "Daily limit reached (1/day)" });

    // 5. Switch channel to Single Agent (unallowedId -> now allowed as dedicated responder)
    await owner.mutation(api.channels.setAgentWorkspaceChannelAccess, {
      channelId,
      agentId: unallowedId,
      allowed: true,
    });
    const viewAfterAllow = await owner.query(api.channels.getAgentChannelsView, {
      agentId: unallowedId,
    });
    expect(viewAfterAllow.workspaceChannels[0]?.accessRole).toBe("specialist");
  });
});
