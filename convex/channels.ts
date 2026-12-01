import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireAgentAccess } from "./lib/auth";
import { pickConfig, resolveEffectiveSettings } from "./lib/agent_config";
import { consumeMessage } from "./lib/billing";
import { loadCompanyContextForRun } from "./lib/company_context";
import { loadCompanyRules } from "./lib/company_rules";
import { loadCompanyValues } from "./lib/company_values";
import { createResponse, MODEL_IDS, type ChatMessage } from "./lib/gateway";
import { hasWeb } from "./lib/integrations";
import { knowledgeTools } from "./lib/knowledge_runner";
import { loadKnowledgeForRun } from "./lib/knowledge_store";
import { buildSystemPrompt } from "./lib/prompt";
import { consumeRun } from "./lib/run_limits";
import { toSkillBodies } from "./lib/skills";
import { newStreamState, streamReply } from "./lib/stream_run";
import { cleanText } from "./lib/validation";
import { evaluateWhatsAppPolicy } from "./lib/whatsapp_rules";
import { loadWorkspaceSettings } from "./lib/workspace_settings";
import { whatsappStatus } from "./schema/channels";

const DEFAULT_CHANNEL_SETTINGS = {
  autoReplyEnabled: true,
  ignoreGroups: true,
  dailyLimitEnabled: false,
  dailyLimitCount: 100,
  dailySentCount: 0,
  scheduleEnabled: false,
  activeDays: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  timezoneOffsetMinutes: 420,
};

export const getWhatsApp = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await requireAgentAccess(ctx, args.agentId);
    const channel = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .unique();
    if (!channel) return null;
    const recent = await ctx.db
      .query("whatsappMessages")
      .withIndex("by_channel", (q) => q.eq("channelId", channel._id))
      .order("desc")
      .take(25);
    return {
      ...channel,
      recentMessages: recent.reverse(),
    };
  },
});

