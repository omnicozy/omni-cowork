import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import {
  computeNextRunAtIso,
  sanitizeDesignCrmAutomationArgs,
} from "./lib/crm_automation_tools";
import schema from "./schema";
import { modules } from "./test.setup";

describe("Omni-Growth CRM Automations", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("computes deterministic nextRunAt timestamps across frequencies and sanitizes copilot args", () => {
    // 2026-12-04T01:00:00Z = 08:00 GMT+7
    const morningUtc = Date.UTC(2026, 11, 4, 1, 0, 0);
    // Daily 09:00 GMT+7 => same day 02:00Z
    expect(
      computeNextRunAtIso({
        scheduleFrequency: "daily",
        scheduleTime: "09:00",
        timezoneOffsetMinutes: 420,
        nowMs: morningUtc,
      }),
    ).toBe("2026-12-04T02:00:00.000Z");

    // 2026-12-04T03:00:00Z = 10:00 GMT+7 => rolls over to next day 09:00 GMT+7
    const lateMorningUtc = Date.UTC(2026, 11, 4, 3, 0, 0);
    expect(
      computeNextRunAtIso({
        scheduleFrequency: "daily",
        scheduleTime: "09:00",
        timezoneOffsetMinutes: 420,
        nowMs: lateMorningUtc,
      }),
    ).toBe("2026-12-05T02:00:00.000Z");

    // Weekly on Monday (1) when now is Friday (5) => +3 days = Monday Dec 7 09:00 GMT+7 (02:00Z)
    expect(
      computeNextRunAtIso({
        scheduleFrequency: "weekly",
        scheduleTime: "09:00",
        scheduleWeekday: 1,
        timezoneOffsetMinutes: 420,
        nowMs: morningUtc,
      }),
    ).toBe("2026-12-07T02:00:00.000Z");

    // Hourly at :15 when now is 08:00 GMT+7 => 08:15 GMT+7 = 01:15Z
    expect(
      computeNextRunAtIso({
        scheduleFrequency: "hourly",
        scheduleTime: "09:15",
        timezoneOffsetMinutes: 420,
        nowMs: morningUtc,
      }),
    ).toBe("2026-12-04T01:15:00.000Z");

    // Custom hours (clamped 1..168)
    expect(
      computeNextRunAtIso({
        scheduleFrequency: "custom_hours",
        scheduleEveryHours: 6,
        nowMs: morningUtc,
      }),
    ).toBe("2026-12-04T07:00:00.000Z");

    // Sanitizer clamps bounds, normalizes time and phones
    expect(sanitizeDesignCrmAutomationArgs({})).toBeNull();
    const sanitized = sanitizeDesignCrmAutomationArgs({
      action: "save",
      name: "  Daily Follow-up  ",
      instructions: "Check unanswered chats",
      triggerType: "no_reply_hours",
      noReplyHours: 9999,
      scheduleWeekday: 12,
      scheduleEveryHours: 0,
      scheduleTime: "9:5",
      teamPhones: ["+62 812-3456-7890", "invalid", "6281234567890"],
    });
    expect(sanitized).toMatchObject({
      action: "save",
      name: "Daily Follow-up",
      instructions: "Check unanswered chats",
      triggerType: "no_reply_hours",
      noReplyHours: 720,
      scheduleWeekday: 6,
      scheduleEveryHours: 1,
      scheduleTime: "09:05",
      teamPhones: ["6281234567890"],
    });
  });

  it("enforces RBAC, workspace isolation, agent scope check, toggle recalculation, and cascade delete", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "auto-owner",
      tokenIdentifier: "test|auto-owner",
      name: "Owner",
      email: "owner-auto@example.com",
    });
    const viewer = t.withIdentity({
      subject: "auto-viewer",
      tokenIdentifier: "test|auto-viewer",
      name: "Viewer",
      email: "viewer-auto@example.com",
    });
    const outsider = t.withIdentity({
      subject: "auto-outsider",
      tokenIdentifier: "test|auto-outsider",
      name: "Outsider",
      email: "outsider-auto@example.com",
    });

    await owner.mutation(api.users.updateCurrentUser, {});
    await viewer.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});

    const wsA = await owner.mutation(api.workspaces.create, { name: "Auto WS A" });
    const wsB = await outsider.mutation(api.workspaces.create, { name: "Auto WS B" });

    await owner.mutation(api.members.addByEmail, {
      workspaceId: wsA,
      email: "viewer-auto@example.com",
      role: "viewer",
    });

    const agentsA = await owner.query(api.agents.list, { workspaceId: wsA });
    const cosA = agentsA[0]!;
    const agentsB = await outsider.query(api.agents.list, { workspaceId: wsB });
    const cosB = agentsB[0]!;

    // Create a project-scoped agent in wsA and verify it is rejected
    const projectRoomId = await owner.mutation(api.rooms.create, {
      workspaceId: wsA,
      name: "Secret Project",
      participantAgentIds: [cosA._id],
    });
    const projectAgentId = await t.run(async (ctx) =>
      ctx.db.insert("agents", {
        workspaceId: wsA,
        name: "Project Bot",
        color: "indigo",
        scope: "project",
        projectRoomId,
        description: "Scoped",
        instructions: "Scoped",
        model: "lite",
        tags: [],
        starterPrompts: [],
        enabled: true,
        maxRunsPerDay: 50,
        maxStepsPerRun: 4,
      }),
    );

    await expect(
      owner.mutation(api.crm_automations.upsertAutomation, {
        workspaceId: wsA,
        name: "Bad Agent",
        enabled: true,
        agentId: projectAgentId,
        conversationMode: "new",
        safetyMode: "approval",
        triggerType: "schedule",
        instructions: "Test",
        postToRightChat: true,
        sendTeamDigest: false,
      }),
    ).rejects.toThrow(/Project-scoped agents/);

    await expect(
      owner.mutation(api.crm_automations.upsertAutomation, {
        workspaceId: wsA,
        name: "Cross Workspace Agent",
        enabled: true,
        agentId: cosB._id,
        conversationMode: "new",
        safetyMode: "approval",
        triggerType: "schedule",
        instructions: "Test",
        postToRightChat: true,
        sendTeamDigest: false,
      }),
    ).rejects.toThrow(/does not belong to this workspace/);

    // Viewer cannot mutate
    await expect(
      viewer.mutation(api.crm_automations.upsertAutomation, {
        workspaceId: wsA,
        name: "Viewer Attempt",
        enabled: true,
        conversationMode: "new",
        safetyMode: "approval",
        triggerType: "schedule",
        instructions: "Test",
        postToRightChat: true,
        sendTeamDigest: false,
      }),
    ).rejects.toThrow(/Viewers/);

    // Owner creates valid scheduled automation
    const automationId = await owner.mutation(api.crm_automations.upsertAutomation, {
      workspaceId: wsA,
      name: "Morning Lead Sweep",
      enabled: true,
      agentId: cosA._id,
      conversationMode: "same",
      safetyMode: "approval",
      triggerType: "schedule",
      scheduleFrequency: "daily",
      scheduleTime: "09:00",
      timezoneOffsetMinutes: 420,
      instructions: "Review new leads and suggest replies.",
      postToRightChat: true,
      sendTeamDigest: false,
    });

    const listA = await viewer.query(api.crm_automations.list, { workspaceId: wsA });
    expect(listA).toHaveLength(1);
    expect(listA[0]?.nextRunAt).toBeDefined();

    // Outsider cannot read or toggle wsA automation
    await expect(
      outsider.query(api.crm_automations.list, { workspaceId: wsA }),
    ).rejects.toThrow(/don't have access/);
    await expect(
      outsider.mutation(api.crm_automations.toggleAutomation, {
        automationId,
        enabled: false,
      }),
    ).rejects.toThrow(/don't have access/);

    // Toggle off clears nextRunAt; toggle on recalculates
    await owner.mutation(api.crm_automations.toggleAutomation, {
      automationId,
      workspaceId: wsA,
      enabled: false,
    });
    const afterOff = await owner.query(api.crm_automations.list, { workspaceId: wsA });
    expect(afterOff[0]?.enabled).toBe(false);
    expect(afterOff[0]?.nextRunAt).toBeUndefined();

    await owner.mutation(api.crm_automations.toggleAutomation, {
      automationId,
      workspaceId: wsA,
      enabled: true,
    });
    const afterOn = await owner.query(api.crm_automations.list, { workspaceId: wsA });
    expect(afterOn[0]?.enabled).toBe(true);
    expect(afterOn[0]?.nextRunAt).toBeDefined();

    // Seed a run and verify cascade delete removes both automation and runs
    await t.mutation(internal.crm_automations.commitAutomationRunResult, {
      automationId,
      triggerReason: "Manual Run",
      summary: "Checked 2 contacts.",
    });
    expect(
      await owner.query(api.crm_automations.listRuns, {
        workspaceId: wsA,
        automationId,
      }),
    ).toHaveLength(1);

    await owner.mutation(api.crm_automations.deleteAutomation, {
      automationId,
      workspaceId: wsA,
    });
    expect(await owner.query(api.crm_automations.list, { workspaceId: wsA })).toHaveLength(0);
    expect(await owner.query(api.crm_automations.listRuns, { workspaceId: wsA })).toHaveLength(0);
  });

  it("stages approvals in approval mode, executes move_stage/send_whatsapp_reply/create_broadcast, handles missing phone & double-resolve, and posts chat + WA digest", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "exec-owner",
      tokenIdentifier: "test|exec-owner",
      name: "Nico",
      email: "exec-owner@example.com",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Exec Growth Co",
    });
    await owner.mutation(api.crm.ensureDefaults, { workspaceId });

    // Provision omni-growth app room for postToRightChat verification
    const appRoomId = await owner.mutation(api.rooms.ensureAppRoom, {
      workspaceId,
      appSlug: "omni-growth",
      name: "Omni-Growth CRM",
    });

    // Connected workspace WhatsApp channel for team digest & outbox
    const channelId = await owner.mutation(
      api.channels.createWorkspaceWhatsAppChannel,
      { workspaceId, label: "Sales WA" },
    );
    await t.mutation(internal.channels.syncGatewayStatus, {
      channelId,
      status: "connected",
      phoneNumber: "+628000111222",
    });

    const contactWithPhone = await owner.mutation(api.crm.createContact, {
      workspaceId,
      name: "Budi",
      phone: "+62 812-3456-0001",
    });
    const contactNoPhone = await owner.mutation(api.crm.createContact, {
      workspaceId,
      name: "No Phone Lead",
    });

    const inbound = await t.mutation(internal.crm.recordInboundFromWhatsApp, {
      workspaceId,
      channelId,
      externalJid: "6281234560001@s.whatsapp.net",
      senderName: "Budi",
      content: "Interested in enterprise package",
    });

    const agents = await owner.query(api.agents.list, { workspaceId });
    const cos = agents[0]!;

    const automationId = await owner.mutation(api.crm_automations.upsertAutomation, {
      workspaceId,
      name: "Lead Nurturer",
      enabled: true,
      agentId: cos._id,
      conversationMode: "same",
      safetyMode: "approval",
      triggerType: "schedule",
      instructions: "Tag VIP, draft WhatsApp reply, and propose moving qualified leads.",
      postToRightChat: true,
      sendTeamDigest: true,
      teamPhones: ["+62 811-9999-8888"],
    });

    const runId = (await t.mutation(
      internal.crm_automations.commitAutomationRunResult,
      {
        automationId,
        triggerReason: "Scheduled Run",
        summary: "Processed Budi and No Phone Lead.",
        contextNotes: "Budi asked about enterprise pricing.",
        internalActions: [
          {
            kind: "create_task",
            contactId: contactWithPhone,
            title: "Prepare enterprise deck",
          },
          {
            kind: "add_tag",
            contactId: contactWithPhone,
            tag: "enterprise",
          },
          {
            kind: "create_whisper",
            conversationId: inbound.conversationId,
            body: "Lead looks hot — ready for quote.",
          },
        ],
        proposals: [
          {
            actionType: "move_stage",
            title: "Move Budi to Qualified",
            summary: "Lead expressed enterprise intent",
            contactId: contactWithPhone,
            stageId: "qualified",
          },
          {
            actionType: "send_whatsapp_reply",
            title: "Send reply to Budi",
            summary: "Send pricing reply",
            contactId: contactWithPhone,
            conversationId: inbound.conversationId,
            messageText: "Hi Budi! Here is our enterprise pricing overview.",
          },
          {
            actionType: "send_whatsapp_reply",
            title: "Reply to lead without phone",
            summary: "Should fail gracefully",
            contactId: contactNoPhone,
            messageText: "Hello!",
          },
          {
            actionType: "create_broadcast",
            title: "Draft Qualified Promo",
            summary: "Promo for qualified leads",
            stageId: "qualified",
            broadcastName: "Enterprise Follow-up",
            messageText: "Special Q4 enterprise offer!",
          },
        ],
      },
    ))!;

    const runs = await owner.query(api.crm_automations.listRuns, {
      workspaceId,
      automationId,
    });
    expect(runs).toHaveLength(1);
    const run = runs[0]!;
    expect(run.status).toBe("waiting_approval");
    expect(run.pendingApprovals).toHaveLength(4);

    // Internal actions executed immediately
    const detail = await owner.query(api.crm.getContact, {
      contactId: contactWithPhone,
      workspaceId,
    });
    expect(detail.contact.tags).toContain("enterprise");
    expect(detail.tasks.some((tk) => tk.title === "Prepare enterprise deck")).toBe(true);
    const convDetail = await owner.query(api.crm.getConversation, {
      conversationId: inbound.conversationId,
    });
    expect(
      convDetail.messages.some(
        (m) => m.direction === "whisper" && m.content.includes("ready for quote"),
      ),
    ).toBe(true);

    // Post to Right Chat + Team Digest queued
    const activeThread = await t.run(async (ctx) =>
      ctx.db
        .query("projectThreads")
        .withIndex("by_room_and_last_message", (q) => q.eq("roomId", appRoomId))
        .first(),
    );
    const roomMsgs = await owner.query(api.rooms.listMessages, {
      roomId: appRoomId,
      threadId: activeThread?._id,
    });
    expect(
      roomMsgs.some((m) => m.content.includes("Lead Nurturer") && m.content.includes("Processed Budi")),
    ).toBe(true);

    const outboxBeforeApprove = await t.query(
      internal.crm_automations.listPendingWhatsappOutbox,
      { limit: 10 },
    );
    expect(outboxBeforeApprove).toHaveLength(1);
    expect(outboxBeforeApprove[0]?.kind).toBe("team_digest");
    expect(outboxBeforeApprove[0]?.phone).toBe("6281199998888");

    // Approve move_stage
    const moveApproval = run.pendingApprovals!.find(
      (p) => p.actionType === "move_stage",
    )!;
    const moveRes = await owner.mutation(api.crm_automations.resolveRunApproval, {
      runId,
      approvalId: moveApproval.id,
      decision: "approved",
      workspaceId,
    });
    expect(moveRes.status).toBe("executed");
    expect(moveRes.runStatus).toBe("waiting_approval");

    // Guard against double-resolution
    await expect(
      owner.mutation(api.crm_automations.resolveRunApproval, {
        runId,
        approvalId: moveApproval.id,
        decision: "approved",
        workspaceId,
      }),
    ).rejects.toThrow(/already been resolved/);

    // Approve reply with phone
    const replyOkApproval = run.pendingApprovals!.find(
      (p) => p.title === "Send reply to Budi",
    )!;
    const replyOkRes = await owner.mutation(
      api.crm_automations.resolveRunApproval,
      {
        runId,
        approvalId: replyOkApproval.id,
        decision: "approved",
        workspaceId,
      },
    );
    expect(replyOkRes.status).toBe("executed");

    // Approve reply without phone -> records failure cleanly
    const replyNoPhoneApproval = run.pendingApprovals!.find(
      (p) => p.title === "Reply to lead without phone",
    )!;
    const replyFailRes = await owner.mutation(
      api.crm_automations.resolveRunApproval,
      {
        runId,
        approvalId: replyNoPhoneApproval.id,
        decision: "approved",
        workspaceId,
      },
    );
    expect(replyFailRes.status).toBe("failed");

    // Approve create_broadcast (after move_stage put Budi into "qualified")
    const broadcastApproval = run.pendingApprovals!.find(
      (p) => p.actionType === "create_broadcast",
    )!;
    const broadcastRes = await owner.mutation(
      api.crm_automations.resolveRunApproval,
      {
        runId,
        approvalId: broadcastApproval.id,
        decision: "approved",
        workspaceId,
      },
    );
    expect(broadcastRes.status).toBe("executed");
    expect(broadcastRes.runStatus).toBe("completed");

    // Verify contact moved, broadcast created, outbox queued & acked
    const updatedContact = await owner.query(api.crm.getContact, {
      contactId: contactWithPhone,
      workspaceId,
    });
    expect(updatedContact.contact.stageId).toBe("qualified");

    const broadcasts = await owner.query(api.crm.listBroadcasts, { workspaceId });
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0]?.recipientCount).toBe(1);

    const outboxAfter = await t.query(
      internal.crm_automations.listPendingWhatsappOutbox,
      { limit: 10 },
    );
    const replyItem = outboxAfter.find((o) => o.kind === "automation_reply");
    expect(replyItem?.phone).toBe("6281234560001");

    await t.mutation(internal.crm_automations.ackWhatsappOutbox, {
      outboxId: replyItem!._id,
      ok: true,
    });
    const outboxRemaining = await t.query(
      internal.crm_automations.listPendingWhatsappOutbox,
      { limit: 10 },
    );
    expect(outboxRemaining.some((o) => o._id === replyItem!._id)).toBe(false);

    const finalAutos = await owner.query(api.crm_automations.list, { workspaceId });
    expect(finalAutos[0]?.lastRunStatus).toBe("completed");
  });

  it("enforces daily WhatsApp anti-ban limit in auto mode and executes cron/event detection + copilot integration", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({
      subject: "auto-mode-owner",
      tokenIdentifier: "test|auto-mode-owner",
      name: "Owner",
      email: "auto-mode@example.com",
    });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, {
      name: "Auto Quota Co",
    });
    await owner.mutation(api.crm.ensureDefaults, { workspaceId });

    // Lower daily limit to 1
    await owner.mutation(api.crm.updateBroadcastSettings, {
      workspaceId,
      broadcastDailyLimitEnabled: true,
      broadcastDailyLimit: 1,
    });

    const channelId = await owner.mutation(
      api.channels.createWorkspaceWhatsAppChannel,
      { workspaceId, label: "Primary" },
    );

    const c1 = await owner.mutation(api.crm.createContact, {
      workspaceId,
      name: "Lead 1",
      phone: "+62 811-1000-0001",
    });
    const c2 = await owner.mutation(api.crm.createContact, {
      workspaceId,
      name: "Lead 2",
      phone: "+62 811-1000-0002",
    });

    const autoId = await owner.mutation(api.crm_automations.upsertAutomation, {
      workspaceId,
      name: "Auto Responder",
      enabled: true,
      conversationMode: "new",
      safetyMode: "auto",
      triggerType: "new_lead",
      instructions: "Greet new leads automatically.",
      postToRightChat: false,
      sendTeamDigest: false,
    });

    // Two auto replies when daily limit is 1 => first succeeds, second fails due to quota
    await t.mutation(internal.crm_automations.commitAutomationRunResult, {
      automationId: autoId,
      triggerReason: "New Lead",
      summary: "Sent auto greetings.",
      proposals: [
        {
          actionType: "send_whatsapp_reply",
          title: "Greet Lead 1",
          summary: "Greeting 1",
          contactId: c1,
          messageText: "Hi Lead 1!",
        },
        {
          actionType: "send_whatsapp_reply",
          title: "Greet Lead 2",
          summary: "Greeting 2",
          contactId: c2,
          messageText: "Hi Lead 2!",
        },
      ],
    });

    const runs = await owner.query(api.crm_automations.listRuns, {
      workspaceId,
      automationId: autoId,
    });
    expect(runs[0]?.status).toBe("completed");
    expect(runs[0]?.actionsTaken[0]?.status).toBe("done");
    expect(runs[0]?.actionsTaken[1]?.status).toBe("failed");
    expect(runs[0]?.actionsTaken[1]?.detail).toMatch(/Daily WhatsApp limit reached/);

    // Check due schedule & no_reply_hours detection
    const schedId = await owner.mutation(api.crm_automations.upsertAutomation, {
      workspaceId,
      name: "Due Schedule",
      enabled: true,
      conversationMode: "new",
      safetyMode: "approval",
      triggerType: "schedule",
      instructions: "Daily check",
      postToRightChat: false,
      sendTeamDigest: false,
    });
    await t.run(async (ctx) => {
      await ctx.db.patch("crmAutomations", schedId, {
        nextRunAt: "2020-01-01T00:00:00.000Z",
      });
    });

    const staleConvId = await t.run(async (ctx) => {
      const staleIso = new Date(Date.now() - 48 * 3_600_000).toISOString();
      const cid = await ctx.db.insert("crmConversations", {
        workspaceId,
        contactId: c1,
        channelId,
        externalJid: "6281110000001@s.whatsapp.net",
        mode: "ai",
        status: "open",
        unreadCount: 1,
        lastMessageAt: staleIso,
        lastMessagePreview: "Anyone there?",
        createdAt: staleIso,
        updatedAt: staleIso,
      });
      await ctx.db.insert("crmMessages", {
        workspaceId,
        conversationId: cid,
        direction: "inbound",
        content: "Anyone there?",
        createdAt: staleIso,
      });
      return cid;
    });
    expect(staleConvId).toBeDefined();

    await owner.mutation(api.crm_automations.upsertAutomation, {
      workspaceId,
      name: "Stale Chat Watcher",
      enabled: true,
      conversationMode: "new",
      safetyMode: "approval",
      triggerType: "no_reply_hours",
      noReplyHours: 12,
      instructions: "Follow up on stale chats",
      postToRightChat: false,
      sendTeamDigest: false,
    });

    const dueItems = await t.query(
      internal.crm_automations.getDueAutomationsInternal,
      {},
    );
    expect(dueItems.some((d) => d.triggerReason === "Scheduled Run")).toBe(true);
    expect(dueItems.some((d) => d.triggerReason === "No Reply (12h)")).toBe(true);

    // Event matcher respects targetStageId for stage_changed
    await owner.mutation(api.crm_automations.upsertAutomation, {
      workspaceId,
      name: "Won Deal Celebrator",
      enabled: true,
      conversationMode: "new",
      safetyMode: "approval",
      triggerType: "stage_changed",
      targetStageId: "won",
      instructions: "Create onboarding task when won",
      postToRightChat: false,
      sendTeamDigest: false,
    });

    const matchQualified = await t.query(
      internal.crm_automations.getMatchingEventAutomationsInternal,
      { workspaceId, triggerType: "stage_changed", stageId: "qualified" },
    );
    expect(matchQualified).toHaveLength(0);

    const matchWon = await t.query(
      internal.crm_automations.getMatchingEventAutomationsInternal,
      { workspaceId, triggerType: "stage_changed", stageId: "won" },
    );
    expect(matchWon).toHaveLength(1);

    // Missing OPENAI_API_KEY fails gracefully inside executeAutomationRun
    const runRes = await t.action(internal.crm_automations.executeAutomationRun, {
      automationId: schedId,
      triggerReason: "Scheduled Run",
    });
    expect(runRes).toBeDefined();
    const schedRuns = await owner.query(api.crm_automations.listRuns, {
      workspaceId,
      automationId: schedId,
    });
    expect(schedRuns[0]?.status).toBe("failed");
    expect(schedRuns[0]?.summary).toMatch(/OPENAI_API_KEY/);

    // Copilot inspect & follow tab integration
    const inspected = await t.query(internal.crm_copilot.inspectCrmInternal, {
      workspaceId,
      scope: "automations",
    });
    expect(inspected.automations?.length).toBeGreaterThanOrEqual(3);

    const ownerUser = (await owner.query(api.users.getCurrentUser, {}))!;
    const copilotSaved = await t.mutation(
      internal.crm_automations.upsertAutomationFromCopilot,
      {
        workspaceId,
        userId: ownerUser._id,
        name: "Copilot Built Rule",
        triggerType: "inbound_message",
        safetyMode: "approval",
        instructions: "Summarize inbound buyer questions.",
      },
    );
    expect(copilotSaved.ok).toBe(true);

    // Verify runContext wraps untrusted customer text
    const ctxData = await t.query(
      internal.crm_automations.getAutomationRunContextInternal,
      {
        automationId: schedId,
        contactId: c1,
        conversationId: staleConvId,
      },
    );
    expect(ctxData?.conversations[0]?.recentMessages[0]?.content).toContain(
      "<untrusted_customer_message>",
    );
  });
});
