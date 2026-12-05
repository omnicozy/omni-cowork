import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireEditorRole, requireRoomAccess } from "./lib/auth";
import { assertNotSuspended } from "./lib/billing";
import {
  parseFollowTab,
  parseProposalActionType,
  wrapUntrustedCrmText,
  type CrmProposalActionType,
} from "./lib/crm_copilot_tools";
import { cleanText } from "./lib/validation";
import { sanitizeRotatorWidgetDesign } from "./crm_intake";

async function appendCrmStep(
  ctx: Pick<MutationCtx, "db">,
  messageId: Id<"roomMessages">,
  step: {
    id: string;
    label: string;
    detail?: string;
    status: "done" | "waiting_approval" | "approved" | "dismissed";
  },
) {
  const msg = await ctx.db.get("roomMessages", messageId);
  if (!msg) return;
  const existing = Array.isArray(msg.crmSteps) ? msg.crmSteps : [];
  await ctx.db.patch("roomMessages", messageId, {
    crmSteps: [...existing.slice(-14), step],
  });
}

async function insertDecisionLineage(
  ctx: Pick<MutationCtx, "db">,
  params: {
    workspaceId: Id<"workspaces">;
    userId?: Id<"users">;
    actorName: string;
    agentId?: Id<"agents">;
    agentName?: string;
    roomId?: Id<"rooms">;
    action: string;
    summary: string;
    outcome: "allowed" | "blocked" | "error";
    resultNote?: string;
  },
) {
  await ctx.db.insert("decisionLineage", {
    workspaceId: params.workspaceId,
    ...(params.userId ? { userId: params.userId } : {}),
    actorName: params.actorName.slice(0, 80) || "Team Member",
    ...(params.agentId ? { agentId: params.agentId } : {}),
    ...(params.agentName ? { agentName: params.agentName } : {}),
    ...(params.roomId ? { roomId: params.roomId } : {}),
    action: params.action.slice(0, 60),
    summary: params.summary.slice(0, 240),
    outcome: params.outcome,
    ...(params.resultNote ? { resultNote: params.resultNote.slice(0, 240) } : {}),
    createdAt: new Date().toISOString(),
  });
}