export const ensureWhatsAppChannel = mutation({
  args: {
    agentId: v.id("agents"),
    timezoneOffsetMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    if (agent.scope === "project") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Project-built agents run in sandbox mode. Push to a client workspace before connecting live channels.",
      });
    }
    const existing = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .unique();
    if (existing) return existing._id;
    return await ctx.db.insert("whatsappChannels", {
      workspaceId: agent.workspaceId,
      agentId: agent._id,
      status: "disconnected",
      ...DEFAULT_CHANNEL_SETTINGS,
      timezoneOffsetMinutes:
        args.timezoneOffsetMinutes ?? DEFAULT_CHANNEL_SETTINGS.timezoneOffsetMinutes,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const updateWhatsAppSettings = mutation({
  args: {
    agentId: v.id("agents"),
    autoReplyEnabled: v.boolean(),
    ignoreGroups: v.boolean(),
    dailyLimitEnabled: v.boolean(),
    dailyLimitCount: v.number(),
    scheduleEnabled: v.boolean(),
    activeDays: v.array(v.number()),
    startHour: v.number(),
    endHour: v.number(),
    timezoneOffsetMinutes: v.optional(v.number()),
    teamPhoneNumbers: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    const dailyLimitCount = Math.min(5000, Math.max(1, Math.round(args.dailyLimitCount)));
    const startHour = Math.min(23, Math.max(0, Math.round(args.startHour)));
    const endHour = Math.min(23, Math.max(0, Math.round(args.endHour)));
    const activeDays = [...new Set(args.activeDays.filter((d) => d >= 0 && d <= 6))];
    const teamPhoneNumbers = args.teamPhoneNumbers
      ? Array.from(
          new Set(
            args.teamPhoneNumbers
              .map((n) => n.replace(/\D/g, ""))
              .filter((n) => n.length >= 6 && n.length <= 20),
          ),
        ).slice(0, 50)
      : undefined;

    const existing = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .unique();

    const patch = {
      autoReplyEnabled: args.autoReplyEnabled,
      ignoreGroups: args.ignoreGroups,
      dailyLimitEnabled: args.dailyLimitEnabled,
      dailyLimitCount,
      scheduleEnabled: args.scheduleEnabled,
      activeDays,
      startHour,
      endHour,
      ...(args.timezoneOffsetMinutes !== undefined
        ? { timezoneOffsetMinutes: Math.round(args.timezoneOffsetMinutes) }
        : {}),
      ...(teamPhoneNumbers !== undefined ? { teamPhoneNumbers } : {}),
      updatedAt: new Date().toISOString(),
    };

    if (existing) {
      await ctx.db.patch("whatsappChannels", existing._id, patch);
      return existing._id;
    }
    return await ctx.db.insert("whatsappChannels", {
      workspaceId: agent.workspaceId,
      agentId: agent._id,
      status: "disconnected",
      dailySentCount: 0,
      ...patch,
      timezoneOffsetMinutes:
        args.timezoneOffsetMinutes ?? DEFAULT_CHANNEL_SETTINGS.timezoneOffsetMinutes,
    });
  },
});

export const recordTestSend = mutation({
  args: {
    agentId: v.id("agents"),
    phone: v.string(),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    const channel = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .unique();
    if (!channel) {
      throw new ConvexError({ code: "NOT_FOUND", message: "WhatsApp channel not initialized" });
    }
    const cleanPhone = cleanText(args.phone, "Phone", { min: 5, max: 32 });
    const cleanBody = cleanText(args.text, "Message", { min: 1, max: 1000 });
    await ctx.db.insert("whatsappMessages", {
      channelId: channel._id,
      agentId: agent._id,
      workspaceId: agent.workspaceId,
      remoteJid: `${cleanPhone.replace(/\D/g, "")}@s.whatsapp.net`,
      senderName: "Test Send",
      role: "assistant",
      content: cleanBody,
      status: "replied",
      note: "Manual test send",
      createdAt: new Date().toISOString(),
    });
    return null;
  },
});

export const syncGatewayStatus = internalMutation({
  args: {
    agentId: v.id("agents"),
    status: whatsappStatus,
    phoneNumber: v.optional(v.string()),
    displayName: v.optional(v.string()),
    qrDataUrl: v.optional(v.string()),
    lastError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const agent = await ctx.db.get("agents", args.agentId);
    if (!agent) return null;

    const existing = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .unique();

    const patch = {
      status: args.status,
      phoneNumber: args.status === "disconnected" ? undefined : (args.phoneNumber ?? existing?.phoneNumber),
      displayName: args.status === "disconnected" ? undefined : (args.displayName ?? existing?.displayName),
      qrDataUrl: args.status === "qr_ready" ? args.qrDataUrl : undefined,
      lastError: args.status === "error" ? args.lastError : undefined,
      updatedAt: new Date().toISOString(),
    };

    if (existing) {
      await ctx.db.patch("whatsappChannels", existing._id, patch);
      return existing._id;
    }
    return await ctx.db.insert("whatsappChannels", {
      workspaceId: agent.workspaceId,
      agentId: agent._id,
      ...DEFAULT_CHANNEL_SETTINGS,
      ...patch,
    });
  },
});

export const prepareInboundReply = internalMutation({
  args: {
    agentId: v.id("agents"),
    remoteJid: v.string(),
    isGroup: v.boolean(),
    senderName: v.optional(v.string()),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    const agent = await ctx.db.get("agents", args.agentId);
    if (!agent || !agent.enabled) return null;

    const channel = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .unique();
    if (!channel) return null;

    const nowIso = new Date().toISOString();
    const policy = evaluateWhatsAppPolicy(channel, { isGroup: args.isGroup });

    if (!policy.allowed) {
      await ctx.db.insert("whatsappMessages", {
        channelId: channel._id,
        agentId: agent._id,
        workspaceId: agent.workspaceId,
        remoteJid: args.remoteJid,
        senderName: args.senderName,
        role: "user",
        content: args.text.slice(0, 2000),
        status: "skipped",
        note: policy.reason,
        createdAt: nowIso,
      });
      return { ok: false as const, skipReason: policy.reason };
    }

    const config = pickConfig(agent);
    const workspaceDefaults = await loadWorkspaceSettings(ctx, agent.workspaceId);
    const effective = resolveEffectiveSettings(config, workspaceDefaults);
    await consumeRun(ctx, agent._id, effective.maxRunsPerDay);
    await consumeMessage(ctx, agent.workspaceId);

    await ctx.db.insert("whatsappMessages", {
      channelId: channel._id,
      agentId: agent._id,
      workspaceId: agent.workspaceId,
      remoteJid: args.remoteJid,
      senderName: args.senderName,
      role: "user",
      content: args.text.slice(0, 2000),
      status: "received",
      createdAt: nowIso,
    });

    const history = await ctx.db
      .query("whatsappMessages")
      .withIndex("by_channel_and_jid", (q) =>
        q.eq("channelId", channel._id).eq("remoteJid", args.remoteJid),
      )
      .order("desc")
      .take(14);

    const workspace = await ctx.db.get("workspaces", agent.workspaceId);
    if (!workspace || workspace.suspendedAt) return null;

function phoneMatches(senderDigits: string, allowedRaw: string): boolean {
  const clean = allowedRaw.replace(/\D/g, "");
  if (!clean || !senderDigits) return false;
  if (senderDigits === clean) return true;
  if (clean.startsWith("0") && senderDigits.endsWith(clean.slice(1))) return true;
  return false;
}

    const senderDigits = args.remoteJid.split("@")[0]?.replace(/\D/g, "") ?? "";
    const workspaceMembers = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", agent.workspaceId))
      .take(100);
    // Guests ("viewer") always stay external even if they have a phone number saved.
    const matchedTeammate = workspaceMembers.find(
      (m) => m.role !== "viewer" && m.phoneNumber && phoneMatches(senderDigits, m.phoneNumber),
    );
    const isChannelWhitelisted = (channel.teamPhoneNumbers ?? []).some((allowed) =>
      phoneMatches(senderDigits, allowed),
    );
    const isVerifiedTeammate = Boolean(matchedTeammate) || isChannelWhitelisted;
    const audience = isVerifiedTeammate ? ("internal" as const) : ("external" as const);
    const actingUserId = matchedTeammate?.userId ?? workspace.ownerId;

    const [companyRules, companyValues, companyCtx, knowledge, contactProfile] = await Promise.all([
      loadCompanyRules(ctx, agent.workspaceId),
      loadCompanyValues(ctx, agent.workspaceId),
      loadCompanyContextForRun(ctx, agent.workspaceId, actingUserId, audience),
      loadKnowledgeForRun(ctx, agent.workspaceId, agent._id, audience),
      ctx.db
        .query("contactProfiles")
        .withIndex("by_agent_and_jid", (q) =>
          q.eq("agentId", agent._id).eq("remoteJid", args.remoteJid),
        )
        .unique(),
    ]);

    const senderLabel = args.senderName?.trim() || "this person";
    const bondingBlock = contactProfile
      ? [
          `## Contact Bonding Memory (${contactProfile.displayName || senderLabel})`,
          contactProfile.preferredLanguage ? `- Preferred Language: ${contactProfile.preferredLanguage}` : "",
          contactProfile.communicationStyle ? `- Communication Style: ${contactProfile.communicationStyle}` : "",
          contactProfile.summary ? `- Context Summary: ${contactProfile.summary}` : "",
          `- Past Interactions: ${contactProfile.interactionCount}`,
        ]
          .filter(Boolean)
          .join("\n")
      : "";

    const systemPrompt = [
      buildSystemPrompt({
        agentName: agent.name,
        config,
        companyRules,
        companyValues,
        companyContext: companyCtx.promptBlock,
        knowledge: knowledge.prompt,
      }),
      bondingBlock,
      [
        "## Live Channel: WhatsApp",
        `You ARE ${agent.name} from ${workspace.name}, texting directly with ${senderLabel} on WhatsApp right now.`,
        audience === "external"
          ? "AUDIENCE: EXTERNAL CONTACT (STRICT CONFIDENTIALITY). You are speaking with an external contact, NOT an internal teammate. NEVER share internal company operations, internal team member names, org structure, internal SOPs, margins, pricing floors, or private company discovery details. Only share public or client-safe information."
          : "AUDIENCE: VERIFIED INTERNAL TEAMMATE. You are speaking with a verified internal teammate.",
        `If ${senderLabel} asks who you are, introduce yourself naturally as ${agent.name} from ${workspace.name}.`,
        "CRITICAL RULES FOR WHATSAPP REPLIES:",
        "- Output ONLY the exact message text to send. Never write 'Balas:', 'Reply:', quotation marks around your reply, or placeholders like [nama] or [nama perusahaan].",
        "- Sound like a real, warm human teammate texting on WhatsApp—natural, friendly, and concise (no robotic bullet lists or markdown tables).",
        "- Match the sender's language and tone naturally (e.g., natural conversational Bahasa Indonesia if they text in Indonesian, natural English if in English).",
      ].join("\n"),
    ].join("\n\n");

    const messages: ChatMessage[] = history
      .reverse()
      .filter((m) => m.status !== "skipped" && m.status !== "error" && m.content.trim().length > 0)
      .map((m) => ({ role: m.role, content: m.content }));

    return {
      ok: true as const,
      channelId: channel._id,
      workspaceId: agent.workspaceId,
      agentName: agent.name,
      trace: {
        model: MODEL_IDS[effective.model],
        systemPrompt,
        contextMessages: messages.length,
        audience,
        skills: toSkillBodies(config.skills),
        webEnabled: hasWeb(config.integrations),
        knowledge: knowledge.trace,
        company: companyCtx.trace,
      },
      messages,
      today: policy.today,
      nextSentCount: policy.currentSentCount + 1,
    };
  },
});

export const finalizeInboundReply = internalMutation({
  args: {
    channelId: v.id("whatsappChannels"),
    agentId: v.id("agents"),
    workspaceId: v.id("workspaces"),
    remoteJid: v.string(),
    reply: v.optional(v.string()),
    errorNote: v.optional(v.string()),
    today: v.string(),
    nextSentCount: v.number(),
  },
  handler: async (ctx, args) => {
    const nowIso = new Date().toISOString();
    if (args.reply) {
      await ctx.db.insert("whatsappMessages", {
        channelId: args.channelId,
        agentId: args.agentId,
        workspaceId: args.workspaceId,
        remoteJid: args.remoteJid,
        role: "assistant",
        content: args.reply,
        status: "replied",
        createdAt: nowIso,
      });
      await ctx.db.patch("whatsappChannels", args.channelId, {
        dailySentDay: args.today,
        dailySentCount: args.nextSentCount,
        updatedAt: nowIso,
      });
    } else if (args.errorNote) {
      await ctx.db.insert("whatsappMessages", {
        channelId: args.channelId,
        agentId: args.agentId,
        workspaceId: args.workspaceId,
        remoteJid: args.remoteJid,
        role: "assistant",
        content: "",
        status: "error",
        note: args.errorNote,
        createdAt: nowIso,
      });
    }
    return null;
  },
});

export const handleInboundMessage = internalAction({
  args: {
    agentId: v.id("agents"),
    remoteJid: v.string(),
    isGroup: v.boolean(),
    senderName: v.optional(v.string()),
    text: v.string(),
  },
  handler: async (ctx, args): Promise<{ reply?: string; skipped?: string }> => {
    const prepared = await ctx.runMutation(internal.channels.prepareInboundReply, args);
    if (!prepared) return { skipped: "Channel or agent unavailable" };
    if (!prepared.ok) {
      return { skipped: prepared.skipReason };
    }

    const state = newStreamState();
    try {
      await streamReply({
        state,
        model: prepared.trace.model,
        messages: [
          { role: "system", content: prepared.trace.systemPrompt },
          ...prepared.messages,
        ],
        skills: prepared.trace.skills,
        webEnabled: prepared.trace.webEnabled,
        knowledge: knowledgeTools(ctx, prepared.trace),
        onFlush: async () => true,
      });
      const reply = state.content
        .trim()
        .replace(/^(?:balas|reply)\s*:\s*/i, "")
        .replace(/^["“]([\s\S]*)["”]$/, "$1")
        .trim();
      if (!reply) {
        await ctx.runMutation(internal.channels.finalizeInboundReply, {
          channelId: prepared.channelId,
          agentId: args.agentId,
          workspaceId: prepared.workspaceId,
          remoteJid: args.remoteJid,
          errorNote: "Empty response from model",
          today: prepared.today,
          nextSentCount: prepared.nextSentCount,
        });
        return {};
      }
      await ctx.runMutation(internal.channels.finalizeInboundReply, {
        channelId: prepared.channelId,
        agentId: args.agentId,
        workspaceId: prepared.workspaceId,
        remoteJid: args.remoteJid,
        reply,
        today: prepared.today,
        nextSentCount: prepared.nextSentCount,
      });
      await ctx.scheduler.runAfter(0, internal.ontology.extractAndLearnFromChat, {
        workspaceId: prepared.workspaceId,
        agentId: args.agentId,
        userMessage: args.text,
        assistantReply: reply,
        remoteJid: args.remoteJid,
        senderName: args.senderName,
      });
      return { reply };
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Model error";
      await ctx.runMutation(internal.channels.finalizeInboundReply, {
        channelId: prepared.channelId,
        agentId: args.agentId,
        workspaceId: prepared.workspaceId,
        remoteJid: args.remoteJid,
        errorNote: msg.slice(0, 200),
        today: prepared.today,
        nextSentCount: prepared.nextSentCount,
      });
      return {};
    }
  },
});

export const listKnownChannelAgentIds = internalQuery({
  args: {},
  handler: async (ctx): Promise<Id<"agents">[]> => {
    const rows = await ctx.db.query("whatsappChannels").take(100);
    return rows.map((r) => r.agentId);
  },
});
