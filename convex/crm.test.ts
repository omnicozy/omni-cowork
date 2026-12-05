import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("Omni-Growth CRM backend", () => {
  it("bootstraps defaults idempotently and supports contact CRUD, stage move, and cascade delete", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Nico",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Growth Corp",
    });

    const first = await owner.mutation(api.crm.ensureDefaults, { workspaceId });
    const second = await owner.mutation(api.crm.ensureDefaults, { workspaceId });
    expect(first.pipelineId).toBe(second.pipelineId);
    expect(first.settingsId).toBe(second.settingsId);

    const pipelines = await owner.query(api.crm.listPipelines, { workspaceId });
    expect(pipelines).toHaveLength(1);
    expect(pipelines[0]?.stages.length).toBeGreaterThanOrEqual(4);

    const contactId = await owner.mutation(api.crm.createContact, {
      workspaceId,
      name: "Budi Santoso",
      phone: "+62 812-3456-7890",
      company: "Maju Jaya",
      dealValue: 5000,
      tags: ["vip", "inbound"],
    });

    const listed = await owner.query(api.crm.listContacts, {
      workspaceId,
      search: "maju",
    });
    expect(listed).toHaveLength(1);
    expect(listed[0]?.phone).toBe("6281234567890");

    await owner.mutation(api.crm.updateContact, {
      contactId,
      workspaceId,
      notes: "Interested in annual plan",
    });
    await owner.mutation(api.crm.moveContactStage, {
      contactId,
      workspaceId,
      stageId: "qualified",
    });

    const taskId = await owner.mutation(api.crm.createTask, {
      workspaceId,
      contactId,
      title: "Send proposal PDF",
    });
    await owner.mutation(api.crm.toggleTask, { taskId, workspaceId });

    const channelId = await owner.mutation(
      api.channels.createWorkspaceWhatsAppChannel,
      { workspaceId, label: "Main WA" },
    );

    const inbound = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "6281234567890@s.whatsapp.net",
      senderName: "Budi",
      content: "Hello, tell me about pricing",
    });
    expect(inbound.contactId).toBe(contactId);

    const detailBefore = await owner.query(api.crm.getContact, {
      contactId,
      workspaceId,
    });
    expect(detailBefore.contact.stageId).toBe("qualified");
    expect(detailBefore.tasks).toHaveLength(1);
    expect(detailBefore.tasks[0]?.completed).toBe(true);
    expect(detailBefore.conversations).toHaveLength(1);

    await owner.mutation(api.crm.deleteContact, { contactId, workspaceId });

    const remainingContacts = await owner.query(api.crm.listContacts, {
      workspaceId,
    });
    const remainingTasks = await owner.query(api.crm.listTasks, {
      workspaceId,
    });
    const remainingConvs = await owner.query(api.crm.listConversations, {
      workspaceId,
    });
    const remainingMessages = await t.run(async (ctx) =>
      ctx.db
        .query("crmMessages")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
        .collect(),
    );

    expect(remainingContacts).toHaveLength(0);
    expect(remainingTasks).toHaveLength(0);
    expect(remainingConvs).toHaveLength(0);
    expect(remainingMessages).toHaveLength(0);
  });

  it("handles WhatsApp inbound AI mode, manual takeover, escalation keywords, human reply, and whisper notes", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Nico",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Support Co",
    });
    const channelId = await owner.mutation(
      api.channels.createWorkspaceWhatsAppChannel,
      { workspaceId, label: "Support WA" },
    );

    // 1. Inbound message in AI mode
    const first = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "628555000111@s.whatsapp.net",
      senderName: "Siti",
      content: "Hi, are you open today?",
    });
    expect(first.shouldAiReply).toBe(true);
    expect(first.escalated).toBe(false);

    // 2. Record AI reply
    await t.mutation(internal.crm.recordOutboundAiFromWhatsApp, {
      workspaceId,
      conversationId: first.conversationId,
      agentName: "Front Desk",
      content: "Yes, we are open until 6pm!",
    });

    // 3. Switch to Manual mode -> subsequent inbound skips AI
    await owner.mutation(api.crm.setConversationMode, {
      conversationId: first.conversationId,
      workspaceId,
      mode: "manual",
    });
    const second = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "628555000111@s.whatsapp.net",
      senderName: "Siti",
      content: "Can I book for 3pm?",
    });
    expect(second.shouldAiReply).toBe(false);
    expect(second.escalated).toBe(false);

    // 4. Switch back to AI, then send escalation keyword -> flips to manual & needs_human
    await owner.mutation(api.crm.setConversationMode, {
      conversationId: first.conversationId,
      workspaceId,
      mode: "ai",
    });
    const escalated = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "628555000111@s.whatsapp.net",
      senderName: "Siti",
      content: "Actually I want a REFUND right now!",
    });
    expect(escalated.shouldAiReply).toBe(false);
    expect(escalated.escalated).toBe(true);

    const convAfterEscalation = await owner.query(api.crm.getConversation, {
      conversationId: first.conversationId,
      workspaceId,
    });
    expect(convAfterEscalation.conversation.mode).toBe("manual");
    expect(convAfterEscalation.conversation.status).toBe("needs_human");
    expect(convAfterEscalation.conversation.unreadCount).toBe(3);

    // 5. Whisper note does not alter lastMessagePreview or mode
    await owner.mutation(api.crm.addWhisperNote, {
      conversationId: first.conversationId,
      workspaceId,
      content: "Check order #402 before replying",
    });
    const afterWhisper = await owner.query(api.crm.getConversation, {
      conversationId: first.conversationId,
      workspaceId,
    });
    expect(afterWhisper.conversation.lastMessagePreview).toContain("REFUND");

    // 6. Human reply resets unreadCount and sets status open
    await owner.mutation(api.crm.sendHumanReply, {
      conversationId: first.conversationId,
      workspaceId,
      content: "Hi Siti, I'm handling your refund personally.",
    });
    const afterReply = await owner.query(api.crm.getConversation, {
      conversationId: first.conversationId,
      workspaceId,
    });
    expect(afterReply.conversation.status).toBe("open");
    expect(afterReply.conversation.unreadCount).toBe(0);
    expect(afterReply.messages.map((m) => m.direction)).toEqual([
      "inbound",
      "outbound_ai",
      "inbound",
      "inbound",
      "whisper",
      "outbound_human",
    ]);
  });

  it("enforces RBAC (viewer/member/admin) and cross-workspace BOLA protection", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Owner",
    });
    const member = t.withIdentity({
      subject: "member",
      tokenIdentifier: "test|member",
      name: "Editor",
    });
    const viewer = t.withIdentity({
      subject: "viewer",
      tokenIdentifier: "test|viewer",
      name: "Viewer",
    });
    const outsider = t.withIdentity({
      subject: "outsider",
      tokenIdentifier: "test|outsider",
      name: "Outsider",
    });

    await owner.mutation(api.users.updateCurrentUser, {});
    const memberId = await member.mutation(api.users.updateCurrentUser, {});
    const viewerId = await viewer.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});

    const wsA = await owner.mutation(api.workspaces.create, { name: "WS A" });
    const wsB = await outsider.mutation(api.workspaces.create, { name: "WS B" });

    await t.run(async (ctx) => {
      await ctx.db.insert("workspaceMembers", {
        workspaceId: wsA,
        userId: memberId,
        role: "member",
      });
      await ctx.db.insert("workspaceMembers", {
        workspaceId: wsA,
        userId: viewerId,
        role: "viewer",
      });
    });

    await owner.mutation(api.crm.ensureDefaults, { workspaceId: wsA });
    const contactA = await member.mutation(api.crm.createContact, {
      workspaceId: wsA,
      name: "Lead A",
    });

    // Viewer can read, cannot write
    const viewerList = await viewer.query(api.crm.listContacts, {
      workspaceId: wsA,
    });
    expect(viewerList).toHaveLength(1);
    await expect(
      viewer.mutation(api.crm.createContact, {
        workspaceId: wsA,
        name: "Blocked Lead",
      }),
    ).rejects.toThrow();
    await expect(
      viewer.mutation(api.crm.createTask, {
        workspaceId: wsA,
        title: "Blocked Task",
      }),
    ).rejects.toThrow();

    // Member cannot update admin settings or pipelines
    await expect(
      member.mutation(api.crm.updateSettings, {
        workspaceId: wsA,
        escalationKeywords: ["urgent"],
        autoCreateContacts: true,
        defaultCurrency: "USD",
      }),
    ).rejects.toThrow();

    // Outsider BOLA checks (both direct and mismatched workspaceId)
    await expect(
      outsider.query(api.crm.getContact, { contactId: contactA }),
    ).rejects.toThrow();
    await expect(
      outsider.query(api.crm.getContact, {
        contactId: contactA,
        workspaceId: wsB,
      }),
    ).rejects.toThrow();
    await expect(
      outsider.mutation(api.crm.deleteContact, {
        contactId: contactA,
        workspaceId: wsB,
      }),
    ).rejects.toThrow();
  });

  it("supports HITL stage suggestions (save, list, approve/dismiss, no double-resolve)", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Owner",
    });
    const viewer = t.withIdentity({
      subject: "viewer",
      tokenIdentifier: "test|viewer",
      name: "Viewer",
    });
    const outsider = t.withIdentity({
      subject: "outsider",
      tokenIdentifier: "test|outsider",
      name: "Outsider",
    });

    await owner.mutation(api.users.updateCurrentUser, {});
    const viewerId = await viewer.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});

    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Stage AI Corp",
    });
    const otherWorkspaceId = await outsider.mutation(api.workspaces.create, {
      name: "Other Corp",
    });

    await t.run(async (ctx) => {
      await ctx.db.insert("workspaceMembers", {
        workspaceId,
        userId: viewerId,
        role: "viewer",
      });
    });

    await owner.mutation(api.crm.ensureDefaults, { workspaceId });

    const c1 = await owner.mutation(api.crm.createContact, {
      workspaceId,
      name: "Alice",
      phone: "628111111111",
    });
    const c2 = await owner.mutation(api.crm.createContact, {
      workspaceId,
      name: "Bob",
      phone: "628222222222",
    });

    const inserted = await t.mutation(internal.crm.saveStageSuggestionsInternal, {
      workspaceId,
      suggestions: [
        {
          contactId: c1,
          toStageId: "qualified",
          confidence: 0.92,
          reason: "Confirmed budget and timeline",
        },
        {
          contactId: c2,
          toStageId: "proposal",
          confidence: 0.81,
          reason: "Requested formal quote",
        },
        {
          // Same stage as current ("new_lead") should be ignored
          contactId: c1,
          toStageId: "new_lead",
          confidence: 0.5,
          reason: "No change",
        },
      ],
    });
    expect(inserted).toHaveLength(2);

    const pending = await owner.query(api.crm.listStageSuggestions, {
      workspaceId,
      status: "pending",
    });
    expect(pending).toHaveLength(2);

    const s1 = pending.find((s) => s.contactId === c1)!;
    const s2 = pending.find((s) => s.contactId === c2)!;

    // Viewer cannot resolve
    await expect(
      viewer.mutation(api.crm.resolveStageSuggestion, {
        suggestionId: s1._id,
        decision: "approved",
        workspaceId,
      }),
    ).rejects.toThrow();

    // Cross-workspace BOLA check
    await expect(
      outsider.mutation(api.crm.resolveStageSuggestion, {
        suggestionId: s1._id,
        decision: "approved",
        workspaceId: otherWorkspaceId,
      }),
    ).rejects.toThrow();

    // Approve s1 -> moves c1 to "qualified"
    const approvedRes = await owner.mutation(api.crm.resolveStageSuggestion, {
      suggestionId: s1._id,
      decision: "approved",
      workspaceId,
    });
    expect(approvedRes.moved).toBe(true);

    const c1Detail = await owner.query(api.crm.getContact, {
      contactId: c1,
      workspaceId,
    });
    expect(c1Detail.contact.stageId).toBe("qualified");

    // Dismiss s2 -> leaves c2 at "new_lead"
    const dismissedRes = await owner.mutation(api.crm.resolveStageSuggestion, {
      suggestionId: s2._id,
      decision: "dismissed",
      workspaceId,
    });
    expect(dismissedRes.moved).toBe(false);

    const c2Detail = await owner.query(api.crm.getContact, {
      contactId: c2,
      workspaceId,
    });
    expect(c2Detail.contact.stageId).toBe("new_lead");

    // Resolving twice throws BAD_REQUEST
    await expect(
      owner.mutation(api.crm.resolveStageSuggestion, {
        suggestionId: s1._id,
        decision: "dismissed",
        workspaceId,
      }),
    ).rejects.toThrow(/already been resolved/i);
  });

  it("normalizes and clamps Device Down Alert settings", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Owner",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Alert Corp",
    });

    const defaults = await owner.query(api.crm.getSettings, { workspaceId });
    expect(defaults.deviceAlertEnabled).toBe(false);
    expect(defaults.deviceAlertNumbers).toEqual([]);
    expect(defaults.deviceAlertWaitSeconds).toBe(120);
    expect(defaults.deviceAlertCooldownMinutes).toBe(30);

    const manyNumbers = [
      "+62 812-3456-7890",
      "6281234567890", // duplicate after normalization
      "   ",
      ...Array.from({ length: 25 }, (_, i) => `+628110000${100 + i}`),
    ];

    await owner.mutation(api.crm.updateSettings, {
      workspaceId,
      escalationKeywords: ["urgent"],
      autoCreateContacts: true,
      defaultCurrency: "idr",
      deviceAlertEnabled: true,
      deviceAlertNumbers: manyNumbers,
      deviceAlertWaitSeconds: 5, // clamps to 30
      deviceAlertCooldownMinutes: 9999, // clamps to 1440
    });

    const updated = await owner.query(api.crm.getSettings, { workspaceId });
    expect(updated.deviceAlertEnabled).toBe(true);
    expect(updated.deviceAlertNumbers).toHaveLength(20);
    expect(updated.deviceAlertNumbers[0]).toBe("6281234567890");
    expect(updated.deviceAlertWaitSeconds).toBe(30);
    expect(updated.deviceAlertCooldownMinutes).toBe(1440);
    expect(updated.defaultCurrency).toBe("IDR");
  });

  it("manages broadcasts with recipient targeting, RBAC, and cross-workspace BOLA checks", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner",
      tokenIdentifier: "test|owner",
      name: "Owner",
    });
    const viewer = t.withIdentity({
      subject: "viewer",
      tokenIdentifier: "test|viewer",
      name: "Viewer",
    });
    const outsider = t.withIdentity({
      subject: "outsider",
      tokenIdentifier: "test|outsider",
      name: "Outsider",
    });

    await owner.mutation(api.users.updateCurrentUser, {});
    const viewerId = await viewer.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});

    const wsA = await owner.mutation(api.workspaces.create, { name: "WS A" });
    const wsB = await outsider.mutation(api.workspaces.create, { name: "WS B" });

    await t.run(async (ctx) => {
      await ctx.db.insert("workspaceMembers", {
        workspaceId: wsA,
        userId: viewerId,
        role: "viewer",
      });
    });

    await owner.mutation(api.crm.ensureDefaults, { workspaceId: wsA });
    await owner.mutation(api.crm.createContact, {
      workspaceId: wsA,
      name: "VIP Lead",
      phone: "628111222333",
      tags: ["vip"],
    });
    await owner.mutation(api.crm.createContact, {
      workspaceId: wsA,
      name: "No Phone VIP",
      tags: ["vip"],
    });
    await owner.mutation(api.crm.createContact, {
      workspaceId: wsA,
      name: "Regular Lead",
      phone: "628444555666",
      tags: ["regular"],
    });

    // Viewer cannot create broadcast
    await expect(
      viewer.mutation(api.crm.createBroadcast, {
        workspaceId: wsA,
        name: "Blocked",
        messageTemplate: "Hello",
      }),
    ).rejects.toThrow();

    const broadcastId = await owner.mutation(api.crm.createBroadcast, {
      workspaceId: wsA,
      name: "VIP Promo",
      messageTemplate: "Hi {{name}}, special offer!",
      targetTag: "VIP",
    });

    const listAsViewer = await viewer.query(api.crm.listBroadcasts, {
      workspaceId: wsA,
    });
    expect(listAsViewer).toHaveLength(1);
    expect(listAsViewer[0]?.recipientCount).toBe(1);
    expect(listAsViewer[0]?.status).toBe("draft");

    // Viewer cannot complete or delete
    await expect(
      viewer.mutation(api.crm.completeBroadcast, {
        broadcastId,
        workspaceId: wsA,
        sentCount: 1,
        failedCount: 0,
      }),
    ).rejects.toThrow();
    await expect(
      viewer.mutation(api.crm.deleteBroadcast, {
        broadcastId,
        workspaceId: wsA,
      }),
    ).rejects.toThrow();

    // Outsider cross-workspace BOLA checks
    await expect(
      outsider.mutation(api.crm.completeBroadcast, {
        broadcastId,
        workspaceId: wsB,
        sentCount: 1,
        failedCount: 0,
      }),
    ).rejects.toThrow();
    await expect(
      outsider.mutation(api.crm.deleteBroadcast, {
        broadcastId,
        workspaceId: wsB,
      }),
    ).rejects.toThrow();

    await owner.mutation(api.crm.completeBroadcast, {
      broadcastId,
      workspaceId: wsA,
      sentCount: 1,
      failedCount: 0,
    });

    const afterComplete = await owner.query(api.crm.listBroadcasts, {
      workspaceId: wsA,
    });
    expect(afterComplete[0]?.status).toBe("completed");
    expect(afterComplete[0]?.sentCount).toBe(1);
    expect(afterComplete[0]?.completedAt).toBeTruthy();

    await owner.mutation(api.crm.deleteBroadcast, {
      broadcastId,
      workspaceId: wsA,
    });
    const afterDelete = await owner.query(api.crm.listBroadcasts, {
      workspaceId: wsA,
    });
    expect(afterDelete).toHaveLength(0);
  });

  it("populates all CRM modules in Demo Mode alongside real leads and clears only demo records", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "demo_owner",
      tokenIdentifier: "test|demo_owner",
      name: "Nico",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Demo Test Co",
    });
    await owner.mutation(api.crm.ensureDefaults, { workspaceId });

    // Create 1 real customer contact before enabling Demo Mode.
    const realContactId = await owner.mutation(api.crm.createContact, {
      workspaceId,
      name: "Real Customer",
      phone: "628111111111",
      tags: ["VIP"],
    });

    const initialStatus = await owner.query(api.crm.getDemoStatus, { workspaceId });
    expect(initialStatus.active).toBe(false);

    const seedRes = await owner.mutation(api.crm.seedDemoData, { workspaceId });
    expect(seedRes.seeded).toBe(true);
    expect(seedRes.createdContacts).toBeGreaterThanOrEqual(5);
    expect(seedRes.createdLinks).toBeGreaterThanOrEqual(2);
    expect(seedRes.createdForms).toBeGreaterThanOrEqual(2);
    expect(seedRes.createdBroadcasts).toBeGreaterThanOrEqual(2);
    expect(seedRes.createdSuggestions).toBeGreaterThanOrEqual(1);

    // Idempotent if called again while already active.
    const secondSeed = await owner.mutation(api.crm.seedDemoData, { workspaceId });
    expect(secondSeed.seeded).toBe(false);

    const activeStatus = await owner.query(api.crm.getDemoStatus, { workspaceId });
    expect(activeStatus.active).toBe(true);
    expect(activeStatus.counts.contacts).toBeGreaterThanOrEqual(5);
    expect(activeStatus.counts.rotatorLinks).toBeGreaterThanOrEqual(2);
    expect(activeStatus.counts.leadForms).toBeGreaterThanOrEqual(2);
    expect(activeStatus.counts.broadcasts).toBeGreaterThanOrEqual(2);

    // Clear Demo Mode removes demo records while preserving the real contact.
    const clearRes = await owner.mutation(api.crm.clearDemoData, { workspaceId });
    expect(clearRes.cleared).toBe(true);

    const afterClearStatus = await owner.query(api.crm.getDemoStatus, { workspaceId });
    expect(afterClearStatus.active).toBe(false);

    const contactsAfter = await owner.query(api.crm.listContacts, { workspaceId });
    expect(contactsAfter.map((c) => c._id)).toEqual([realContactId]);

    const [linksAfter, formsAfter, broadcastsAfter] = await Promise.all([
      owner.query(api.crm_intake.listRotatorLinks, { workspaceId }),
      owner.query(api.crm_intake.listLeadForms, { workspaceId }),
      owner.query(api.crm.listBroadcasts, { workspaceId }),
    ]);
    expect(linksAfter).toHaveLength(0);
    expect(formsAfter).toHaveLength(0);
    expect(broadcastsAfter).toHaveLength(0);
  });

  it("enforces broadcast send interval, random jitter, daily message cap, failure refunds, and day rollover", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "guard_owner",
      tokenIdentifier: "test|guard_owner",
      name: "Nico",
    });
    const viewer = t.withIdentity({
      subject: "guard_viewer",
      tokenIdentifier: "test|guard_viewer",
      name: "Viewer",
    });

    await owner.mutation(api.users.updateCurrentUser, {});
    await viewer.mutation(api.users.updateCurrentUser, {});

    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Broadcast Guard Corp",
    });

    await t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      const viewerUser = users.find((u) => u.tokenIdentifier === "test|guard_viewer");
      if (viewerUser) {
        await ctx.db.insert("workspaceMembers", {
          workspaceId,
          userId: viewerUser._id,
          role: "viewer",
        });
      }
    });

    const initialSettings = await owner.query(api.crm.getSettings, { workspaceId });
    expect(initialSettings.broadcastIntervalSeconds).toBe(8);
    expect(initialSettings.broadcastJitterEnabled).toBe(true);
    expect(initialSettings.broadcastDailyLimitEnabled).toBe(true);
    expect(initialSettings.broadcastDailyLimit).toBe(50);
    expect(initialSettings.broadcastDailySentCount).toBe(0);
    expect(initialSettings.broadcastRemainingToday).toBe(50);

    // Viewer cannot mutate broadcast guardrails
    await expect(
      viewer.mutation(api.crm.updateBroadcastSettings, {
        workspaceId,
        broadcastIntervalSeconds: 20,
        broadcastDailyLimit: 2,
      }),
    ).rejects.toThrow();

    // Admin sets interval (clamped up to 300) and daily limit = 2
    await owner.mutation(api.crm.updateBroadcastSettings, {
      workspaceId,
      broadcastIntervalSeconds: 999,
      broadcastJitterEnabled: true,
      broadcastDailyLimitEnabled: true,
      broadcastDailyLimit: 2,
    });
    const clampedSettings = await owner.query(api.crm.getSettings, { workspaceId });
    expect(clampedSettings.broadcastIntervalSeconds).toBe(300);
    expect(clampedSettings.broadcastDailyLimit).toBe(2);

    await owner.mutation(api.crm.updateBroadcastSettings, {
      workspaceId,
      broadcastIntervalSeconds: 12,
      broadcastJitterEnabled: true,
      broadcastDailyLimitEnabled: true,
      broadcastDailyLimit: 2,
    });

    // Create 3 contacts with phones
    for (const i of [1, 2, 3]) {
      await owner.mutation(api.crm.createContact, {
        workspaceId,
        name: `Lead ${i}`,
        phone: `62812345000${i}`,
      });
    }

    // createBroadcast caps recipientCount cleanly to remaining daily quota (2 of 3)
    const broadcastId = await owner.mutation(api.crm.createBroadcast, {
      workspaceId,
      name: "Paced Promo",
      messageTemplate: "Hi [name]!",
      intervalSeconds: 12,
      randomJitter: true,
    });

    const list1 = await owner.query(api.crm.listBroadcasts, { workspaceId });
    expect(list1[0]?.recipientCount).toBe(2);
    expect(list1[0]?.intervalSeconds).toBe(12);
    expect(list1[0]?.randomJitter).toBe(true);

    // Slot 1: reserve + failed gateway delivery refunds daily quota
    const s1 = await owner.mutation(api.crm.reserveBroadcastMessageSlot, {
      broadcastId,
      workspaceId,
    });
    expect(s1.allowed).toBe(true);
    await owner.mutation(api.crm.recordBroadcastStepResult, {
      broadcastId,
      workspaceId,
      delivered: false,
    });
    const afterRefund = await owner.query(api.crm.getSettings, { workspaceId });
    expect(afterRefund.broadcastDailySentCount).toBe(0);
    expect(afterRefund.broadcastRemainingToday).toBe(2);

    // Slot 1 & 2 succeed -> quota exhausted (2 / 2)
    for (let i = 0; i < 2; i += 1) {
      const slot = await owner.mutation(api.crm.reserveBroadcastMessageSlot, {
        broadcastId,
        workspaceId,
      });
      expect(slot.allowed).toBe(true);
      await owner.mutation(api.crm.recordBroadcastStepResult, {
        broadcastId,
        workspaceId,
        delivered: true,
      });
    }

    // 3rd attempt blocked by daily limit
    const s3 = await owner.mutation(api.crm.reserveBroadcastMessageSlot, {
      broadcastId,
      workspaceId,
    });
    expect(s3.allowed).toBe(false);
    expect(s3.remainingToday).toBe(0);

    await owner.mutation(api.crm.completeBroadcast, {
      broadcastId,
      workspaceId,
      sentCount: 2,
      failedCount: 1,
      status: "stopped",
    });

    // Starting another broadcast with recipients when remainingToday === 0 is rejected
    await expect(
      owner.mutation(api.crm.createBroadcast, {
        workspaceId,
        name: "Blocked Campaign",
        messageTemplate: "Hello",
      }),
    ).rejects.toThrow(/Daily WhatsApp broadcast limit reached/);

    // Midnight rollover resets daily sent count automatically
    await t.run(async (ctx) => {
      const settingsRow = await ctx.db
        .query("crmSettings")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
        .unique();
      if (settingsRow) {
        await ctx.db.patch("crmSettings", settingsRow._id, {
          broadcastSentDay: "2020-01-01",
        });
      }
    });

    const afterRollover = await owner.query(api.crm.getSettings, { workspaceId });
    expect(afterRollover.broadcastDailySentCount).toBe(0);
    expect(afterRollover.broadcastRemainingToday).toBe(2);
  });

  it("ignores @lid digits as phone numbers, resolves senderPhone, and self-heals previously corrupted @lid contacts", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "lid_owner",
      tokenIdentifier: "test|lid_owner",
      name: "Nico",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "LID Corp",
    });
    const channelId = await owner.mutation(
      api.channels.createWorkspaceWhatsAppChannel,
      { workspaceId, label: "Main WA" },
    );

    // 1. Unresolved @lid inbound should NOT store LID digits as phone
    const resUnresolved = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "46853932503188@lid",
      senderName: "Nico Rumagit",
      content: "Hello",
    });
    const c1 = await owner.query(api.crm.getContact, {
      contactId: resUnresolved.contactId,
      workspaceId,
    });
    expect(c1.contact.phone).toBeUndefined();

    // 2. Simulate legacy contact whose phone was saved with raw LID digits
    await t.run(async (ctx) => {
      await ctx.db.patch("crmContacts", resUnresolved.contactId, {
        phone: "46853932503188",
      });
    });

    // Next inbound with resolved senderPhone heals the contact automatically
    await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "46853932503188@lid",
      senderPhone: "6282114071188",
      senderName: "Nico Rumagit",
      content: "Testing fixed number",
    });

    const cHealed = await owner.query(api.crm.getContact, {
      contactId: resUnresolved.contactId,
      workspaceId,
    });
    expect(cHealed.contact.phone).toBe("6282114071188");

    // 3. Team recognition uses senderPhone instead of @lid digits
    const agentId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "Sales Bot",
      description: "Sales rep bot",
    });
    await owner.mutation(api.channels.updateChannelConfig, {
      channelId,
      defaultAgentId: agentId,
      autoReplyEnabled: true,
      ignoreGroups: true,
      dailyLimitEnabled: false,
      dailyLimitCount: 100,
      scheduleEnabled: false,
      activeDays: [1, 2, 3, 4, 5],
      startHour: 9,
      endHour: 18,
      timezoneOffsetMinutes: 420,
      teamPhoneNumbers: ["6282114071188"],
    });

    const preparedTeam = await t.mutation(internal.channels.prepareInboundReply, {
      channelId,
      remoteJid: "46853932503188@lid",
      senderPhone: "6282114071188",
      isGroup: false,
      senderName: "Nico Rumagit",
      text: "Check today's leads",
    });
    expect(preparedTeam?.ok).toBe(true);
    if (preparedTeam?.ok) {
      expect(preparedTeam.trace.audience).toBe("internal");
    }
  });

  it("Phase 5A: tracks delivery statuses monotonically, enforces STOP/START opt-out, and manages templates", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner-5a",
      tokenIdentifier: "test|owner-5a",
      name: "Owner 5A",
      email: "owner5a@example.com",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Phase 5A Workspace",
    });
    const channelId = await owner.mutation(
      api.channels.createWorkspaceWhatsAppChannel,
      { workspaceId, label: "Sales WA" },
    );

    // 1. Inbound message + outbound human reply with delivery status tracking
    const inbound = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "6281234567890@s.whatsapp.net",
      senderName: "Budi",
      content: "Hi, interested in pricing",
    });
    expect(inbound.shouldAiReply).toBe(true);

    await owner.mutation(api.crm.sendHumanReply, {
      conversationId: inbound.conversationId,
      workspaceId,
      content: "Sure Budi, sending details!",
      externalMessageId: "wamid.123",
      deliveryStatus: "sent",
    });

    await t.mutation(internal.crm.updateMessageDeliveryStatus, {
      externalMessageId: "wamid.123",
      status: "delivered",
    });
    await t.mutation(internal.crm.updateMessageDeliveryStatus, {
      externalMessageId: "wamid.123",
      status: "read",
    });
    // Out-of-order older "sent" status must NOT downgrade "read"
    await t.mutation(internal.crm.updateMessageDeliveryStatus, {
      externalMessageId: "wamid.123",
      status: "sent",
    });

    const conv = await owner.query(api.crm.getConversation, {
      conversationId: inbound.conversationId,
      workspaceId,
    });
    const outboundMsg = conv.messages.find((m) => m.externalMessageId === "wamid.123");
    expect(outboundMsg?.deliveryStatus).toBe("read");
    expect(outboundMsg?.deliveredAt).toBeDefined();
    expect(outboundMsg?.readAt).toBeDefined();

    // 2. Opt-out via BERHENTI blocks AI replies and excludes from broadcasts
    const optOutRes = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "6281234567890@s.whatsapp.net",
      senderName: "Budi",
      content: "BERHENTI!",
    });
    expect(optOutRes.optedOut).toBe(true);
    expect(optOutRes.shouldAiReply).toBe(false);
    expect(optOutRes.optOutReply).toContain("START");

    const broadcastId = await owner.mutation(api.crm.createBroadcast, {
      workspaceId,
      name: "Promo Blast",
      channelId,
      messageTemplate: "Hi {{name}}, promo!",
    });
    const broadcasts = await owner.query(api.crm.listBroadcasts, { workspaceId });
    const createdBroadcast = broadcasts.find((b) => b._id === broadcastId);
    expect(createdBroadcast?.recipientCount).toBe(0);
    expect(createdBroadcast?.excludedOptOutCount).toBe(1);

    // Re-subscribe via START
    const optInRes = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "6281234567890@s.whatsapp.net",
      senderName: "Budi",
      content: "START",
    });
    expect(optInRes.optedOut).toBe(false);

    // 3. Templates CRUD & Sync
    const syncRes = await owner.mutation(api.crm.syncTemplates, {
      workspaceId,
      channelId,
    });
    expect(syncRes.seeded).toBeGreaterThanOrEqual(3);

    const tplId = await owner.mutation(api.crm.upsertTemplate, {
      workspaceId,
      name: "custom_followup",
      category: "utility",
      body: "Hi {{name}} from {{company}}, checking in!",
    });
    const templates = await owner.query(api.crm.listTemplates, { workspaceId });
    const customTpl = templates.find((tpl) => tpl._id === tplId);
    expect(customTpl?.variables).toEqual(["name", "company"]);

    await owner.mutation(api.crm.deleteTemplate, {
      templateId: tplId,
      workspaceId,
    });
    const afterDelete = await owner.query(api.crm.listTemplates, { workspaceId });
    expect(afterDelete.some((tpl) => tpl._id === tplId)).toBe(false);
  });

  it("Phase 5B: enrolls timed follow-up sequences, stops on reply, and attributes Won revenue to Company Brain", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "owner-5b",
      tokenIdentifier: "test|owner-5b",
      name: "Owner 5B",
      email: "owner5b@example.com",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Phase 5B Workspace",
    });
    const channelId = await owner.mutation(
      api.channels.createWorkspaceWhatsAppChannel,
      { workspaceId, label: "Growth WA" },
    );

    await owner.mutation(api.crm.ensureDefaults, { workspaceId });
    const pipelines = await owner.query(api.crm.listPipelines, { workspaceId });
    const pipeline = pipelines[0]!;

    // 1. Create Lead Form & submit a lead
    const formId = await owner.mutation(api.crm_intake.upsertLeadForm, {
      workspaceId,
      name: "Solar Quote Form",
      slug: "solar-quote-5b",
      pipelineId: pipeline._id,
      stageId: "new_lead",
      fields: [
        { id: "name", label: "Name", type: "text", required: true, mapTo: "name" },
        { id: "phone", label: "Phone", type: "phone", required: true, mapTo: "phone" },
      ],
      afterSubmitAction: "message",
      status: "active",
    });

    await t.mutation(api.crm_intake.submitPublicLeadForm, {
      slug: "solar-quote-5b",
      values: { name: "Sari", phone: "6281199887766" },
    });

    const contacts = await owner.query(api.crm.listContacts, { workspaceId });
    const sari = contacts.find((c) => c.name === "Sari")!;
    expect(sari.sourceFormId).toBe(formId);
    expect(sari.sourceFormName).toBe("Solar Quote Form");

    // Set deal value and move to Won -> attributes to Company Brain
    await owner.mutation(api.crm.updateContact, {
      contactId: sari._id,
      workspaceId,
      dealValue: 2500,
      currency: "USD",
    });
    await owner.mutation(api.crm.moveContactStage, {
      contactId: sari._id,
      stageId: "won",
      workspaceId,
    });

    const attribution = await owner.query(api.crm.getRevenueAttributionSummary, {
      workspaceId,
    });
    expect(attribution.totalWonDeals).toBe(1);
    expect(attribution.totalWonValue).toBe(2500);
    expect(attribution.bySource[0]?.sourceName).toBe("Solar Quote Form");

    const brainMemories = await t.run(async (ctx) =>
      ctx.db
        .query("companyMemories")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
        .collect(),
    );
    expect(
      brainMemories.some(
        (m) => m.text.includes("Won deal: Sari") && m.text.includes("Solar Quote Form"),
      ),
    ).toBe(true);

    // 2. Broadcast with timed follow-up sequence
    const broadcastId = await owner.mutation(api.crm.createBroadcast, {
      workspaceId,
      name: "Follow-up Blast",
      channelId,
      messageTemplate: "Hi [name], special offer!",
      followUpSteps: [
        { id: "step1", delayHours: 24, messageTemplate: "Checking in [name]!" },
        { id: "step2", delayHours: 48, messageTemplate: "Last call [name]!" },
      ],
    });

    await owner.mutation(api.crm.recordBroadcastStepResult, {
      broadcastId,
      workspaceId,
      delivered: true,
      contactId: sari._id,
    });

    let enrollments = await owner.query(api.crm.listSequenceEnrollments, {
      workspaceId,
    });
    expect(enrollments).toHaveLength(1);
    expect(enrollments[0]?.status).toBe("active");

    // Force enrollment due now and run cron processor
    await t.run(async (ctx) => {
      await ctx.db.patch("crmSequenceEnrollments", enrollments[0]!._id, {
        nextRunAt: new Date(Date.now() - 60_000).toISOString(),
      });
    });
    const seqRes = await t.mutation(internal.crm.processDueSequenceSteps, {});
    expect(seqRes.queued).toBe(1);

    const outbox = await t.run(async (ctx) =>
      ctx.db
        .query("crmWhatsappOutbox")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
        .collect(),
    );
    expect(outbox.some((o) => o.kind === "sequence_followup" && o.text === "Checking in Sari!")).toBe(true);

    // Inbound reply stops remaining sequence steps
    await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "6281199887766@s.whatsapp.net",
      senderName: "Sari",
      content: "Yes, send invoice please!",
    });
    enrollments = await owner.query(api.crm.listSequenceEnrollments, {
      workspaceId,
    });
    expect(enrollments[0]?.status).toBe("replied");
  });
});