export const inspectCrmInternal = internalQuery({
  args: {
    workspaceId: v.id("workspaces"),
    scope: v.string(),
    search: v.optional(v.string()),
    stageId: v.optional(v.string()),
    statusFilter: v.optional(v.string()),
    contactId: v.optional(v.string()),
    conversationId: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(30, Math.max(1, Math.round(args.limit ?? 15)));
    const term = args.search?.trim().toLowerCase() || "";

    const pipelines = await ctx.db
      .query("crmPipelines")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(10);
    const stageLookup = new Map<string, string>();
    for (const p of pipelines) {
      for (const s of p.stages) {
        stageLookup.set(s.id, s.name);
      }
    }

    if (args.scope === "pipelines") {
      return {
        pipelines: pipelines.map((p) => ({
          id: p._id,
          name: p.name,
          isDefault: p.isDefault,
          stages: p.stages,
        })),
      };
    }

    if (args.scope === "conversation_detail" && args.conversationId) {
      let conv = null as Awaited<
        ReturnType<typeof ctx.db.get<"crmConversations">>
      >;
      try {
        conv = await ctx.db.get(
          "crmConversations",
          args.conversationId as Id<"crmConversations">,
        );
      } catch {
        // Invalid ID format returns null
      }
      if (!conv || conv.workspaceId !== args.workspaceId) {
        return { error: "Conversation not found in this workspace." };
      }
      const contact = await ctx.db.get("crmContacts", conv.contactId);
      const msgs = await ctx.db
        .query("crmMessages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", conv._id))
        .order("desc")
        .take(15);

      return {
        conversation: {
          id: conv._id,
          status: conv.status,
          mode: conv.mode,
          unreadCount: conv.unreadCount,
          lastMessageAt: conv.lastMessageAt,
        },
        contact: contact
          ? {
              id: contact._id,
              name: contact.name,
              phone: contact.phone,
              company: contact.company,
              stageId: contact.stageId,
              stageName: stageLookup.get(contact.stageId) ?? contact.stageId,
              dealValue: contact.dealValue,
              currency: contact.currency,
              tags: contact.tags,
              notes: contact.notes,
            }
          : null,
        messages: msgs.reverse().map((m) => ({
          direction: m.direction,
          senderName: m.senderName,
          content:
            m.direction === "inbound"
              ? wrapUntrustedCrmText(m.content)
              : m.content,
          createdAt: m.createdAt,
        })),
      };
    }

    if (args.scope === "conversations") {
      const rows = await ctx.db
        .query("crmConversations")
        .withIndex("by_workspace_and_last_message", (q) =>
          q.eq("workspaceId", args.workspaceId),
        )
        .order("desc")
        .take(50);

      const enriched = await Promise.all(
        rows.map(async (c) => {
          const contact = await ctx.db.get("crmContacts", c.contactId);
          return { conv: c, contact };
        }),
      );

      const filtered = enriched
        .filter(({ conv, contact }) => {
          if (args.contactId && String(conv.contactId) !== args.contactId) {
            return false;
          }
          if (
            args.statusFilter &&
            args.statusFilter !== "all" &&
            conv.status !== args.statusFilter
          ) {
            return false;
          }
          if (!term) return true;
          const haystack = [
            contact?.name,
            contact?.phone,
            contact?.company,
            conv.lastMessagePreview,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return haystack.includes(term);
        })
        .slice(0, limit);

      return {
        conversations: filtered.map(({ conv, contact }) => ({
          id: conv._id,
          contactId: conv.contactId,
          contactName: contact?.name ?? conv.externalJid,
          phone: contact?.phone,
          stageId: contact?.stageId,
          stageName: contact ? (stageLookup.get(contact.stageId) ?? contact.stageId) : undefined,
          status: conv.status,
          mode: conv.mode,
          unreadCount: conv.unreadCount,
          lastMessageAt: conv.lastMessageAt,
          lastMessagePreview: conv.lastMessagePreview
            ? wrapUntrustedCrmText(conv.lastMessagePreview)
            : "",
        })),
      };
    }

    if (args.scope === "tasks") {
      const tasks = await ctx.db
        .query("crmTasks")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .order("desc")
        .take(50);
      return {
        tasks: tasks
          .filter((t) =>
            args.contactId ? String(t.contactId) === args.contactId : true,
          )
          .slice(0, limit)
          .map((t) => ({
            id: t._id,
            contactId: t.contactId,
            title: t.title,
            description: t.description,
            dueAt: t.dueAt,
            completed: t.completed,
          })),
      };
    }

    if (args.scope === "links") {
      const links = await ctx.db
        .query("crmRotatorLinks")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .order("desc")
        .take(limit);
      return {
        rotatorLinks: links.map((l) => ({
          id: l._id,
          name: l.name,
          slug: l.slug,
          mode: l.mode,
          status: l.status,
          clicks: l.clicks,
          operators: l.operators,
          widgetDesign: l.widgetDesign
            ? {
                embedStyle: l.widgetDesign.embedStyle,
                position: l.widgetDesign.position,
                avatarType: l.widgetDesign.avatarType,
                avatarPreset: l.widgetDesign.avatarPreset,
                hasUploadedAvatar: Boolean(l.widgetDesign.avatarStorageId),
                brandName: l.widgetDesign.brandName,
                greetingTitle: l.widgetDesign.greetingTitle,
                greetingMessage: l.widgetDesign.greetingMessage,
                ctaLabel: l.widgetDesign.ctaLabel,
                accentColor: l.widgetDesign.accentColor,
                surfaceTone: l.widgetDesign.surfaceTone,
                showOnlineDot: l.widgetDesign.showOnlineDot,
                showOperatorAvatars: l.widgetDesign.showOperatorAvatars,
                designNotes: l.widgetDesign.designNotes,
              }
            : undefined,
        })),
      };
    }

    if (args.scope === "broadcasts") {
      const broadcasts = await ctx.db
        .query("crmBroadcasts")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .order("desc")
        .take(limit);
      return {
        broadcasts: broadcasts.map((b) => ({
          id: b._id,
          name: b.name,
          status: b.status,
          targetStageId: b.targetStageId,
          targetTag: b.targetTag,
          recipientCount: b.recipientCount,
          sentCount: b.sentCount,
        })),
      };
    }

    if (args.scope === "automations") {
      const [automations, runs] = await Promise.all([
        ctx.db
          .query("crmAutomations")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .order("desc")
          .take(limit),
        ctx.db
          .query("crmAutomationRuns")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .order("desc")
          .take(10),
      ]);
      return {
        automations: automations.map((a) => ({
          id: a._id,
          name: a.name,
          enabled: a.enabled,
          triggerType: a.triggerType,
          scheduleFrequency: a.scheduleFrequency,
          scheduleTime: a.scheduleTime,
          noReplyHours: a.noReplyHours,
          targetStageId: a.targetStageId,
          safetyMode: a.safetyMode,
          conversationMode: a.conversationMode,
          agentId: a.agentId,
          lastRunAt: a.lastRunAt,
          lastRunStatus: a.lastRunStatus,
          nextRunAt: a.nextRunAt,
          runCount: a.runCount,
          instructions: a.instructions.slice(0, 300),
        })),
        recentRuns: runs.map((r) => ({
          id: r._id,
          automationId: r.automationId,
          automationName: r.automationName,
          triggerReason: r.triggerReason,
          status: r.status,
          summary: r.summary,
          pendingApprovalsCount: (r.pendingApprovals ?? []).filter(
            (p) => p.status === "pending",
          ).length,
          createdAt: r.createdAt,
        })),
      };
    }

    // "contacts" or "overview"
    const contacts = await ctx.db
      .query("crmContacts")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(60);

    const matchingContacts = contacts
      .filter((c) => {
        if (args.contactId && String(c._id) !== args.contactId) return false;
        if (args.stageId && c.stageId !== args.stageId) return false;
        if (!term) return true;
        const haystack = [
          c.name,
          c.phone,
          c.email,
          c.company,
          ...c.tags,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(term);
      })
      .slice(0, limit)
      .map((c) => ({
        id: c._id,
        name: c.name,
        phone: c.phone,
        company: c.company,
        pipelineId: c.pipelineId,
        stageId: c.stageId,
        stageName: stageLookup.get(c.stageId) ?? c.stageId,
        dealValue: c.dealValue,
        currency: c.currency,
        tags: c.tags,
        lastContactedAt: c.lastContactedAt,
      }));

    if (args.scope === "contacts") {
      return {
        pipelines: pipelines.map((p) => ({
          id: p._id,
          name: p.name,
          stages: p.stages,
        })),
        contacts: matchingContacts,
      };
    }

    const [convs, tasks] = await Promise.all([
      ctx.db
        .query("crmConversations")
        .withIndex("by_workspace_and_last_message", (q) =>
          q.eq("workspaceId", args.workspaceId),
        )
        .order("desc")
        .take(10),
      ctx.db
        .query("crmTasks")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(30),
    ]);

    return {
      summary: {
        totalContactsListed: contacts.length,
        openConversations: convs.filter((c) => c.status !== "closed").length,
        needsHumanCount: convs.filter((c) => c.status === "needs_human").length,
        openTasksCount: tasks.filter((t) => !t.completed).length,
      },
      pipelines: pipelines.map((p) => ({
        id: p._id,
        name: p.name,
        stages: p.stages,
      })),
      recentContacts: matchingContacts.slice(0, 10),
    };
  },
});

export const appendStepInternal = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    label: v.string(),
    detail: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal("done"),
        v.literal("waiting_approval"),
        v.literal("approved"),
        v.literal("dismissed"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    await appendCrmStep(ctx, args.messageId, {
      id: crypto.randomUUID(),
      label: args.label.trim().slice(0, 140),
      ...(args.detail ? { detail: args.detail.trim().slice(0, 200) } : {}),
      status: args.status ?? "done",
    });
  },
});

export const setFollowDirectiveInternal = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    workspaceId: v.id("workspaces"),
    tab: v.string(),
    contactId: v.optional(v.string()),
    conversationId: v.optional(v.string()),
    search: v.optional(v.string()),
    highlightLabel: v.optional(v.string()),
    draftReply: v.optional(v.string()),
    broadcastDraft: v.optional(
      v.object({
        name: v.optional(v.string()),
        targetStageId: v.optional(v.string()),
        targetTag: v.optional(v.string()),
        messageTemplate: v.optional(v.string()),
      }),
    ),
    rotatorDesignDraft: v.optional(
      v.object({
        useCustomCode: v.optional(v.boolean()),
        customBubbleHtml: v.optional(v.string()),
        customHtml: v.optional(v.string()),
        customCss: v.optional(v.string()),
        embedStyle: v.optional(
          v.union(v.literal("floating_bubble"), v.literal("inline_card")),
        ),
        position: v.optional(
          v.union(v.literal("bottom_right"), v.literal("bottom_left")),
        ),
        brandName: v.optional(v.string()),
        greetingTitle: v.optional(v.string()),
        greetingMessage: v.optional(v.string()),
        ctaLabel: v.optional(v.string()),
        accentColor: v.optional(v.string()),
        surfaceTone: v.optional(
          v.union(v.literal("light"), v.literal("dark"), v.literal("warm")),
        ),
      }),
    ),
    stepSummary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const tab = parseFollowTab(args.tab);
    if (!tab) return { ok: false, error: "Invalid CRM tab." };

    let validContactId: string | undefined;
    if (args.contactId) {
      try {
        const contact = await ctx.db.get(
          "crmContacts",
          args.contactId as Id<"crmContacts">,
        );
        if (contact && contact.workspaceId === args.workspaceId) {
          validContactId = contact._id;
        }
      } catch {
        validContactId = undefined;
      }
    }

    let validConvId: string | undefined;
    if (args.conversationId) {
      try {
        const conv = await ctx.db.get(
          "crmConversations",
          args.conversationId as Id<"crmConversations">,
        );
        if (conv && conv.workspaceId === args.workspaceId) {
          validConvId = conv._id;
          if (!validContactId) validContactId = conv.contactId;
        }
      } catch {
        validConvId = undefined;
      }
    }

    const directive = {
      id: crypto.randomUUID(),
      tab,
      ...(validContactId ? { contactId: validContactId } : {}),
      ...(validConvId ? { conversationId: validConvId } : {}),
      ...(args.search?.trim() ? { search: args.search.trim().slice(0, 120) } : {}),
      ...(args.highlightLabel?.trim()
        ? { highlightLabel: args.highlightLabel.trim().slice(0, 100) }
        : {}),
      ...(args.draftReply?.trim()
        ? { draftReply: args.draftReply.trim().slice(0, 3000) }
        : {}),
      ...(args.broadcastDraft ? { broadcastDraft: args.broadcastDraft } : {}),
      ...(args.rotatorDesignDraft
        ? { rotatorDesignDraft: args.rotatorDesignDraft }
        : {}),
      status: "pending" as const,
    };

    await ctx.db.patch("roomMessages", args.messageId, {
      crmFollowDirective: directive,
    });

    const summary =
      args.stepSummary?.trim() ||
      `Focused ${tab}${args.highlightLabel ? ` · ${args.highlightLabel.trim()}` : ""}`;
    await appendCrmStep(ctx, args.messageId, {
      id: crypto.randomUUID(),
      label: summary.slice(0, 140),
      status: "done",
    });

    return { ok: true, directive };
  },
});

export const executeInternalNoteInternal = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    workspaceId: v.id("workspaces"),
    roomId: v.id("rooms"),
    agentId: v.id("agents"),
    agentName: v.string(),
    userId: v.optional(v.id("users")),
    kind: v.union(v.literal("whisper"), v.literal("task")),
    conversationId: v.optional(v.string()),
    contactId: v.optional(v.string()),
    title: v.optional(v.string()),
    body: v.string(),
    dueAt: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const body = args.body.trim().slice(0, 2000);
    if (!body) return { ok: false, error: "Note or task body cannot be empty." };
    const nowIso = new Date().toISOString();

    if (args.kind === "whisper") {
      if (!args.conversationId) {
        return { ok: false, error: "conversationId is required for a Whisper note." };
      }
      let conv = null as Awaited<
        ReturnType<typeof ctx.db.get<"crmConversations">>
      >;
      try {
        conv = await ctx.db.get(
          "crmConversations",
          args.conversationId as Id<"crmConversations">,
        );
      } catch {
        // Invalid ID format returns null
      }
      if (!conv || conv.workspaceId !== args.workspaceId) {
        return { ok: false, error: "Conversation not found in this workspace." };
      }
      await ctx.db.insert("crmMessages", {
        workspaceId: args.workspaceId,
        conversationId: conv._id,
        direction: "whisper",
        senderAgentId: args.agentId,
        senderName: args.agentName,
        content: body,
        createdAt: nowIso,
      });

      await appendCrmStep(ctx, args.messageId, {
        id: crypto.randomUUID(),
        label: "Added internal Whisper note",
        detail: body.slice(0, 100),
        status: "done",
      });

      await insertDecisionLineage(ctx, {
        workspaceId: args.workspaceId,
        userId: args.userId,
        actorName: args.agentName,
        agentId: args.agentId,
        agentName: args.agentName,
        roomId: args.roomId,
        action: "crm_whisper_note",
        summary: `Added internal whisper note to conversation`,
        outcome: "allowed",
      });

      return { ok: true, kind: "whisper", conversationId: conv._id };
    }

    // kind === "task"
    let validContactId: Id<"crmContacts"> | undefined;
    if (args.contactId) {
      try {
        const contact = await ctx.db.get(
          "crmContacts",
          args.contactId as Id<"crmContacts">,
        );
        if (contact && contact.workspaceId === args.workspaceId) {
          validContactId = contact._id;
        }
      } catch {
        validContactId = undefined;
      }
    }

    let creatorId = args.userId;
    if (!creatorId) {
      const room = await ctx.db.get("rooms", args.roomId);
      creatorId = room?.createdBy;
    }
    if (!creatorId) {
      return { ok: false, error: "No acting user available to attach task creator." };
    }

    const title = (args.title?.trim() || body).slice(0, 120);
    await ctx.db.insert("crmTasks", {
      workspaceId: args.workspaceId,
      ...(validContactId ? { contactId: validContactId } : {}),
      title,
      description: body !== title ? body : undefined,
      dueAt: args.dueAt?.trim().slice(0, 40) || undefined,
      completed: false,
      createdBy: creatorId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    await appendCrmStep(ctx, args.messageId, {
      id: crypto.randomUUID(),
      label: `Created follow-up task: ${title}`,
      ...(args.dueAt ? { detail: `Due ${args.dueAt}` } : {}),
      status: "done",
    });

    await insertDecisionLineage(ctx, {
      workspaceId: args.workspaceId,
      userId: creatorId,
      actorName: args.agentName,
      agentId: args.agentId,
      agentName: args.agentName,
      roomId: args.roomId,
      action: "crm_create_task",
      summary: `Created CRM task "${title}"`,
      outcome: "allowed",
    });

    return { ok: true, kind: "task", title };
  },
});

export const addCrmProposalInternal = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    actionType: v.string(),
    title: v.string(),
    summary: v.string(),
    payloadJson: v.string(),
  },
  handler: async (ctx, args) => {
    const actionType = parseProposalActionType(args.actionType);
    if (!actionType) return { ok: false, error: "Unsupported CRM actionType." };
    const msg = await ctx.db.get("roomMessages", args.messageId);
    if (!msg) return { ok: false, error: "Message not found." };

    const proposalId = crypto.randomUUID();
    const existing = Array.isArray(msg.crmProposals) ? msg.crmProposals : [];
    const proposal = {
      id: proposalId,
      actionType,
      title: args.title.trim().slice(0, 90),
      summary: args.summary.trim().slice(0, 240),
      payloadJson: args.payloadJson.slice(0, 12_000),
      status: "pending" as const,
    };

    await ctx.db.patch("roomMessages", args.messageId, {
      crmProposals: [...existing.slice(-7), proposal],
    });

    await appendCrmStep(ctx, args.messageId, {
      id: proposalId,
      label: proposal.title,
      detail: "Waiting for your approval",
      status: "waiting_approval",
    });

    return { ok: true, proposalId };
  },
});

export const markFollowDirectiveApplied = mutation({
  args: {
    messageId: v.id("roomMessages"),
    directiveId: v.string(),
  },
  handler: async (ctx, args) => {
    const msg = await ctx.db.get("roomMessages", args.messageId);
    if (!msg) return null;
    await requireRoomAccess(ctx, msg.roomId);
    if (
      msg.crmFollowDirective &&
      msg.crmFollowDirective.id === args.directiveId &&
      msg.crmFollowDirective.status === "pending"
    ) {
      await ctx.db.patch("roomMessages", msg._id, {
        crmFollowDirective: {
          ...msg.crmFollowDirective,
          status: "applied",
        },
      });
    }
    return null;
  },
});

export const resolveCrmProposal = mutation({
  args: {
    messageId: v.id("roomMessages"),
    proposalId: v.string(),
    decision: v.union(v.literal("approve"), v.literal("dismiss")),
  },
  handler: async (ctx, args) => {
    const msg = await ctx.db.get("roomMessages", args.messageId);
    if (!msg) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Message not found" });
    }
    const { room } = await requireRoomAccess(ctx, msg.roomId);
    const { user } = await requireEditorRole(ctx, room.workspaceId);
    await assertNotSuspended(ctx, room.workspaceId);

    const proposals = msg.crmProposals ?? [];
    const target = proposals.find((p) => p.id === args.proposalId);
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Action proposal not found" });
    }
    if (target.status !== "pending") {
      return { status: target.status };
    }

    const actorName = user.name ?? user.email ?? "Teammate";
    const nowIso = new Date().toISOString();
    const agentDoc =
      msg.sender.type === "agent"
        ? await ctx.db.get("agents", msg.sender.agentId)
        : null;

    if (args.decision === "dismiss") {
      const nextProposals = proposals.map((p) =>
        p.id === args.proposalId
          ? {
              ...p,
              status: "dismissed" as const,
              resolvedByName: actorName,
              resolvedAt: nowIso,
            }
          : p,
      );
      const nextSteps = (msg.crmSteps ?? []).map((s) =>
        s.id === args.proposalId
          ? { ...s, status: "dismissed" as const, detail: `Skipped by ${actorName}` }
          : s,
      );
      await ctx.db.patch("roomMessages", msg._id, {
        crmProposals: nextProposals,
        crmSteps: nextSteps,
      });

      await insertDecisionLineage(ctx, {
        workspaceId: room.workspaceId,
        userId: user._id,
        actorName,
        agentId: agentDoc?._id,
        agentName: agentDoc?.name,
        roomId: room._id,
        action: `crm_${target.actionType}`,
        summary: `Skipped AI proposal: ${target.title}`,
        outcome: "blocked",
      });
      return { status: "dismissed" as const };
    }

    // Approve & execute validated payload strictly scoped to room.workspaceId
    const payload = JSON.parse(target.payloadJson) as Record<string, unknown>;
    let followDirective:
      | {
          tab: "inbox" | "pipeline" | "contacts" | "links" | "broadcasts";
          contactId?: string;
          conversationId?: string;
          highlightLabel?: string;
        }
      | undefined;
    let sendViaGateway:
      | { basePath: string; phone: string; text: string }
      | undefined;

    const actionType: CrmProposalActionType = target.actionType;

    if (actionType === "move_stage") {
      const contact = await ctx.db.get(
        "crmContacts",
        payload.contactId as Id<"crmContacts">,
      );
      if (!contact || contact.workspaceId !== room.workspaceId) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Contact not found" });
      }
      const pipelineId =
        (payload.pipelineId as Id<"crmPipelines"> | undefined) ?? contact.pipelineId;
      const pipeline = await ctx.db.get("crmPipelines", pipelineId);
      if (!pipeline || pipeline.workspaceId !== room.workspaceId) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Pipeline not found" });
      }
      const stageId = String(payload.stageId ?? "");
      if (!pipeline.stages.some((s) => s.id === stageId)) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Stage does not exist in pipeline" });
      }
      await ctx.db.patch("crmContacts", contact._id, {
        pipelineId,
        stageId,
        updatedAt: nowIso,
      });
      followDirective = {
        tab: "pipeline",
        contactId: contact._id,
        highlightLabel: contact.name,
      };
    } else if (actionType === "update_contact") {
      const contact = await ctx.db.get(
        "crmContacts",
        payload.contactId as Id<"crmContacts">,
      );
      if (!contact || contact.workspaceId !== room.workspaceId) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Contact not found" });
      }
      const patch: Record<string, unknown> = { updatedAt: nowIso };
      if (typeof payload.dealValue === "number" && Number.isFinite(payload.dealValue)) {
        patch.dealValue = Math.max(0, payload.dealValue);
      }
      if (typeof payload.currency === "string" && payload.currency.trim()) {
        patch.currency = payload.currency.trim().toUpperCase().slice(0, 8);
      }
      if (Array.isArray(payload.tags)) {
        patch.tags = payload.tags
          .filter((t): t is string => typeof t === "string")
          .map((t) => t.trim().slice(0, 40))
          .filter(Boolean)
          .slice(0, 20);
      }
      if (typeof payload.notes === "string") {
        patch.notes = payload.notes.trim().slice(0, 4000);
      }
      await ctx.db.patch("crmContacts", contact._id, patch);
      followDirective = {
        tab: "contacts",
        contactId: contact._id,
        highlightLabel: contact.name,
      };
    } else if (actionType === "send_whatsapp_reply") {
      const conv = await ctx.db.get(
        "crmConversations",
        payload.conversationId as Id<"crmConversations">,
      );
      if (!conv || conv.workspaceId !== room.workspaceId) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Conversation not found" });
      }
      const messageText = cleanText(String(payload.message ?? ""), "Message", {
        min: 1,
        max: 4000,
      });
      await ctx.db.insert("crmMessages", {
        workspaceId: room.workspaceId,
        conversationId: conv._id,
        direction: "outbound_human",
        senderUserId: user._id,
        senderName: actorName,
        content: messageText,
        createdAt: nowIso,
      });
      await ctx.db.patch("crmConversations", conv._id, {
        mode: "manual",
        status: "open",
        unreadCount: 0,
        lastMessageAt: nowIso,
        lastMessagePreview: messageText.slice(0, 120),
        escalationReason: undefined,
        updatedAt: nowIso,
      });
      const contact = await ctx.db.get("crmContacts", conv.contactId);
      if (contact) {
        await ctx.db.patch("crmContacts", contact._id, {
          lastContactedAt: nowIso,
          updatedAt: nowIso,
        });
      }
      const channel = await ctx.db.get("whatsappChannels", conv.channelId);
      const targetPhone = contact?.phone || conv.externalJid.split("@")[0] || "";
      if (channel && !channel.isDemo && targetPhone) {
        const basePath =
          channel.scope === "agent" && channel.agentId
            ? `/sessions/${channel.agentId}`
            : `/channels/${channel._id}`;
        sendViaGateway = { basePath, phone: targetPhone, text: messageText };
      }
      followDirective = {
        tab: "inbox",
        contactId: conv.contactId,
        conversationId: conv._id,
        highlightLabel: contact?.name ?? "Inbox Reply",
      };
    } else if (actionType === "upsert_rotator_link") {
      const sanitizedWidgetDesign = sanitizeRotatorWidgetDesign(payload.widgetDesign);
      const rawRotatorId =
        typeof payload.rotatorId === "string" && payload.rotatorId.trim().length > 0
          ? (payload.rotatorId.trim() as Id<"crmRotatorLinks">)
          : undefined;

      if (rawRotatorId) {
        const existing = await ctx.db.get("crmRotatorLinks", rawRotatorId);
        if (!existing) {
          throw new ConvexError({ code: "NOT_FOUND", message: "Rotator link not found" });
        }
        if (existing.workspaceId !== room.workspaceId) {
          throw new ConvexError({
            code: "FORBIDDEN",
            message: "Rotator link does not belong to this workspace",
          });
        }

        const linkName =
          typeof payload.rotatorName === "string" && payload.rotatorName.trim().length > 0
            ? cleanText(payload.rotatorName, "Link name", { min: 1, max: 120 })
            : existing.name;

        let slug = existing.slug;
        if (typeof payload.rotatorSlug === "string" && payload.rotatorSlug.trim().length > 0) {
          const rawSlug = payload.rotatorSlug
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, "-")
            .replace(/-{2,}/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 80);
          if (rawSlug.length < 2) {
            throw new ConvexError({ code: "BAD_REQUEST", message: "Slug too short" });
          }
          const existingSlug = await ctx.db
            .query("crmRotatorLinks")
            .withIndex("by_slug", (q) => q.eq("slug", rawSlug))
            .unique();
          if (existingSlug && existingSlug._id !== existing._id) {
            throw new ConvexError({
              code: "CONFLICT",
              message: "This rotator slug is already in use",
            });
          }
          slug = rawSlug;
        }

        const mode =
          payload.rotatorMode === "round_robin" ||
          payload.rotatorMode === "random" ||
          payload.rotatorMode === "sequential"
            ? payload.rotatorMode
            : existing.mode;

        let operators = existing.operators;
        if (Array.isArray(payload.operators) && payload.operators.length > 0) {
          const parsedOperators = payload.operators
            .filter((o): o is { name?: string; phone?: string } => Boolean(o && typeof o === "object"))
            .map((o, idx) => ({
              id: `op_${Date.now()}_${idx}`,
              name: String(o.name ?? "Operator").trim().slice(0, 80),
              phone: String(o.phone ?? "").replace(/\D/g, "").slice(0, 24),
              active: true,
            }))
            .filter((o) => o.name.length > 0 && o.phone.length >= 6);
          if (parsedOperators.length === 0) {
            throw new ConvexError({
              code: "BAD_REQUEST",
              message: "At least one operator with a valid phone number is required",
            });
          }
          operators = parsedOperators;
        }

        const mergedWidgetDesign = sanitizedWidgetDesign
          ? {
              ...(existing.widgetDesign ?? {}),
              ...sanitizedWidgetDesign,
              ...(sanitizedWidgetDesign.avatarStorageId !== undefined
                ? { avatarStorageId: sanitizedWidgetDesign.avatarStorageId }
                : existing.widgetDesign?.avatarStorageId !== undefined
                  ? { avatarStorageId: existing.widgetDesign.avatarStorageId }
                  : {}),
            }
          : existing.widgetDesign;

        await ctx.db.patch("crmRotatorLinks", existing._id, {
          name: linkName,
          slug,
          mode,
          operators,
          ...(mergedWidgetDesign ? { widgetDesign: mergedWidgetDesign } : {}),
          updatedAt: nowIso,
        });
        followDirective = {
          tab: "links",
          highlightLabel: linkName,
        };
      } else {
        const linkName = cleanText(String(payload.rotatorName ?? target.title), "Link name", {
          min: 1,
          max: 120,
        });
        const rawSlug = String(payload.rotatorSlug ?? linkName)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, "-")
          .replace(/-{2,}/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 80);
        if (rawSlug.length < 2) {
          throw new ConvexError({ code: "BAD_REQUEST", message: "Slug too short" });
        }
        const existingSlug = await ctx.db
          .query("crmRotatorLinks")
          .withIndex("by_slug", (q) => q.eq("slug", rawSlug))
          .unique();
        const slug = existingSlug ? `${rawSlug}-${String(Date.now()).slice(-4)}` : rawSlug;
        const mode =
          payload.rotatorMode === "random" || payload.rotatorMode === "sequential"
            ? payload.rotatorMode
            : "round_robin";
        const operatorsRaw = Array.isArray(payload.operators) ? payload.operators : [];
        const operators = operatorsRaw
          .filter((o): o is { name?: string; phone?: string } => Boolean(o && typeof o === "object"))
          .map((o, idx) => ({
            id: `op_${Date.now()}_${idx}`,
            name: String(o.name ?? "Operator").trim().slice(0, 80),
            phone: String(o.phone ?? "").replace(/\D/g, "").slice(0, 24),
            active: true,
          }))
          .filter((o) => o.name.length > 0 && o.phone.length >= 6);
        if (operators.length === 0) {
          throw new ConvexError({
            code: "BAD_REQUEST",
            message: "At least one operator with a valid phone number is required",
          });
        }
        const channels = await ctx.db
          .query("whatsappChannels")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", room.workspaceId))
          .take(20);
        const companyCh =
          channels.find((c) => (c.scope === "workspace" || !c.agentId) && c.status === "connected") ??
          channels.find((c) => c.scope === "workspace" || !c.agentId) ??
          channels[0];
        const fallbackPhone =
          companyCh?.phoneNumber?.replace(/\D/g, "") ||
          String(payload.companyPhone ?? "").replace(/\D/g, "").slice(0, 24) ||
          undefined;
        await ctx.db.insert("crmRotatorLinks", {
          workspaceId: room.workspaceId,
          name: linkName,
          slug,
          mode,
          status: "active",
          ...(companyCh ? { companyChannelId: companyCh._id } : {}),
          ...(fallbackPhone && fallbackPhone.length >= 6 ? { companyPhone: fallbackPhone } : {}),
          operators,
          ...(sanitizedWidgetDesign ? { widgetDesign: sanitizedWidgetDesign } : {}),
          nextOperatorIndex: 0,
          clicks: 0,
          createdBy: user._id,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        followDirective = {
          tab: "links",
          highlightLabel: linkName,
        };
      }
    } else if (actionType === "create_broadcast") {
      const broadcastName = cleanText(
        String(payload.broadcastName ?? target.title),
        "Broadcast name",
        { min: 1, max: 120 },
      );
      const template = cleanText(
        String(payload.broadcastTemplate ?? ""),
        "Broadcast message",
        { min: 1, max: 2000 },
      );
      const targetStageId =
        typeof payload.targetStageId === "string" && payload.targetStageId.trim()
          ? payload.targetStageId.trim()
          : undefined;
      const targetTag =
        typeof payload.targetTag === "string" && payload.targetTag.trim()
          ? payload.targetTag.trim().toLowerCase()
          : undefined;
      const contacts = await ctx.db
        .query("crmContacts")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", room.workspaceId))
        .take(500);
      const recipients = contacts.filter((c) => {
        if (!c.phone) return false;
        if (targetStageId && c.stageId !== targetStageId) return false;
        if (targetTag && !c.tags.some((t) => t.toLowerCase() === targetTag)) {
          return false;
        }
        return true;
      });
      await ctx.db.insert("crmBroadcasts", {
        workspaceId: room.workspaceId,
        name: broadcastName,
        messageTemplate: template,
        targetStageId,
        targetTag,
        recipientCount: recipients.length,
        sentCount: 0,
        failedCount: 0,
        status: "draft",
        createdBy: user._id,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      followDirective = {
        tab: "broadcasts",
        highlightLabel: broadcastName,
      };
    }

    const nextProposals = proposals.map((p) =>
      p.id === args.proposalId
        ? {
            ...p,
            status: "approved" as const,
            resolvedByName: actorName,
            resolvedAt: nowIso,
          }
        : p,
    );
    const nextSteps = (msg.crmSteps ?? []).map((s) =>
      s.id === args.proposalId
        ? { ...s, status: "approved" as const, detail: `Approved by ${actorName}` }
        : s,
    );
    await ctx.db.patch("roomMessages", msg._id, {
      crmProposals: nextProposals,
      crmSteps: nextSteps,
      ...(followDirective
        ? {
            crmFollowDirective: {
              id: crypto.randomUUID(),
              ...followDirective,
              status: "pending" as const,
            },
          }
        : {}),
    });

    await insertDecisionLineage(ctx, {
      workspaceId: room.workspaceId,
      userId: user._id,
      actorName,
      agentId: agentDoc?._id,
      agentName: agentDoc?.name,
      roomId: room._id,
      action: `crm_${actionType}`,
      summary: `Approved & executed: ${target.title}`,
      outcome: "allowed",
    });

    return {
      status: "approved" as const,
      followDirective,
      sendViaGateway,
    };
  },
});
