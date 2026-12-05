import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireAdminRole,
  requireEditorRole,
  requireMember,
} from "./lib/auth";
import { assertNotSuspended } from "./lib/billing";
import { cleanText } from "./lib/validation";
import { utcDayString } from "./lib/whatsapp_rules";
import {
  crmContactSource,
  crmConversationMode,
  crmConversationStatus,
  crmStageSuggestionStatus,
  crmStageValidator,
} from "./schema/crm";

export const DEFAULT_ESCALATION_KEYWORDS = [
  "refund",
  "complaint",
  "angry",
  "human",
  "manager",
  "speak to someone",
  "cancel",
  "urgent",
];

export const DEFAULT_CURRENCY = "USD";
export const DEFAULT_DEVICE_ALERT_WAIT_SECONDS = 120;
export const DEFAULT_DEVICE_ALERT_COOLDOWN_MINUTES = 30;
export const DEFAULT_BROADCAST_INTERVAL_SECONDS = 8;
export const DEFAULT_BROADCAST_JITTER_ENABLED = true;
export const DEFAULT_BROADCAST_DAILY_LIMIT_ENABLED = true;
export const DEFAULT_BROADCAST_DAILY_LIMIT = 50;
const DEFAULT_BROADCAST_TIMEZONE_OFFSET_MINUTES = 420;

export const OPT_OUT_KEYWORDS = [
  "stop",
  "unsubscribe",
  "berhenti",
  "opt out",
  "optout",
  "batal",
  "quit",
] as const;

export const OPT_IN_KEYWORDS = [
  "start",
  "subscribe",
  "lanjut",
  "resubscribe",
  "opt in",
  "optin",
] as const;

export function detectOptOutKeyword(text: string): string | null {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[!.,?]+$/g, "")
    .replace(/\s+/g, " ");
  if (!normalized) return null;
  for (const kw of OPT_OUT_KEYWORDS) {
    if (normalized === kw) return kw;
  }
  return null;
}

export function detectOptInKeyword(text: string): string | null {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[!.,?]+$/g, "")
    .replace(/\s+/g, " ");
  if (!normalized) return null;
  for (const kw of OPT_IN_KEYWORDS) {
    if (normalized === kw) return kw;
  }
  return null;
}

export function extractTemplateVariables(body: string): string[] {
  const vars = new Set<string>();
  const curlyRe = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
  const bracketRe = /\[\s*([a-zA-Z0-9_]+)\s*\]/g;
  let m: RegExpExecArray | null;
  while ((m = curlyRe.exec(body)) !== null) {
    if (m[1]) vars.add(m[1].toLowerCase());
  }
  while ((m = bracketRe.exec(body)) !== null) {
    if (m[1]) vars.add(m[1].toLowerCase());
  }
  return Array.from(vars);
}

const DELIVERY_RANK: Record<string, number> = {
  queued: 0,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 1,
};

const DEFAULT_STAGES = [
  { id: "new_lead", name: "New Lead", color: "#6366f1", order: 0 },
  { id: "contacted", name: "Contacted", color: "#0ea5e9", order: 1 },
  { id: "qualified", name: "Qualified", color: "#f59e0b", order: 2 },
  { id: "proposal", name: "Proposal", color: "#8b5cf6", order: 3 },
  { id: "won", name: "Won", color: "#10b981", order: 4 },
  { id: "lost", name: "Lost", color: "#64748b", order: 5 },
];

function normalizePhone(raw?: string): string | undefined {
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, "");
  return digits.length > 0 ? digits.slice(0, 24) : undefined;
}

function jidToPhone(jid: string, explicitPhone?: string): string | undefined {
  const fromExplicit = normalizePhone(explicitPhone);
  if (fromExplicit) return fromExplicit;
  const lower = jid.toLowerCase();
  // Never interpret WhatsApp internal privacy IDs (@lid), group JIDs, or broadcasts as phone numbers.
  if (
    lower.endsWith("@lid") ||
    lower.endsWith("@g.us") ||
    lower.endsWith("@broadcast")
  ) {
    return undefined;
  }
  const raw = (jid.split("@")[0] ?? "").split(":")[0] ?? "";
  return normalizePhone(raw);
}

function cleanOptionalText(
  value: string | undefined,
  field: string,
  max: number,
): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return cleanText(trimmed, field, { min: 1, max });
}

function cleanTags(tags: string[] | undefined): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const cleaned = raw.trim().slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 20) break;
  }
  return result;
}

function cleanKeywords(keywords: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of keywords) {
    const cleaned = raw.trim().toLowerCase().slice(0, 60);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= 50) break;
  }
  return result;
}

function cleanAlertNumbers(numbers: string[] | undefined): string[] {
  if (!numbers) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of numbers) {
    const normalized = normalizePhone(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
    if (result.length >= 20) break;
  }
  return result;
}

function clampInt(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

async function resolveBroadcastDayAndQuota(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  settings: Doc<"crmSettings"> | null,
  channelId?: Id<"whatsappChannels">,
  nowMs = Date.now(),
) {
  let tzOffset = DEFAULT_BROADCAST_TIMEZONE_OFFSET_MINUTES;
  if (channelId) {
    const channel = await ctx.db.get("whatsappChannels", channelId);
    if (channel && channel.workspaceId === workspaceId) {
      tzOffset = channel.timezoneOffsetMinutes;
    }
  } else {
    const channels = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .take(5);
    const primary =
      channels.find((c) => (c.scope ?? "workspace") === "workspace") ??
      channels[0];
    if (primary) {
      tzOffset = primary.timezoneOffsetMinutes;
    }
  }

  const today = utcDayString(nowMs, tzOffset);
  const broadcastIntervalSeconds = clampInt(
    settings?.broadcastIntervalSeconds,
    1,
    300,
    DEFAULT_BROADCAST_INTERVAL_SECONDS,
  );
  const broadcastJitterEnabled =
    settings?.broadcastJitterEnabled ?? DEFAULT_BROADCAST_JITTER_ENABLED;
  const broadcastDailyLimitEnabled =
    settings?.broadcastDailyLimitEnabled ?? DEFAULT_BROADCAST_DAILY_LIMIT_ENABLED;
  const broadcastDailyLimit = clampInt(
    settings?.broadcastDailyLimit,
    1,
    5000,
    DEFAULT_BROADCAST_DAILY_LIMIT,
  );
  const broadcastDailySentCount =
    settings?.broadcastSentDay === today
      ? Math.max(0, Math.round(settings.broadcastDailySentCount ?? 0))
      : 0;
  const broadcastRemainingToday = broadcastDailyLimitEnabled
    ? Math.max(0, broadcastDailyLimit - broadcastDailySentCount)
    : null;

  return {
    today,
    broadcastIntervalSeconds,
    broadcastJitterEnabled,
    broadcastDailyLimitEnabled,
    broadcastDailyLimit,
    broadcastDailySentCount,
    broadcastRemainingToday,
  };
}

function assertSameWorkspace<T extends { workspaceId: Id<"workspaces"> }>(
  doc: T | null,
  expectedWorkspaceId: Id<"workspaces"> | undefined,
  label: string,
): T {
  if (!doc) {
    throw new ConvexError({ code: "NOT_FOUND", message: `${label} not found` });
  }
  if (expectedWorkspaceId && doc.workspaceId !== expectedWorkspaceId) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: `${label} does not belong to this workspace`,
    });
  }
  return doc;
}

async function resolveContactPipeline(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  pipelineId?: Id<"crmPipelines">,
): Promise<Doc<"crmPipelines"> | null> {
  if (pipelineId) {
    const pipeline = await ctx.db.get("crmPipelines", pipelineId);
    return assertSameWorkspace(pipeline, workspaceId, "Pipeline");
  }
  const pipelines = await ctx.db
    .query("crmPipelines")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .take(20);
  return pipelines.find((p) => p.isDefault) ?? pipelines[0] ?? null;
}

async function ensureWorkspaceDefaults(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
): Promise<{
  pipeline: Doc<"crmPipelines">;
  settings: Doc<"crmSettings">;
}> {
  const nowIso = new Date().toISOString();
  const existingPipelines = await ctx.db
    .query("crmPipelines")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .take(20);

  let pipeline =
    existingPipelines.find((p) => p.isDefault) ?? existingPipelines[0] ?? null;

  if (!pipeline) {
    const pipelineId = await ctx.db.insert("crmPipelines", {
      workspaceId,
      name: "Sales Pipeline",
      stages: DEFAULT_STAGES,
      isDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    pipeline = (await ctx.db.get("crmPipelines", pipelineId))!;
  }

  let settings = await ctx.db
    .query("crmSettings")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .unique();

  if (!settings) {
    const settingsId = await ctx.db.insert("crmSettings", {
      workspaceId,
      escalationKeywords: DEFAULT_ESCALATION_KEYWORDS,
      autoCreateContacts: true,
      defaultCurrency: DEFAULT_CURRENCY,
      updatedAt: nowIso,
    });
    settings = (await ctx.db.get("crmSettings", settingsId))!;
  }

  return { pipeline, settings };
}

export const ensureDefaults = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    const { pipeline, settings } = await ensureWorkspaceDefaults(
      ctx,
      args.workspaceId,
    );
    return { pipelineId: pipeline._id, settingsId: settings._id };
  },
});

export const listPipelines = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");
    const pipelines = await ctx.db
      .query("crmPipelines")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(50);
    return pipelines.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  },
});

export const upsertPipeline = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    pipelineId: v.optional(v.id("crmPipelines")),
    name: v.string(),
    stages: v.array(crmStageValidator),
    isDefault: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const name = cleanText(args.name, "Pipeline name", { min: 1, max: 80 });
    if (args.stages.length === 0 || args.stages.length > 20) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "A pipeline must have between 1 and 20 stages",
      });
    }

    const seenStageIds = new Set<string>();
    const stages = args.stages.map((s, idx) => {
      const id = cleanText(s.id, "Stage ID", { min: 1, max: 40 });
      if (seenStageIds.has(id)) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: `Duplicate stage ID: ${id}`,
        });
      }
      seenStageIds.add(id);
      return {
        id,
        name: cleanText(s.name, "Stage name", { min: 1, max: 60 }),
        color: cleanText(s.color, "Stage color", { min: 1, max: 30 }),
        order: Number.isFinite(s.order) ? s.order : idx,
      };
    });

    const nowIso = new Date().toISOString();
    const isDefault = Boolean(args.isDefault);

    if (isDefault) {
      const existing = await ctx.db
        .query("crmPipelines")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(50);
      await Promise.all(
        existing
          .filter((p) => p.isDefault && p._id !== args.pipelineId)
          .map((p) =>
            ctx.db.patch("crmPipelines", p._id, {
              isDefault: false,
              updatedAt: nowIso,
            }),
          ),
      );
    }

    if (args.pipelineId) {
      const existing = assertSameWorkspace(
        await ctx.db.get("crmPipelines", args.pipelineId),
        args.workspaceId,
        "Pipeline",
      );
      await ctx.db.patch("crmPipelines", existing._id, {
        name,
        stages,
        isDefault: args.isDefault ?? existing.isDefault,
        updatedAt: nowIso,
      });
      return existing._id;
    }

    return await ctx.db.insert("crmPipelines", {
      workspaceId: args.workspaceId,
      name,
      stages,
      isDefault,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  },
});

export const deletePipeline = mutation({
  args: {
    pipelineId: v.id("crmPipelines"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const pipeline = assertSameWorkspace(
      await ctx.db.get("crmPipelines", args.pipelineId),
      args.workspaceId,
      "Pipeline",
    );
    await requireAdminRole(ctx, pipeline.workspaceId);
    await assertNotSuspended(ctx, pipeline.workspaceId);

    const allPipelines = await ctx.db
      .query("crmPipelines")
      .withIndex("by_workspace", (q) =>
        q.eq("workspaceId", pipeline.workspaceId),
      )
      .take(50);

    if (allPipelines.length <= 1) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Cannot delete the only pipeline in this workspace",
      });
    }

    const contacts = await ctx.db
      .query("crmContacts")
      .withIndex("by_workspace", (q) =>
        q.eq("workspaceId", pipeline.workspaceId),
      )
      .take(500);
    if (contacts.some((c) => c.pipelineId === pipeline._id)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Move or delete contacts in this pipeline before deleting it",
      });
    }

    await ctx.db.delete("crmPipelines", pipeline._id);
    return null;
  },
});

export const listContacts = query({
  args: {
    workspaceId: v.id("workspaces"),
    pipelineId: v.optional(v.id("crmPipelines")),
    stageId: v.optional(v.string()),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");

    let contacts: Doc<"crmContacts">[];
    if (args.pipelineId && args.stageId) {
      assertSameWorkspace(
        await ctx.db.get("crmPipelines", args.pipelineId),
        args.workspaceId,
        "Pipeline",
      );
      contacts = await ctx.db
        .query("crmContacts")
        .withIndex("by_pipeline_and_stage", (q) =>
          q.eq("pipelineId", args.pipelineId!).eq("stageId", args.stageId!),
        )
        .take(500);
    } else {
      contacts = await ctx.db
        .query("crmContacts")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(500);
      if (args.pipelineId) {
        contacts = contacts.filter((c) => c.pipelineId === args.pipelineId);
      }
      if (args.stageId) {
        contacts = contacts.filter((c) => c.stageId === args.stageId);
      }
    }

    if (isRestrictedRep) {
      contacts = contacts.filter((c) => c.assignedTo === membership.userId);
    }

    const term = args.search?.trim().toLowerCase();
    if (term) {
      contacts = contacts.filter(
        (c) =>
          c.name.toLowerCase().includes(term) ||
          (c.phone && c.phone.toLowerCase().includes(term)) ||
          (c.email && c.email.toLowerCase().includes(term)) ||
          (c.company && c.company.toLowerCase().includes(term)) ||
          c.tags.some((t) => t.toLowerCase().includes(term)),
      );
    }

    return contacts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
});

export const getContact = query({
  args: {
    contactId: v.id("crmContacts"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const contact = assertSameWorkspace(
      await ctx.db.get("crmContacts", args.contactId),
      args.workspaceId,
      "Contact",
    );
    await requireMember(ctx, contact.workspaceId);

    const [tasks, conversations] = await Promise.all([
      ctx.db
        .query("crmTasks")
        .withIndex("by_contact", (q) => q.eq("contactId", contact._id))
        .take(100),
      ctx.db
        .query("crmConversations")
        .withIndex("by_contact", (q) => q.eq("contactId", contact._id))
        .take(20),
    ]);

    return { contact, tasks, conversations };
  },
});

export const createContact = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    company: v.optional(v.string()),
    pipelineId: v.optional(v.id("crmPipelines")),
    stageId: v.optional(v.string()),
    dealValue: v.optional(v.number()),
    currency: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    notes: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    source: v.optional(crmContactSource),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    let pipeline = await resolveContactPipeline(
      ctx,
      args.workspaceId,
      args.pipelineId,
    );
    if (!pipeline) {
      const defaults = await ensureWorkspaceDefaults(ctx, args.workspaceId);
      pipeline = defaults.pipeline;
    }

    const stageId = args.stageId ?? pipeline.stages[0]?.id ?? "new_lead";
    if (!pipeline.stages.some((s) => s.id === stageId)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Selected stage does not exist in this pipeline",
      });
    }

    const nowIso = new Date().toISOString();
    const contactId = await ctx.db.insert("crmContacts", {
      workspaceId: args.workspaceId,
      name: cleanText(args.name, "Contact name", { min: 1, max: 120 }),
      phone: normalizePhone(args.phone),
      email: cleanOptionalText(args.email, "Email", 160),
      company: cleanOptionalText(args.company, "Company", 120),
      pipelineId: pipeline._id,
      stageId,
      dealValue:
        args.dealValue !== undefined && Number.isFinite(args.dealValue)
          ? Math.max(0, args.dealValue)
          : undefined,
      currency: cleanOptionalText(args.currency, "Currency", 10)?.toUpperCase(),
      tags: cleanTags(args.tags),
      notes: cleanOptionalText(args.notes, "Notes", 4000),
      assignedTo: args.assignedTo,
      source: args.source ?? "manual",
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await ctx.scheduler.runAfter(0, internal.crm_automations.fireEventAutomations, {
      workspaceId: args.workspaceId,
      triggerType: "new_lead",
      contactId,
    });
    return contactId;
  },
});

export const updateContact = mutation({
  args: {
    contactId: v.id("crmContacts"),
    workspaceId: v.optional(v.id("workspaces")),
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    company: v.optional(v.string()),
    pipelineId: v.optional(v.id("crmPipelines")),
    stageId: v.optional(v.string()),
    dealValue: v.optional(v.number()),
    currency: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    notes: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    clearAssignedTo: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const contact = assertSameWorkspace(
      await ctx.db.get("crmContacts", args.contactId),
      args.workspaceId,
      "Contact",
    );
    await requireEditorRole(ctx, contact.workspaceId);
    await assertNotSuspended(ctx, contact.workspaceId);

    const targetPipelineId = args.pipelineId ?? contact.pipelineId;
    const pipeline = assertSameWorkspace(
      await ctx.db.get("crmPipelines", targetPipelineId),
      contact.workspaceId,
      "Pipeline",
    );

    const targetStageId = args.stageId ?? contact.stageId;
    if (
      (args.pipelineId !== undefined || args.stageId !== undefined) &&
      !pipeline.stages.some((s) => s.id === targetStageId)
    ) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Selected stage does not exist in this pipeline",
      });
    }

    const patch: Partial<Doc<"crmContacts">> = {
      updatedAt: new Date().toISOString(),
    };
    if (args.name !== undefined) {
      patch.name = cleanText(args.name, "Contact name", { min: 1, max: 120 });
    }
    if (args.phone !== undefined) {
      patch.phone = normalizePhone(args.phone);
    }
    if (args.email !== undefined) {
      patch.email = cleanOptionalText(args.email, "Email", 160);
    }
    if (args.company !== undefined) {
      patch.company = cleanOptionalText(args.company, "Company", 120);
    }
    if (args.pipelineId !== undefined) {
      patch.pipelineId = pipeline._id;
    }
    if (args.stageId !== undefined) {
      patch.stageId = targetStageId;
    }
    if (args.dealValue !== undefined) {
      patch.dealValue = Number.isFinite(args.dealValue)
        ? Math.max(0, args.dealValue)
        : undefined;
    }
    if (args.currency !== undefined) {
      patch.currency = cleanOptionalText(
        args.currency,
        "Currency",
        10,
      )?.toUpperCase();
    }
    if (args.tags !== undefined) {
      patch.tags = cleanTags(args.tags);
    }
    if (args.notes !== undefined) {
      patch.notes = cleanOptionalText(args.notes, "Notes", 4000);
    }
    let ownerSynced = false;
    let nextAssignedTo: Id<"users"> | undefined = contact.assignedTo;
    let nextOperatorName: string | undefined = contact.assignedOperatorName;
    let nextOperatorPhone: string | undefined = contact.assignedOperatorPhone;

    if (args.clearAssignedTo) {
      ownerSynced = true;
      nextAssignedTo = undefined;
      nextOperatorName = undefined;
      nextOperatorPhone = undefined;
      patch.assignedTo = undefined;
      patch.assignedOperatorName = undefined;
      patch.assignedOperatorPhone = undefined;
    } else if (args.assignedTo !== undefined) {
      const membership = await ctx.db
        .query("workspaceMembers")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", contact.workspaceId).eq("userId", args.assignedTo!),
        )
        .unique();
      if (!membership) {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "Assigned team member does not belong to this workspace",
        });
      }
      const memberUser = await ctx.db.get("users", args.assignedTo);
      ownerSynced = true;
      nextAssignedTo = args.assignedTo;
      nextOperatorName = memberUser?.name?.trim() || memberUser?.email?.trim() || undefined;
      nextOperatorPhone = normalizePhone(membership.phoneNumber);
      patch.assignedTo = nextAssignedTo;
      patch.assignedOperatorName = nextOperatorName;
      patch.assignedOperatorPhone = nextOperatorPhone;
    }

    await ctx.db.patch("crmContacts", contact._id, patch);

    if (ownerSynced) {
      const convs = await ctx.db
        .query("crmConversations")
        .withIndex("by_contact", (q) => q.eq("contactId", contact._id))
        .take(20);
      await Promise.all(
        convs.map((conv) =>
          ctx.db.patch("crmConversations", conv._id, {
            assignedTo: nextAssignedTo,
            assignedOperatorName: nextOperatorName,
            assignedOperatorPhone: nextOperatorPhone,
          }),
        ),
      );
    }

    return contact._id;
  },
});

export const moveContactStage = mutation({
  args: {
    contactId: v.id("crmContacts"),
    stageId: v.string(),
    pipelineId: v.optional(v.id("crmPipelines")),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const contact = assertSameWorkspace(
      await ctx.db.get("crmContacts", args.contactId),
      args.workspaceId,
      "Contact",
    );
    await requireEditorRole(ctx, contact.workspaceId);
    await assertNotSuspended(ctx, contact.workspaceId);

    const targetPipelineId = args.pipelineId ?? contact.pipelineId;
    const pipeline = assertSameWorkspace(
      await ctx.db.get("crmPipelines", targetPipelineId),
      contact.workspaceId,
      "Pipeline",
    );

    if (!pipeline.stages.some((s) => s.id === args.stageId)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Target stage does not exist in this pipeline",
      });
    }

    const nowIso = new Date().toISOString();
    const targetStage = pipeline.stages.find((s) => s.id === args.stageId);
    const isWonStage =
      args.stageId.toLowerCase() === "won" ||
      targetStage?.name.trim().toLowerCase() === "won";

    const contactPatch: Partial<Doc<"crmContacts">> = {
      pipelineId: pipeline._id,
      stageId: args.stageId,
      updatedAt: nowIso,
    };

    if (isWonStage && !contact.wonAt) {
      contactPatch.wonAt = nowIso;
    }

    if (isWonStage && !contact.attributedToBrainAt) {
      const sourceParts = [
        contact.sourceFormName ? `Form "${contact.sourceFormName}"` : "",
        contact.sourceRotatorName
          ? `Rotator "${contact.sourceRotatorName}"`
          : "",
        contact.lastBroadcastName
          ? `Broadcast "${contact.lastBroadcastName}"`
          : "",
        contact.utmCampaign ? `Campaign "${contact.utmCampaign}"` : "",
      ].filter(Boolean);
      const sourceSummary =
        sourceParts.length > 0 ? sourceParts.join(" + ") : `Source: ${contact.source}`;
      const valueSummary =
        typeof contact.dealValue === "number" && contact.dealValue > 0
          ? ` (${contact.currency ?? "USD"} ${contact.dealValue.toLocaleString()})`
          : "";

      await ctx.db.insert("companyMemories", {
        workspaceId: contact.workspaceId,
        text: `Won deal: ${contact.name}${valueSummary} via ${sourceSummary}.`,
        kind: "decision",
        sourceRoomName: "Omni-Growth CRM",
        createdAt: nowIso,
      });
      contactPatch.attributedToBrainAt = nowIso;
    }

    await ctx.db.patch("crmContacts", contact._id, contactPatch);
    if (contact.stageId !== args.stageId) {
      await ctx.scheduler.runAfter(0, internal.crm_automations.fireEventAutomations, {
        workspaceId: contact.workspaceId,
        triggerType: "stage_changed",
        contactId: contact._id,
        stageId: args.stageId,
      });
    }
    return contact._id;
  },
});

export const deleteContact = mutation({
  args: {
    contactId: v.id("crmContacts"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const contact = assertSameWorkspace(
      await ctx.db.get("crmContacts", args.contactId),
      args.workspaceId,
      "Contact",
    );
    await requireEditorRole(ctx, contact.workspaceId);
    await assertNotSuspended(ctx, contact.workspaceId);

    const [tasks, conversations, suggestions] = await Promise.all([
      ctx.db
        .query("crmTasks")
        .withIndex("by_contact", (q) => q.eq("contactId", contact._id))
        .collect(),
      ctx.db
        .query("crmConversations")
        .withIndex("by_contact", (q) => q.eq("contactId", contact._id))
        .collect(),
      ctx.db
        .query("crmStageSuggestions")
        .withIndex("by_contact", (q) => q.eq("contactId", contact._id))
        .collect(),
    ]);

    for (const conv of conversations) {
      const messages = await ctx.db
        .query("crmMessages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", conv._id))
        .collect();
      await Promise.all(
        messages.map((m) => ctx.db.delete("crmMessages", m._id)),
      );
      await ctx.db.delete("crmConversations", conv._id);
    }

    await Promise.all([
      ...tasks.map((t) => ctx.db.delete("crmTasks", t._id)),
      ...suggestions.map((s) => ctx.db.delete("crmStageSuggestions", s._id)),
    ]);
    await ctx.db.delete("crmContacts", contact._id);
    return null;
  },
});

function normalizeImportPhone(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let digits = raw.replace(/\D/g, "").slice(0, 24);
  if (!digits) return undefined;
  if (digits.startsWith("0") && digits.length >= 8) {
    digits = `62${digits.slice(1)}`.slice(0, 24);
  }
  return digits.length >= 6 ? digits : undefined;
}

export const bulkImportContacts = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    rows: v.array(
      v.object({
        name: v.string(),
        phone: v.optional(v.string()),
        email: v.optional(v.string()),
        company: v.optional(v.string()),
        tags: v.optional(v.array(v.string())),
        notes: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    if (args.rows.length > 200) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Import up to 200 contacts per batch",
      });
    }

    let pipeline = await resolveContactPipeline(ctx, args.workspaceId, undefined);
    if (!pipeline) {
      const defaults = await ensureWorkspaceDefaults(ctx, args.workspaceId);
      pipeline = defaults.pipeline;
    }
    const defaultStageId = pipeline.stages[0]?.id ?? "new_lead";
    const nowIso = new Date().toISOString();

    let created = 0;
    let skipped = 0;
    for (const row of args.rows) {
      const name = row.name.trim().slice(0, 120);
      if (!name) {
        skipped += 1;
        continue;
      }
      const phone = normalizeImportPhone(row.phone);
      if (phone) {
        const existing = await ctx.db
          .query("crmContacts")
          .withIndex("by_workspace_and_phone", (q) =>
            q.eq("workspaceId", args.workspaceId).eq("phone", phone),
          )
          .first();
        if (existing) {
          skipped += 1;
          continue;
        }
      }
      const tags = (row.tags ?? [])
        .map((t) => t.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 12);
      await ctx.db.insert("crmContacts", {
        workspaceId: args.workspaceId,
        name,
        phone,
        email: row.email?.trim().slice(0, 160) || undefined,
        company: row.company?.trim().slice(0, 120) || undefined,
        pipelineId: pipeline._id,
        stageId: defaultStageId,
        tags,
        notes: row.notes?.trim().slice(0, 2000) || undefined,
        source: "manual",
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      created += 1;
    }
    return { created, skipped };
  },
});

export const bulkUpdateContacts = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    contactIds: v.array(v.id("crmContacts")),
    action: v.union(v.literal("add_tag"), v.literal("move_stage"), v.literal("delete")),
    tag: v.optional(v.string()),
    stageId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    const nowIso = new Date().toISOString();
    let updated = 0;

    for (const contactId of args.contactIds.slice(0, 100)) {
      const contact = await ctx.db.get("crmContacts", contactId);
      if (!contact || contact.workspaceId !== args.workspaceId) continue;

      if (args.action === "delete") {
        const [tasks, conversations, suggestions] = await Promise.all([
          ctx.db.query("crmTasks").withIndex("by_contact", (q) => q.eq("contactId", contact._id)).collect(),
          ctx.db.query("crmConversations").withIndex("by_contact", (q) => q.eq("contactId", contact._id)).collect(),
          ctx.db.query("crmStageSuggestions").withIndex("by_contact", (q) => q.eq("contactId", contact._id)).collect(),
        ]);
        for (const conv of conversations) {
          const msgs = await ctx.db.query("crmMessages").withIndex("by_conversation", (q) => q.eq("conversationId", conv._id)).collect();
          await Promise.all(msgs.map((m) => ctx.db.delete("crmMessages", m._id)));
          await ctx.db.delete("crmConversations", conv._id);
        }
        await Promise.all([
          ...tasks.map((t) => ctx.db.delete("crmTasks", t._id)),
          ...suggestions.map((s) => ctx.db.delete("crmStageSuggestions", s._id)),
        ]);
        await ctx.db.delete("crmContacts", contact._id);
        updated += 1;
      } else if (args.action === "add_tag" && args.tag?.trim()) {
        const nextTag = args.tag.trim().slice(0, 40);
        if (!contact.tags.includes(nextTag)) {
          await ctx.db.patch("crmContacts", contact._id, {
            tags: [...contact.tags, nextTag].slice(0, 20),
            updatedAt: nowIso,
          });
        }
        updated += 1;
      } else if (args.action === "move_stage" && args.stageId) {
        await ctx.db.patch("crmContacts", contact._id, {
          stageId: args.stageId,
          ...(args.stageId === "won" && !contact.wonAt ? { wonAt: nowIso } : {}),
          updatedAt: nowIso,
        });
        updated += 1;
      }
    }
    return { updated };
  },
});

export const mergeContacts = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    primaryId: v.id("crmContacts"),
    secondaryIds: v.array(v.id("crmContacts")),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    const primary = assertSameWorkspace(
      await ctx.db.get("crmContacts", args.primaryId),
      args.workspaceId,
      "Primary contact",
    );

    const tagSet = new Set(primary.tags);
    const noteParts = primary.notes ? [primary.notes] : [];
    const customFields: Record<string, string> = { ...(primary.customFields ?? {}) };
    let phone = primary.phone;
    let email = primary.email;
    let company = primary.company;

    for (const secId of args.secondaryIds) {
      if (secId === primary._id) continue;
      const sec = await ctx.db.get("crmContacts", secId);
      if (!sec || sec.workspaceId !== args.workspaceId) continue;

      if (!phone && sec.phone) phone = sec.phone;
      if (!email && sec.email) email = sec.email;
      if (!company && sec.company) company = sec.company;
      for (const t of sec.tags) tagSet.add(t);
      if (sec.customFields) {
        for (const [k, v] of Object.entries(sec.customFields)) {
          if (!customFields[k]) customFields[k] = v;
        }
      }
      if (sec.notes) noteParts.push(`[Merged from ${sec.name}]\n${sec.notes}`);

      const [tasks, conversations, suggestions] = await Promise.all([
        ctx.db.query("crmTasks").withIndex("by_contact", (q) => q.eq("contactId", sec._id)).collect(),
        ctx.db.query("crmConversations").withIndex("by_contact", (q) => q.eq("contactId", sec._id)).collect(),
        ctx.db.query("crmStageSuggestions").withIndex("by_contact", (q) => q.eq("contactId", sec._id)).collect(),
      ]);
      await Promise.all([
        ...tasks.map((t) => ctx.db.patch("crmTasks", t._id, { contactId: primary._id })),
        ...conversations.map((c) => ctx.db.patch("crmConversations", c._id, { contactId: primary._id })),
        ...suggestions.map((s) => ctx.db.patch("crmStageSuggestions", s._id, { contactId: primary._id })),
      ]);
      await ctx.db.delete("crmContacts", sec._id);
    }

    await ctx.db.patch("crmContacts", primary._id, {
      phone,
      email,
      company,
      tags: Array.from(tagSet).slice(0, 20),
      ...(Object.keys(customFields).length > 0 ? { customFields } : {}),
      notes: noteParts.join("\n\n").slice(0, 4000) || undefined,
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const listConversations = query({
  args: {
    workspaceId: v.id("workspaces"),
    status: v.optional(crmConversationStatus),
    mode: v.optional(crmConversationMode),
  },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");
    let conversations = await ctx.db
      .query("crmConversations")
      .withIndex("by_workspace_and_last_message", (q) =>
        q.eq("workspaceId", args.workspaceId),
      )
      .order("desc")
      .take(200);

    if (args.status) {
      conversations = conversations.filter((c) => c.status === args.status);
    }
    if (args.mode) {
      conversations = conversations.filter((c) => c.mode === args.mode);
    }

    const contacts = await Promise.all(
      conversations.map((c) => ctx.db.get("crmContacts", c.contactId)),
    );

    const mapped = conversations.map((conv, idx) => {
      const contact = contacts[idx];
      return {
        ...conv,
        contact: contact
          ? {
              _id: contact._id,
              name: contact.name,
              phone: contact.phone,
              company: contact.company,
              stageId: contact.stageId,
              pipelineId: contact.pipelineId,
              assignedTo: contact.assignedTo,
              assignedOperatorName: contact.assignedOperatorName,
              isDemo: contact.isDemo,
            }
          : null,
      };
    });
    if (isRestrictedRep) {
      return mapped.filter((c) => c.contact?.assignedTo === membership.userId);
    }
    return mapped;
  },
});

export const getConversation = query({
  args: {
    conversationId: v.id("crmConversations"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const conversation = assertSameWorkspace(
      await ctx.db.get("crmConversations", args.conversationId),
      args.workspaceId,
      "Conversation",
    );
    await requireMember(ctx, conversation.workspaceId);

    const [contact, channel, messages] = await Promise.all([
      ctx.db.get("crmContacts", conversation.contactId),
      ctx.db.get("whatsappChannels", conversation.channelId),
      ctx.db
        .query("crmMessages")
        .withIndex("by_conversation", (q) =>
          q.eq("conversationId", conversation._id),
        )
        .order("asc")
        .take(250),
    ]);

    return {
      conversation,
      contact,
      channel: channel
        ? {
            _id: channel._id,
            label: channel.label,
            phoneNumber: channel.phoneNumber,
            status: channel.status,
          }
        : null,
      messages,
    };
  },
});

export const markConversationRead = mutation({
  args: {
    conversationId: v.id("crmConversations"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const conversation = assertSameWorkspace(
      await ctx.db.get("crmConversations", args.conversationId),
      args.workspaceId,
      "Conversation",
    );
    await requireEditorRole(ctx, conversation.workspaceId);
    await ctx.db.patch("crmConversations", conversation._id, {
      unreadCount: 0,
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const setConversationMode = mutation({
  args: {
    conversationId: v.id("crmConversations"),
    mode: crmConversationMode,
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const conversation = assertSameWorkspace(
      await ctx.db.get("crmConversations", args.conversationId),
      args.workspaceId,
      "Conversation",
    );
    await requireEditorRole(ctx, conversation.workspaceId);
    await assertNotSuspended(ctx, conversation.workspaceId);

    const patch: Partial<Doc<"crmConversations">> = {
      mode: args.mode,
      updatedAt: new Date().toISOString(),
    };
    if (args.mode === "ai" && conversation.status === "needs_human") {
      patch.status = "open";
      patch.escalationReason = undefined;
    }

    await ctx.db.patch("crmConversations", conversation._id, patch);
    return conversation._id;
  },
});

export const setConversationStatus = mutation({
  args: {
    conversationId: v.id("crmConversations"),
    status: crmConversationStatus,
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const conversation = assertSameWorkspace(
      await ctx.db.get("crmConversations", args.conversationId),
      args.workspaceId,
      "Conversation",
    );
    await requireEditorRole(ctx, conversation.workspaceId);
    await assertNotSuspended(ctx, conversation.workspaceId);

    await ctx.db.patch("crmConversations", conversation._id, {
      status: args.status,
      updatedAt: new Date().toISOString(),
    });
    return conversation._id;
  },
});

export const sendHumanReply = mutation({
  args: {
    conversationId: v.id("crmConversations"),
    content: v.string(),
    workspaceId: v.optional(v.id("workspaces")),
    externalMessageId: v.optional(v.string()),
    deliveryStatus: v.optional(
      v.union(
        v.literal("queued"),
        v.literal("sent"),
        v.literal("delivered"),
        v.literal("read"),
        v.literal("failed"),
      ),
    ),
    deliveryError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const conversation = assertSameWorkspace(
      await ctx.db.get("crmConversations", args.conversationId),
      args.workspaceId,
      "Conversation",
    );
    const { user } = await requireEditorRole(ctx, conversation.workspaceId);
    await assertNotSuspended(ctx, conversation.workspaceId);

    const content = cleanText(args.content, "Reply", { min: 1, max: 4000 });
    const nowIso = new Date().toISOString();

    const messageId = await ctx.db.insert("crmMessages", {
      workspaceId: conversation.workspaceId,
      conversationId: conversation._id,
      direction: "outbound_human",
      senderUserId: user._id,
      senderName: user.name ?? user.email ?? "Teammate",
      content,
      ...(args.externalMessageId
        ? { externalMessageId: args.externalMessageId.slice(0, 200) }
        : {}),
      ...(args.deliveryStatus ? { deliveryStatus: args.deliveryStatus } : {}),
      ...(args.deliveryError
        ? { deliveryError: args.deliveryError.slice(0, 300) }
        : {}),
      createdAt: nowIso,
    });

    await ctx.db.patch("crmConversations", conversation._id, {
      mode: "manual",
      status: "open",
      unreadCount: 0,
      lastMessageAt: nowIso,
      lastMessagePreview: content.slice(0, 120),
      escalationReason: undefined,
      updatedAt: nowIso,
    });

    const contact = await ctx.db.get("crmContacts", conversation.contactId);
    if (contact) {
      await ctx.db.patch("crmContacts", contact._id, {
        lastContactedAt: nowIso,
        updatedAt: nowIso,
      });
    }

    return messageId;
  },
});

export const addWhisperNote = mutation({
  args: {
    conversationId: v.id("crmConversations"),
    content: v.string(),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const conversation = assertSameWorkspace(
      await ctx.db.get("crmConversations", args.conversationId),
      args.workspaceId,
      "Conversation",
    );
    const { user } = await requireEditorRole(ctx, conversation.workspaceId);
    await assertNotSuspended(ctx, conversation.workspaceId);

    const content = cleanText(args.content, "Whisper note", {
      min: 1,
      max: 4000,
    });
    const nowIso = new Date().toISOString();

    const messageId = await ctx.db.insert("crmMessages", {
      workspaceId: conversation.workspaceId,
      conversationId: conversation._id,
      direction: "whisper",
      senderUserId: user._id,
      senderName: user.name ?? user.email ?? "Teammate",
      content,
      createdAt: nowIso,
    });

    await ctx.db.patch("crmConversations", conversation._id, {
      updatedAt: nowIso,
    });

    return messageId;
  },
});

export const startContactConversation = mutation({
  args: {
    contactId: v.id("crmContacts"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const contact = assertSameWorkspace(
      await ctx.db.get("crmContacts", args.contactId),
      args.workspaceId,
      "Contact",
    );
    await requireEditorRole(ctx, contact.workspaceId);
    await assertNotSuspended(ctx, contact.workspaceId);

    const existing = await ctx.db
      .query("crmConversations")
      .withIndex("by_contact", (q) => q.eq("contactId", contact._id))
      .first();
    if (existing) return existing._id;

    const nowIso = new Date().toISOString();
    const channels = await ctx.db
      .query("whatsappChannels")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", contact.workspaceId))
      .take(10);
    const preferredChannel =
      channels.find((c) => c.status === "connected") ?? channels[0];

    let channelId = preferredChannel?._id;
    if (!channelId) {
      channelId = await ctx.db.insert("whatsappChannels", {
        workspaceId: contact.workspaceId,
        scope: "workspace",
        label: "Main WhatsApp",
        status: "disconnected",
        autoReplyEnabled: false,
        ignoreGroups: true,
        dailyLimitEnabled: true,
        dailyLimitCount: 50,
        dailySentCount: 0,
        scheduleEnabled: false,
        activeDays: [1, 2, 3, 4, 5, 6],
        startHour: 9,
        endHour: 18,
        timezoneOffsetMinutes: 420,
        updatedAt: nowIso,
      });
    }

    const phoneDigits = normalizePhone(contact.phone);
    const externalJid = phoneDigits
      ? `${phoneDigits}@s.whatsapp.net`
      : `contact:${contact._id}`;

    return await ctx.db.insert("crmConversations", {
      workspaceId: contact.workspaceId,
      contactId: contact._id,
      channelId,
      externalJid,
      mode: "manual",
      status: "open",
      ...(contact.assignedTo ? { assignedTo: contact.assignedTo } : {}),
      ...(contact.assignedOperatorName
        ? { assignedOperatorName: contact.assignedOperatorName }
        : {}),
      ...(contact.assignedOperatorPhone
        ? { assignedOperatorPhone: contact.assignedOperatorPhone }
        : {}),
      unreadCount: 0,
      lastMessageAt: nowIso,
      lastMessagePreview: contact.notes?.slice(0, 120),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  },
});

export const listTasks = query({
  args: {
    workspaceId: v.id("workspaces"),
    contactId: v.optional(v.id("crmContacts")),
    includeCompleted: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");

    let tasks: Doc<"crmTasks">[];
    if (args.contactId) {
      assertSameWorkspace(
        await ctx.db.get("crmContacts", args.contactId),
        args.workspaceId,
        "Contact",
      );
      tasks = await ctx.db
        .query("crmTasks")
        .withIndex("by_contact", (q) => q.eq("contactId", args.contactId))
        .take(200);
    } else {
      tasks = await ctx.db
        .query("crmTasks")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(300);
    }

    if (args.includeCompleted === false) {
      tasks = tasks.filter((t) => !t.completed);
    }

    return tasks.sort((a, b) => {
      if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
      return b.createdAt.localeCompare(a.createdAt);
    });
  },
});

export const createTask = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    contactId: v.optional(v.id("crmContacts")),
    title: v.string(),
    description: v.optional(v.string()),
    dueAt: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    if (args.contactId) {
      assertSameWorkspace(
        await ctx.db.get("crmContacts", args.contactId),
        args.workspaceId,
        "Contact",
      );
    }

    const nowIso = new Date().toISOString();
    return await ctx.db.insert("crmTasks", {
      workspaceId: args.workspaceId,
      contactId: args.contactId,
      title: cleanText(args.title, "Task title", { min: 1, max: 200 }),
      description: cleanOptionalText(args.description, "Description", 4000),
      dueAt: cleanOptionalText(args.dueAt, "Due date", 60),
      completed: false,
      assignedTo: args.assignedTo,
      createdBy: user._id,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  },
});

export const toggleTask = mutation({
  args: {
    taskId: v.id("crmTasks"),
    completed: v.optional(v.boolean()),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const task = assertSameWorkspace(
      await ctx.db.get("crmTasks", args.taskId),
      args.workspaceId,
      "Task",
    );
    await requireEditorRole(ctx, task.workspaceId);
    await assertNotSuspended(ctx, task.workspaceId);

    const nextCompleted = args.completed ?? !task.completed;
    const nowIso = new Date().toISOString();
    await ctx.db.patch("crmTasks", task._id, {
      completed: nextCompleted,
      completedAt: nextCompleted ? nowIso : undefined,
      updatedAt: nowIso,
    });
    return task._id;
  },
});

export const deleteTask = mutation({
  args: {
    taskId: v.id("crmTasks"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const task = assertSameWorkspace(
      await ctx.db.get("crmTasks", args.taskId),
      args.workspaceId,
      "Task",
    );
    await requireEditorRole(ctx, task.workspaceId);
    await assertNotSuspended(ctx, task.workspaceId);
    await ctx.db.delete("crmTasks", task._id);
    return null;
  },
});

export const getSettings = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");
    const existing = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const broadcastQuota = await resolveBroadcastDayAndQuota(
      ctx,
      args.workspaceId,
      existing,
    );

    if (!existing) {
      return {
        workspaceId: args.workspaceId,
        escalationKeywords: DEFAULT_ESCALATION_KEYWORDS,
        autoCreateContacts: true,
        defaultCurrency: DEFAULT_CURRENCY,
        deviceAlertEnabled: false,
        deviceAlertNumbers: [] as string[],
        deviceAlertWaitSeconds: DEFAULT_DEVICE_ALERT_WAIT_SECONDS,
        deviceAlertCooldownMinutes: DEFAULT_DEVICE_ALERT_COOLDOWN_MINUTES,
        lastDeviceAlertAt: undefined,
        broadcastIntervalSeconds: broadcastQuota.broadcastIntervalSeconds,
        broadcastJitterEnabled: broadcastQuota.broadcastJitterEnabled,
        broadcastDailyLimitEnabled: broadcastQuota.broadcastDailyLimitEnabled,
        broadcastDailyLimit: broadcastQuota.broadcastDailyLimit,
        broadcastDailySentCount: broadcastQuota.broadcastDailySentCount,
        broadcastSentDay: broadcastQuota.today,
        broadcastRemainingToday: broadcastQuota.broadcastRemainingToday,
        restrictSalesToAssigned: false,
        slaReassignMinutes: 0,
        metaPixelId: "",
        ga4MeasurementId: "",
        tiktokPixelId: "",
        webhookUrl: "",
        updatedAt: "",
      };
    }
    return {
      ...existing,
      deviceAlertEnabled: existing.deviceAlertEnabled ?? false,
      deviceAlertNumbers: existing.deviceAlertNumbers ?? [],
      deviceAlertWaitSeconds:
        existing.deviceAlertWaitSeconds ?? DEFAULT_DEVICE_ALERT_WAIT_SECONDS,
      deviceAlertCooldownMinutes:
        existing.deviceAlertCooldownMinutes ??
        DEFAULT_DEVICE_ALERT_COOLDOWN_MINUTES,
      broadcastIntervalSeconds: broadcastQuota.broadcastIntervalSeconds,
      broadcastJitterEnabled: broadcastQuota.broadcastJitterEnabled,
      broadcastDailyLimitEnabled: broadcastQuota.broadcastDailyLimitEnabled,
      broadcastDailyLimit: broadcastQuota.broadcastDailyLimit,
      broadcastDailySentCount: broadcastQuota.broadcastDailySentCount,
      broadcastSentDay: broadcastQuota.today,
      broadcastRemainingToday: broadcastQuota.broadcastRemainingToday,
      restrictSalesToAssigned: existing.restrictSalesToAssigned ?? false,
      slaReassignMinutes: existing.slaReassignMinutes ?? 0,
      metaPixelId: existing.metaPixelId ?? "",
      ga4MeasurementId: existing.ga4MeasurementId ?? "",
      tiktokPixelId: existing.tiktokPixelId ?? "",
      webhookUrl: existing.webhookUrl ?? "",
    };
  },
});

export const updateSettings = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    escalationKeywords: v.array(v.string()),
    autoCreateContacts: v.boolean(),
    defaultCurrency: v.string(),
    deviceAlertEnabled: v.optional(v.boolean()),
    deviceAlertNumbers: v.optional(v.array(v.string())),
    deviceAlertWaitSeconds: v.optional(v.number()),
    deviceAlertCooldownMinutes: v.optional(v.number()),
    broadcastIntervalSeconds: v.optional(v.number()),
    broadcastJitterEnabled: v.optional(v.boolean()),
    broadcastDailyLimitEnabled: v.optional(v.boolean()),
    broadcastDailyLimit: v.optional(v.number()),
    restrictSalesToAssigned: v.optional(v.boolean()),
    slaReassignMinutes: v.optional(v.number()),
    metaPixelId: v.optional(v.string()),
    ga4MeasurementId: v.optional(v.string()),
    tiktokPixelId: v.optional(v.string()),
    webhookUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const escalationKeywords = cleanKeywords(args.escalationKeywords);
    const defaultCurrency = cleanText(args.defaultCurrency, "Currency", {
      min: 1,
      max: 10,
    }).toUpperCase();
    const nowIso = new Date().toISOString();

    const existing = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();

    const deviceAlertEnabled =
      args.deviceAlertEnabled ?? existing?.deviceAlertEnabled ?? false;
    const deviceAlertNumbers =
      args.deviceAlertNumbers !== undefined
        ? cleanAlertNumbers(args.deviceAlertNumbers)
        : (existing?.deviceAlertNumbers ?? []);
    const deviceAlertWaitSeconds = clampInt(
      args.deviceAlertWaitSeconds,
      30,
      3600,
      existing?.deviceAlertWaitSeconds ?? DEFAULT_DEVICE_ALERT_WAIT_SECONDS,
    );
    const deviceAlertCooldownMinutes = clampInt(
      args.deviceAlertCooldownMinutes,
      5,
      1440,
      existing?.deviceAlertCooldownMinutes ??
        DEFAULT_DEVICE_ALERT_COOLDOWN_MINUTES,
    );
    const broadcastIntervalSeconds = clampInt(
      args.broadcastIntervalSeconds,
      1,
      300,
      existing?.broadcastIntervalSeconds ?? DEFAULT_BROADCAST_INTERVAL_SECONDS,
    );
    const broadcastJitterEnabled =
      args.broadcastJitterEnabled ??
      existing?.broadcastJitterEnabled ??
      DEFAULT_BROADCAST_JITTER_ENABLED;
    const broadcastDailyLimitEnabled =
      args.broadcastDailyLimitEnabled ??
      existing?.broadcastDailyLimitEnabled ??
      DEFAULT_BROADCAST_DAILY_LIMIT_ENABLED;
    const broadcastDailyLimit = clampInt(
      args.broadcastDailyLimit,
      1,
      5000,
      existing?.broadcastDailyLimit ?? DEFAULT_BROADCAST_DAILY_LIMIT,
    );
    const restrictSalesToAssigned =
      args.restrictSalesToAssigned ?? existing?.restrictSalesToAssigned ?? false;
    const slaReassignMinutes =
      args.slaReassignMinutes !== undefined
        ? clampInt(args.slaReassignMinutes, 0, 1440, 0)
        : (existing?.slaReassignMinutes ?? 0);
    const metaPixelId =
      args.metaPixelId !== undefined
        ? args.metaPixelId.trim().slice(0, 64)
        : (existing?.metaPixelId ?? "");
    const ga4MeasurementId =
      args.ga4MeasurementId !== undefined
        ? args.ga4MeasurementId.trim().slice(0, 64)
        : (existing?.ga4MeasurementId ?? "");
    const tiktokPixelId =
      args.tiktokPixelId !== undefined
        ? args.tiktokPixelId.trim().slice(0, 64)
        : (existing?.tiktokPixelId ?? "");
    const rawWebhook =
      args.webhookUrl !== undefined
        ? args.webhookUrl.trim().slice(0, 500)
        : (existing?.webhookUrl ?? "");
    if (rawWebhook && !/^https?:\/\/.+/i.test(rawWebhook)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Webhook URL must start with https:// or http://",
      });
    }

    if (existing) {
      await ctx.db.patch("crmSettings", existing._id, {
        escalationKeywords,
        autoCreateContacts: args.autoCreateContacts,
        defaultCurrency,
        deviceAlertEnabled,
        deviceAlertNumbers,
        deviceAlertWaitSeconds,
        deviceAlertCooldownMinutes,
        broadcastIntervalSeconds,
        broadcastJitterEnabled,
        broadcastDailyLimitEnabled,
        broadcastDailyLimit,
        restrictSalesToAssigned,
        slaReassignMinutes,
        metaPixelId,
        ga4MeasurementId,
        tiktokPixelId,
        webhookUrl: rawWebhook,
        updatedAt: nowIso,
      });
      return existing._id;
    }

    return await ctx.db.insert("crmSettings", {
      workspaceId: args.workspaceId,
      escalationKeywords,
      autoCreateContacts: args.autoCreateContacts,
      defaultCurrency,
      deviceAlertEnabled,
      deviceAlertNumbers,
      deviceAlertWaitSeconds,
      deviceAlertCooldownMinutes,
      broadcastIntervalSeconds,
      broadcastJitterEnabled,
      broadcastDailyLimitEnabled,
      broadcastDailyLimit,
      restrictSalesToAssigned,
      slaReassignMinutes,
      metaPixelId,
      ga4MeasurementId,
      tiktokPixelId,
      webhookUrl: rawWebhook,
      updatedAt: nowIso,
    });
  },
});

export const getCampaignAttributionStats = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const contacts = await ctx.db
      .query("crmContacts")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(1000);

    const groups = new Map<
      string,
      {
        key: string;
        utmSource: string;
        utmCampaign: string;
        leads: number;
        wonCount: number;
        pipelineValue: number;
        wonRevenue: number;
      }
    >();

    for (const c of contacts) {
      const noteSrc = c.notes?.match(/UTM Source:\s*([^\n]+)/i)?.[1]?.trim();
      const noteCamp = c.notes?.match(/UTM Campaign:\s*([^\n]+)/i)?.[1]?.trim();
      const src =
        c.utmSource?.trim() ||
        noteSrc ||
        (c.sourceFormName ? `form:${c.sourceFormName}` : c.source);
      const camp = c.utmCampaign?.trim() || noteCamp || "—";
      const key = `${src}::${camp}`;
      const row = groups.get(key) ?? {
        key,
        utmSource: src,
        utmCampaign: camp,
        leads: 0,
        wonCount: 0,
        pipelineValue: 0,
        wonRevenue: 0,
      };
      row.leads += 1;
      const val = c.dealValue ?? 0;
      row.pipelineValue += val;
      if (c.stageId === "won") {
        row.wonCount += 1;
        row.wonRevenue += val;
      }
      groups.set(key, row);
    }

    return Array.from(groups.values())
      .sort((a, b) => b.wonRevenue - a.wonRevenue || b.leads - a.leads)
      .slice(0, 20);
  },
});

export const listCatalogItems = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db
      .query("crmCatalogItems")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(200);
  },
});

export const saveCatalogItem = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    itemId: v.optional(v.id("crmCatalogItems")),
    name: v.string(),
    category: v.optional(v.string()),
    price: v.number(),
    currency: v.string(),
    depositPercent: v.optional(v.number()),
    description: v.optional(v.string()),
    brochureUrl: v.optional(v.string()),
    active: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    const name = cleanText(args.name, "Item name", { min: 1, max: 120 });
    const price = Math.max(0, Math.round(args.price));
    const currency = cleanText(args.currency || "IDR", "Currency", { min: 1, max: 10 }).toUpperCase();
    const depositPercent =
      args.depositPercent !== undefined
        ? Math.min(100, Math.max(0, Math.round(args.depositPercent)))
        : undefined;
    const brochureUrl = args.brochureUrl?.trim().slice(0, 500) || undefined;
    if (brochureUrl && !/^https?:\/\/.+/i.test(brochureUrl)) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Brochure URL must start with https:// or http://",
      });
    }
    const nowIso = new Date().toISOString();

    if (args.itemId) {
      const existing = assertSameWorkspace(
        await ctx.db.get("crmCatalogItems", args.itemId),
        args.workspaceId,
        "Catalog item",
      );
      await ctx.db.patch("crmCatalogItems", existing._id, {
        name,
        category: args.category?.trim().slice(0, 60) || undefined,
        price,
        currency,
        depositPercent,
        description: args.description?.trim().slice(0, 1000) || undefined,
        brochureUrl,
        active: args.active ?? existing.active,
        updatedAt: nowIso,
      });
      return existing._id;
    }

    return await ctx.db.insert("crmCatalogItems", {
      workspaceId: args.workspaceId,
      name,
      category: args.category?.trim().slice(0, 60) || undefined,
      price,
      currency,
      depositPercent,
      description: args.description?.trim().slice(0, 1000) || undefined,
      brochureUrl,
      active: args.active ?? true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  },
});

export const deleteCatalogItem = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    itemId: v.id("crmCatalogItems"),
  },
  handler: async (ctx, args) => {
    const item = assertSameWorkspace(
      await ctx.db.get("crmCatalogItems", args.itemId),
      args.workspaceId,
      "Catalog item",
    );
    await requireEditorRole(ctx, item.workspaceId);
    await assertNotSuspended(ctx, item.workspaceId);
    await ctx.db.delete("crmCatalogItems", item._id);
    return null;
  },
});

export const runSlaReassignment = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const slaMinutes = settings?.slaReassignMinutes ?? 0;
    if (slaMinutes <= 0) {
      return { reassigned: 0 };
    }

    const members = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", args.workspaceId))
      .take(100);
    const eligible = members.filter((m) => m.role !== "viewer");
    if (eligible.length === 0) return { reassigned: 0 };

    const cutoffMs = Date.now() - slaMinutes * 60_000;
    const contacts = await ctx.db
      .query("crmContacts")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(500);

    let reassigned = 0;
    let cursor = 0;
    const nowIso = new Date().toISOString();

    for (const contact of contacts) {
      if (contact.stageId !== "new_lead") continue;
      const updatedMs = Date.parse(contact.updatedAt);
      if (!Number.isFinite(updatedMs) || updatedMs > cutoffMs) continue;

      let nextMember = eligible[cursor % eligible.length]!;
      if (eligible.length > 1 && nextMember.userId === contact.assignedTo) {
        cursor += 1;
        nextMember = eligible[cursor % eligible.length]!;
      }
      cursor += 1;

      await ctx.db.patch("crmContacts", contact._id, {
        assignedTo: nextMember.userId,
        notes: [
          contact.notes,
          `[SLA ${slaMinutes}m] Auto-reassigned for speed-to-lead follow-up.`,
        ]
          .filter(Boolean)
          .join("\n\n")
          .slice(0, 4000),
        updatedAt: nowIso,
      });
      reassigned += 1;
    }

    return { reassigned };
  },
});

export const updateBroadcastSettings = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    broadcastIntervalSeconds: v.optional(v.number()),
    broadcastJitterEnabled: v.optional(v.boolean()),
    broadcastDailyLimitEnabled: v.optional(v.boolean()),
    broadcastDailyLimit: v.optional(v.number()),
    restrictSalesToAssigned: v.optional(v.boolean()),
    slaReassignMinutes: v.optional(v.number()),
    metaPixelId: v.optional(v.string()),
    ga4MeasurementId: v.optional(v.string()),
    tiktokPixelId: v.optional(v.string()),
    webhookUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const { settings } = await ensureWorkspaceDefaults(ctx, args.workspaceId);
    const nowIso = new Date().toISOString();

    const broadcastIntervalSeconds = clampInt(
      args.broadcastIntervalSeconds,
      1,
      300,
      settings.broadcastIntervalSeconds ?? DEFAULT_BROADCAST_INTERVAL_SECONDS,
    );
    const broadcastJitterEnabled =
      args.broadcastJitterEnabled ??
      settings.broadcastJitterEnabled ??
      DEFAULT_BROADCAST_JITTER_ENABLED;
    const broadcastDailyLimitEnabled =
      args.broadcastDailyLimitEnabled ??
      settings.broadcastDailyLimitEnabled ??
      DEFAULT_BROADCAST_DAILY_LIMIT_ENABLED;
    const broadcastDailyLimit = clampInt(
      args.broadcastDailyLimit,
      1,
      5000,
      settings.broadcastDailyLimit ?? DEFAULT_BROADCAST_DAILY_LIMIT,
    );

    await ctx.db.patch("crmSettings", settings._id, {
      broadcastIntervalSeconds,
      broadcastJitterEnabled,
      broadcastDailyLimitEnabled,
      broadcastDailyLimit,
      updatedAt: nowIso,
    });
    return settings._id;
  },
});

export const recordInboundFromWhatsApp = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    channelId: v.id("whatsappChannels"),
    externalJid: v.string(),
    senderPhone: v.optional(v.string()),
    senderName: v.optional(v.string()),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const nowIso = new Date().toISOString();
    const content = args.content.slice(0, 4000);
    const lowerJid = args.externalJid.toLowerCase();
    const lidDigits = lowerJid.endsWith("@lid")
      ? normalizePhone((args.externalJid.split("@")[0] ?? "").split(":")[0])
      : undefined;
    const phone = jidToPhone(args.externalJid, args.senderPhone);
    const { pipeline, settings } = await ensureWorkspaceDefaults(
      ctx,
      args.workspaceId,
    );

    let conversation = await ctx.db
      .query("crmConversations")
      .withIndex("by_channel_and_jid", (q) =>
        q.eq("channelId", args.channelId).eq("externalJid", args.externalJid),
      )
      .first();

    let contactByPhone: Doc<"crmContacts"> | null = null;
    if (phone) {
      contactByPhone = await ctx.db
        .query("crmContacts")
        .withIndex("by_workspace_and_phone", (q) =>
          q.eq("workspaceId", args.workspaceId).eq("phone", phone),
        )
        .first();
    }

    let conversationContact: Doc<"crmContacts"> | null = conversation
      ? await ctx.db.get("crmContacts", conversation.contactId)
      : null;
    if (
      conversationContact &&
      conversationContact.workspaceId !== args.workspaceId
    ) {
      conversationContact = null;
    }

    let createdContact = false;
    let contact: Doc<"crmContacts"> | null =
      contactByPhone ?? conversationContact;

    // Self-heal an existing @lid-corrupted contact when the real phone is now resolved.
    if (
      conversationContact &&
      phone &&
      (!conversationContact.phone ||
        (lidDigits && conversationContact.phone === lidDigits))
    ) {
      if (!contactByPhone || contactByPhone._id === conversationContact._id) {
        const cleanedSenderName = args.senderName?.trim().slice(0, 120);
        const shouldFixName =
          Boolean(cleanedSenderName) &&
          (conversationContact.name === lidDigits ||
            conversationContact.name === args.externalJid ||
            conversationContact.name === `+${lidDigits}`);
        await ctx.db.patch("crmContacts", conversationContact._id, {
          phone,
          ...(shouldFixName ? { name: cleanedSenderName } : {}),
          updatedAt: nowIso,
        });
        contact = (await ctx.db.get("crmContacts", conversationContact._id))!;
      } else {
        contact = contactByPhone;
      }
    }

    if (!contact) {
      createdContact = true;
      const displayName =
        args.senderName?.trim().slice(0, 120) ||
        phone ||
        args.externalJid.slice(0, 120);
      const contactId = await ctx.db.insert("crmContacts", {
        workspaceId: args.workspaceId,
        name: displayName,
        ...(phone ? { phone } : {}),
        pipelineId: pipeline._id,
        stageId: pipeline.stages[0]?.id ?? "new_lead",
        tags: [],
        source: "whatsapp",
        lastContactedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      contact = (await ctx.db.get("crmContacts", contactId))!;
    } else {
      const cleanedSenderName = args.senderName?.trim().slice(0, 120);
      const shouldUpdateName =
        Boolean(cleanedSenderName) &&
        (contact.name === phone ||
          contact.name === args.externalJid ||
          (lidDigits !== undefined && contact.name === lidDigits));
      const shouldFillMissingPhone =
        Boolean(phone) &&
        (!contact.phone || (lidDigits !== undefined && contact.phone === lidDigits));
      await ctx.db.patch("crmContacts", contact._id, {
        ...(shouldUpdateName ? { name: cleanedSenderName } : {}),
        ...(shouldFillMissingPhone ? { phone } : {}),
        lastContactedAt: nowIso,
        updatedAt: nowIso,
      });
      contact = (await ctx.db.get("crmContacts", contact._id))!;
    }

    // Match rotator lead ownership for new or unassigned inbound WhatsApp conversations.
    type MatchedAttribution = {
      clickId?: Id<"crmRotatorClicks">;
      rotatorId: Id<"crmRotatorLinks">;
      rotatorName: string;
      operatorName: string;
      operatorPhone: string;
      operatorUserId?: Id<"users">;
      utmSource?: string;
      utmMedium?: string;
      utmCampaign?: string;
      utmSummary?: string;
    };
    let matchedAttribution: MatchedAttribution | null = null;
    const isUnassigned = !conversation?.assignedTo && !conversation?.assignedOperatorName && !contact.assignedTo && !contact.assignedOperatorName;

    if (isUnassigned) {
      const fiveMinAgoIso = new Date(Date.now() - 5 * 60_000).toISOString();
      const recentClicks = await ctx.db
        .query("crmRotatorClicks")
        .withIndex("by_workspace_and_created", (q) =>
          q.eq("workspaceId", args.workspaceId).gte("createdAt", fiveMinAgoIso),
        )
        .order("desc")
        .take(25);
      const unmatchedClicks = recentClicks.filter((c) => !c.matchedContactId);

      const matchesOperatorName = (opName: string): boolean => {
        const cleaned = opName.trim();
        if (cleaned.length < 2) return false;
        const escaped = cleaned.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(content);
      };

      const exactClick = unmatchedClicks.find((c) => matchesOperatorName(c.operatorName));
      const pickedClick = exactClick ?? unmatchedClicks[0];

      if (pickedClick) {
        const rotatorDoc = await ctx.db.get("crmRotatorLinks", pickedClick.rotatorId);
        const utmParts = [
          pickedClick.utmSource ? `source: ${pickedClick.utmSource}` : "",
          pickedClick.utmMedium ? `medium: ${pickedClick.utmMedium}` : "",
          pickedClick.utmCampaign ? `campaign: ${pickedClick.utmCampaign}` : "",
        ].filter(Boolean);
        matchedAttribution = {
          clickId: pickedClick._id,
          rotatorId: pickedClick.rotatorId,
          rotatorName: rotatorDoc?.name ?? "Rotator Link",
          operatorName: pickedClick.operatorName,
          operatorPhone: pickedClick.operatorPhone,
          operatorUserId: pickedClick.operatorUserId,
          ...(pickedClick.utmSource ? { utmSource: pickedClick.utmSource } : {}),
          ...(pickedClick.utmMedium ? { utmMedium: pickedClick.utmMedium } : {}),
          ...(pickedClick.utmCampaign ? { utmCampaign: pickedClick.utmCampaign } : {}),
          ...(utmParts.length > 0 ? { utmSummary: `Rotator (${utmParts.join(", ")})` } : {}),
        };
      } else {
        // Fallback: match active rotator operator name in message (e.g. "Hi Nico, ...") even after 5m.
        const rotators = await ctx.db
          .query("crmRotatorLinks")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
          .take(50);
        const matchingChannelRotators = rotators
          .filter((r) => r.status === "active")
          .sort(
            (a, b) =>
              Number(b.companyChannelId === args.channelId) -
              Number(a.companyChannelId === args.channelId),
          );
        for (const r of matchingChannelRotators) {
          const op = r.operators.find(
            (o) => o.active !== false && matchesOperatorName(o.name),
          );
          if (op) {
            matchedAttribution = {
              rotatorId: r._id,
              rotatorName: r.name,
              operatorName: op.name,
              operatorPhone: op.phone,
              operatorUserId: op.userId,
            };
            break;
          }
        }
      }

      if (matchedAttribution) {
        if (matchedAttribution.clickId) {
          await ctx.db.patch("crmRotatorClicks", matchedAttribution.clickId, {
            matchedContactId: contact._id,
          });
        }
        const nextNotes = matchedAttribution.utmSummary
          ? [contact.notes, matchedAttribution.utmSummary]
              .filter((p): p is string => Boolean(p && p.trim()))
              .join("\n")
              .slice(0, 4000)
          : contact.notes;
        await ctx.db.patch("crmContacts", contact._id, {
          ...(matchedAttribution.operatorUserId
            ? { assignedTo: matchedAttribution.operatorUserId }
            : {}),
          assignedOperatorName: matchedAttribution.operatorName,
          assignedOperatorPhone: matchedAttribution.operatorPhone,
          ...(!contact.sourceRotatorId
            ? {
                sourceRotatorId: matchedAttribution.rotatorId,
                sourceRotatorName: matchedAttribution.rotatorName,
              }
            : {}),
          ...(!contact.utmSource && matchedAttribution.utmSource
            ? { utmSource: matchedAttribution.utmSource }
            : {}),
          ...(!contact.utmMedium && matchedAttribution.utmMedium
            ? { utmMedium: matchedAttribution.utmMedium }
            : {}),
          ...(!contact.utmCampaign && matchedAttribution.utmCampaign
            ? { utmCampaign: matchedAttribution.utmCampaign }
            : {}),
          ...(nextNotes !== contact.notes ? { notes: nextNotes } : {}),
          updatedAt: nowIso,
        });
        contact = (await ctx.db.get("crmContacts", contact._id))!;
      }
    }

    const lowerContent = content.toLowerCase();
    const matchedKeyword = settings.escalationKeywords.find(
      (kw) => kw.length > 0 && lowerContent.includes(kw.toLowerCase()),
    );
    const escalated = Boolean(matchedKeyword);

    const assignedTo = matchedAttribution?.operatorUserId ?? conversation?.assignedTo ?? contact.assignedTo;
    const assignedOperatorName =
      matchedAttribution?.operatorName ?? conversation?.assignedOperatorName ?? contact.assignedOperatorName;
    const assignedOperatorPhone =
      matchedAttribution?.operatorPhone ?? conversation?.assignedOperatorPhone ?? contact.assignedOperatorPhone;

    if (!conversation) {
      const mode = escalated ? ("manual" as const) : ("ai" as const);
      const status = escalated ? ("needs_human" as const) : ("open" as const);
      const convId = await ctx.db.insert("crmConversations", {
        workspaceId: args.workspaceId,
        contactId: contact._id,
        channelId: args.channelId,
        externalJid: args.externalJid,
        mode,
        status,
        ...(assignedTo ? { assignedTo } : {}),
        ...(assignedOperatorName ? { assignedOperatorName } : {}),
        ...(assignedOperatorPhone ? { assignedOperatorPhone } : {}),
        unreadCount: 1,
        lastMessageAt: nowIso,
        lastMessagePreview: content.slice(0, 120),
        escalationReason: escalated
          ? `Matched keyword: ${matchedKeyword}`
          : undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      conversation = (await ctx.db.get("crmConversations", convId))!;
    } else {
      const nextMode = escalated ? ("manual" as const) : conversation.mode;
      const nextStatus = escalated
        ? ("needs_human" as const)
        : conversation.status === "closed"
          ? ("open" as const)
          : conversation.status;
      await ctx.db.patch("crmConversations", conversation._id, {
        ...(conversation.contactId !== contact._id
          ? { contactId: contact._id }
          : {}),
        mode: nextMode,
        status: nextStatus,
        ...(matchedAttribution
          ? {
              ...(assignedTo ? { assignedTo } : {}),
              ...(assignedOperatorName ? { assignedOperatorName } : {}),
              ...(assignedOperatorPhone ? { assignedOperatorPhone } : {}),
            }
          : {}),
        unreadCount: conversation.unreadCount + 1,
        lastMessageAt: nowIso,
        lastMessagePreview: content.slice(0, 120),
        ...(escalated
          ? { escalationReason: `Matched keyword: ${matchedKeyword}` }
          : {}),
        updatedAt: nowIso,
      });
      conversation = (await ctx.db.get("crmConversations", conversation._id))!;
    }

    await ctx.db.insert("crmMessages", {
      workspaceId: args.workspaceId,
      conversationId: conversation._id,
      direction: "inbound",
      senderName: args.senderName?.trim().slice(0, 120),
      content,
      createdAt: nowIso,
    });

    // Build operator WhatsApp notification(s) (sent strictly to operator notification number; never shown to customers).
    const operatorNotifications: Array<{ phone: string; text: string }> = [];
    let notifyPhone = assignedOperatorPhone;
    if (!notifyPhone && assignedTo) {
      const member = await ctx.db
        .query("workspaceMembers")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", args.workspaceId).eq("userId", assignedTo),
        )
        .unique();
      notifyPhone = normalizePhone(member?.phoneNumber);
    }

    const previewSnippet = content.slice(0, 160);
    const customerLabel = `${contact.name}${phone ? ` (+${phone})` : ""}`;
    if (notifyPhone && notifyPhone !== phone) {
      if (matchedAttribution) {
        operatorNotifications.push({
          phone: notifyPhone,
          text: `🔔 New Lead Assigned (${matchedAttribution.rotatorName}): ${customerLabel}\n"${previewSnippet}"\nReply in your OMNI-COWORK Inbox.`,
        });
      } else if (escalated) {
        operatorNotifications.push({
          phone: notifyPhone,
          text: `⚠️ Escalation Alert (${customerLabel}): "${previewSnippet}" (Keyword: ${matchedKeyword}). Please check your OMNI-COWORK Inbox.`,
        });
      }
    }

    const optOutMatch = detectOptOutKeyword(content);
    const optInMatch = !optOutMatch ? detectOptInKeyword(content) : null;
    let isOptedOut = Boolean(contact.optedOut);
    let optOutReply: string | undefined;

    if (optOutMatch) {
      isOptedOut = true;
      await ctx.db.patch("crmContacts", contact._id, {
        optedOut: true,
        optedOutAt: nowIso,
        optOutReason: `Keyword: ${optOutMatch}`,
        updatedAt: nowIso,
      });
      contact = (await ctx.db.get("crmContacts", contact._id))!;
      optOutReply =
        "You have been unsubscribed and won't receive further automated messages. Reply START anytime to opt back in.";
    } else if (isOptedOut && optInMatch) {
      isOptedOut = false;
      await ctx.db.patch("crmContacts", contact._id, {
        optedOut: false,
        optedOutAt: undefined,
        optOutReason: undefined,
        updatedAt: nowIso,
      });
      contact = (await ctx.db.get("crmContacts", contact._id))!;
    }

    const shouldAiReply =
      !isOptedOut &&
      conversation.mode === "ai" &&
      conversation.status !== "needs_human" &&
      conversation.status !== "closed";

    // Stop any active timed follow-up sequences for this contact on reply or opt-out.
    const activeEnrollments = await ctx.db
      .query("crmSequenceEnrollments")
      .withIndex("by_contact_and_status", (q) =>
        q.eq("contactId", contact._id).eq("status", "active"),
      )
      .take(25);
    for (const enr of activeEnrollments) {
      await ctx.db.patch("crmSequenceEnrollments", enr._id, {
        status: isOptedOut ? "opted_out" : "replied",
        updatedAt: nowIso,
      });
    }

    await ctx.scheduler.runAfter(0, internal.crm_automations.fireEventAutomations, {
      workspaceId: args.workspaceId,
      triggerType: "inbound_message",
      contactId: contact._id,
      conversationId: conversation._id,
    });
    if (createdContact) {
      await ctx.scheduler.runAfter(0, internal.crm_automations.fireEventAutomations, {
        workspaceId: args.workspaceId,
        triggerType: "new_lead",
        contactId: contact._id,
        conversationId: conversation._id,
      });
    }

    return {
      conversationId: conversation._id,
      contactId: contact._id,
      shouldAiReply,
      escalated,
      optedOut: isOptedOut,
      ...(optOutReply ? { optOutReply } : {}),
      operatorNotifications,
    };
  },
});

export const recordOutboundAiFromWhatsApp = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    conversationId: v.id("crmConversations"),
    agentId: v.optional(v.id("agents")),
    agentName: v.optional(v.string()),
    content: v.string(),
    externalMessageId: v.optional(v.string()),
    deliveryStatus: v.optional(
      v.union(
        v.literal("queued"),
        v.literal("sent"),
        v.literal("delivered"),
        v.literal("read"),
        v.literal("failed"),
      ),
    ),
    deliveryError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const conversation = assertSameWorkspace(
      await ctx.db.get("crmConversations", args.conversationId),
      args.workspaceId,
      "Conversation",
    );
    const nowIso = new Date().toISOString();
    const content = args.content.slice(0, 4000);

    const messageId = await ctx.db.insert("crmMessages", {
      workspaceId: args.workspaceId,
      conversationId: conversation._id,
      direction: "outbound_ai",
      senderAgentId: args.agentId,
      senderName: args.agentName?.trim().slice(0, 120),
      content,
      ...(args.externalMessageId
        ? { externalMessageId: args.externalMessageId.slice(0, 200) }
        : {}),
      ...(args.deliveryStatus ? { deliveryStatus: args.deliveryStatus } : {}),
      ...(args.deliveryError
        ? { deliveryError: args.deliveryError.slice(0, 300) }
        : {}),
      createdAt: nowIso,
    });

    await ctx.db.patch("crmConversations", conversation._id, {
      lastMessageAt: nowIso,
      lastMessagePreview: content.slice(0, 120),
      updatedAt: nowIso,
    });

    return messageId;
  },
});

export const getCopilotContext = internalQuery({
  args: { conversationId: v.id("crmConversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(
      "crmConversations",
      args.conversationId,
    );
    if (!conversation) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Conversation not found",
      });
    }
    await requireMember(ctx, conversation.workspaceId);
    await assertNotSuspended(ctx, conversation.workspaceId);

    const [contact, messages] = await Promise.all([
      ctx.db.get("crmContacts", conversation.contactId),
      ctx.db
        .query("crmMessages")
        .withIndex("by_conversation", (q) =>
          q.eq("conversationId", conversation._id),
        )
        .order("desc")
        .take(20),
    ]);

    return {
      workspaceId: conversation.workspaceId,
      conversation,
      contact,
      messages: messages.reverse(),
    };
  },
});

async function ensureUniqueDemoSlug(
  ctx: MutationCtx,
  table: "crmRotatorLinks" | "crmLeadForms",
  base: string,
): Promise<string> {
  let candidate = base.slice(0, 60);
  let suffix = 2;
  while (
    await ctx.db
      .query(table)
      .withIndex("by_slug", (q) => q.eq("slug", candidate))
      .unique()
  ) {
    candidate = `${base.slice(0, 52)}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

async function seedDemoDataForWorkspace(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  actingUserId: Id<"users">,
) {
  const [existingDemoContacts, existingDemoLinks, existingDemoForms, existingDemoBroadcasts] =
    await Promise.all([
      ctx.db.query("crmContacts").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(200),
      ctx.db.query("crmRotatorLinks").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(100),
      ctx.db.query("crmLeadForms").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(100),
      ctx.db.query("crmBroadcasts").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(100),
    ]);

  const alreadyActive =
    existingDemoContacts.some((c) => c.isDemo) ||
    existingDemoLinks.some((l) => l.isDemo) ||
    existingDemoForms.some((f) => f.isDemo) ||
    existingDemoBroadcasts.some((b) => b.isDemo);

  if (alreadyActive) {
    return { seeded: false, reason: "Demo Mode is already active." };
  }

  const now = Date.now();
  const isoAgo = (minutesAgo: number) =>
    new Date(now - minutesAgo * 60_000).toISOString();

  // Ensure default pipeline & settings exist
  const existingPipelines = await ctx.db
    .query("crmPipelines")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .collect();
  let pipeline = existingPipelines.find((p) => p.isDefault) ?? existingPipelines[0];
  if (!pipeline) {
    const pipelineId = await ctx.db.insert("crmPipelines", {
      workspaceId,
      name: "Sales Pipeline",
      stages: DEFAULT_STAGES,
      isDefault: true,
      createdAt: isoAgo(14_400),
      updatedAt: isoAgo(14_400),
    });
    pipeline = (await ctx.db.get("crmPipelines", pipelineId))!;
  }

  const stageIds = new Set(pipeline.stages.map((s) => s.id));
  const fallbackStageId = pipeline.stages[0]?.id ?? "new_lead";
  const resolveStageId = (preferred: string) =>
    stageIds.has(preferred) ? preferred : fallbackStageId;

  const existingSettings = await ctx.db
    .query("crmSettings")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .unique();
  if (!existingSettings) {
    await ctx.db.insert("crmSettings", {
      workspaceId,
      escalationKeywords: DEFAULT_ESCALATION_KEYWORDS,
      autoCreateContacts: true,
      defaultCurrency: DEFAULT_CURRENCY,
      updatedAt: isoAgo(14_400),
    });
  }

  // Ensure a WhatsApp channel exists for linking conversations (tagged isDemo if created only for Demo Mode)
  const existingChannels = await ctx.db
    .query("whatsappChannels")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .take(1);
  const workspaceAgents = await ctx.db
    .query("agents")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .take(1);
  const primaryAgent = workspaceAgents[0];

  let channelId = existingChannels[0]?._id;
  if (!channelId) {
    channelId = await ctx.db.insert("whatsappChannels", {
      workspaceId,
      scope: "workspace",
      label: "WhatsApp Sales Line (Demo)",
      routingMode: "single",
      defaultAgentId: primaryAgent?._id,
      status: "disconnected",
      displayName: "OmniCorp WhatsApp",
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
      isDemo: true,
      updatedAt: isoAgo(14_400),
    });
  }

  const demoLeads = [
    {
      name: "Rina Kusuma",
      phone: "6281234567801",
      email: "rina@nusantaratech.co.id",
      company: "PT Nusantara Tech",
      stageId: "qualified",
      dealValue: 2500,
      tags: ["Leads", "Enterprise"],
      notes: "Evaluating 25 seats for sales & support team.",
      source: "whatsapp" as const,
      minutesAgo: 8,
      mode: "manual" as const,
      status: "needs_human" as const,
      unreadCount: 2,
      escalationReason: "Requested custom discount / manager",
      messages: [
        {
          direction: "inbound" as const,
          senderName: "Rina Kusuma",
          content: "Hi team, we're looking at Omni-Growth for 25 team members. How does pricing work?",
          minutesAgo: 25,
        },
        {
          direction: "outbound_ai" as const,
          senderName: primaryAgent?.name ?? "Chief of Staff",
          content:
            "Hi Rina! Great to meet you. For 25 seats we offer our Growth & Enterprise plans with shared WhatsApp inbox, AI auto-reply, and Kanban tracking. Would you like a quick breakdown?",
          minutesAgo: 24,
        },
        {
          direction: "inbound" as const,
          senderName: "Rina Kusuma",
          content: "Yes please! Also can I speak to a manager about a 20% annual discount?",
          minutesAgo: 8,
        },
        {
          direction: "whisper" as const,
          senderName: "System Escalation",
          content: "Escalated: customer asked for manager / discount. Rina has 25 seats ready — Nico to review 15% tier.",
          minutesAgo: 8,
        },
      ],
      task: {
        title: "Send custom 25-seat proposal to Rina",
        completed: false,
        dueAt: new Date(now + 24 * 60 * 60_000).toISOString(),
      },
    },
    {
      name: "Budi Santoso",
      phone: "6281398765432",
      email: "budi@kopisenja.id",
      company: "Kopi Senja Roastery",
      stageId: "new_lead",
      dealValue: 600,
      tags: ["Leads", "SME"],
      notes: "2 outlets in Jakarta, wants automated order replies.",
      source: "whatsapp" as const,
      minutesAgo: 18,
      mode: "ai" as const,
      status: "open" as const,
      unreadCount: 1,
      messages: [
        {
          direction: "inbound" as const,
          senderName: "Budi Santoso",
          content: "Halo, apakah bisa bantu automate chat order WhatsApp toko kami?",
          minutesAgo: 22,
        },
        {
          direction: "outbound_ai" as const,
          senderName: primaryAgent?.name ?? "Chief of Staff",
          content:
            "Halo Pak Budi! Bisa banget. Omni-Growth bisa balas chat pelanggan otomatis 24/7 dan langsung masukin order ke pipeline. Saat ini timnya ada berapa orang Pak?",
          minutesAgo: 21,
        },
        {
          direction: "inbound" as const,
          senderName: "Budi Santoso",
          content: "Tim kami 4 orang, cabang ada 2 di Jakarta.",
          minutesAgo: 18,
        },
      ],
      task: {
        title: "Check if Budi needs multi-number QR setup",
        completed: false,
        dueAt: new Date(now + 48 * 60 * 60_000).toISOString(),
      },
    },
    {
      name: "Clara Wijaya",
      phone: "6281122334455",
      email: "clara@studioruang.com",
      company: "Studio Ruang",
      stageId: "proposal",
      dealValue: 1800,
      tags: ["Leads", "Hot"],
      notes: "Reviewed demo; waiting on partner sign-off.",
      source: "whatsapp" as const,
      minutesAgo: 65,
      mode: "manual" as const,
      status: "open" as const,
      unreadCount: 0,
      messages: [
        {
          direction: "inbound" as const,
          senderName: "Clara Wijaya",
          content: "Hi, could you share the updated proposal PDF for Studio Ruang?",
          minutesAgo: 90,
        },
        {
          direction: "outbound_human" as const,
          senderName: "Nico Rumagit",
          content:
            "Hi Clara! Just sent over the revised proposal. Let me know once your partner has a chance to review it.",
          minutesAgo: 65,
        },
      ],
      task: {
        title: "Follow up on signed proposal with Clara",
        completed: false,
        dueAt: new Date(now + 12 * 60 * 60_000).toISOString(),
      },
    },
    {
      name: "Andi Pratama",
      phone: "6285211223344",
      email: "andi@logistikcepat.id",
      company: "Logistik Cepat",
      stageId: "contacted",
      dealValue: 1200,
      tags: ["Leads"],
      notes: "Interested in 1-week onboarding rollout.",
      source: "whatsapp" as const,
      minutesAgo: 240,
      mode: "ai" as const,
      status: "open" as const,
      unreadCount: 0,
      messages: [
        {
          direction: "inbound" as const,
          senderName: "Andi Pratama",
          content: "Berapa lama proses setup sampai tim kami bisa live?",
          minutesAgo: 245,
        },
        {
          direction: "outbound_ai" as const,
          senderName: primaryAgent?.name ?? "Chief of Staff",
          content:
            "Untuk WhatsApp Personal hanya butuh sekitar 5 menit scan QR, dan seluruh tim bisa langsung pakai hari itu juga Pak Andi!",
          minutesAgo: 240,
        },
      ],
    },
    {
      name: "Siti Rahma",
      phone: "6287899887766",
      email: "siti@kulinerberkah.id",
      company: "Kuliner Berkah",
      stageId: "won",
      dealValue: 1500,
      tags: ["Customers"],
      notes: "Live and onboarded cleanly.",
      source: "whatsapp" as const,
      minutesAgo: 1440,
      mode: "manual" as const,
      status: "closed" as const,
      unreadCount: 0,
      messages: [
        {
          direction: "inbound" as const,
          senderName: "Siti Rahma",
          content: "Terima kasih tim OmniCorp, onboarding hari ini lancar sekali!",
          minutesAgo: 1450,
        },
        {
          direction: "outbound_human" as const,
          senderName: "Nico Rumagit",
          content: "Sama-sama Bu Siti! Kabari kami kapan saja jika butuh bantuan.",
          minutesAgo: 1440,
        },
      ],
      task: {
        title: "30-day onboarding check-in call",
        completed: true,
      },
    },
    {
      name: "Doni Saputra",
      phone: "6281900112233",
      email: "doni@majujaya.co.id",
      company: "Maju Jaya Trading",
      stageId: "contacted",
      dealValue: 950,
      tags: ["Leads", "Follow-Up"],
      notes: "No reply for 10 days — needs re-engagement.",
      source: "manual" as const,
      minutesAgo: 14_400, // 10 days ago -> shows in Stuck (>7d)
    },
  ];

  let createdContacts = 0;
  let createdConversations = 0;
  let createdTasks = 0;
  const seededContacts: Array<{
    name: string;
    contactId: Id<"crmContacts">;
    conversationId?: Id<"crmConversations">;
    stageId: string;
  }> = [];

  for (const lead of demoLeads) {
    const contactTs = isoAgo(lead.minutesAgo);
    const stageId = resolveStageId(lead.stageId);
    const contactId = await ctx.db.insert("crmContacts", {
      workspaceId,
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      company: lead.company,
      pipelineId: pipeline._id,
      stageId,
      dealValue: lead.dealValue,
      currency: DEFAULT_CURRENCY,
      tags: lead.tags,
      notes: lead.notes,
      assignedTo: actingUserId,
      source: lead.source,
      isDemo: true,
      lastContactedAt: contactTs,
      createdAt: contactTs,
      updatedAt: contactTs,
    });
    createdContacts += 1;

    let conversationId: Id<"crmConversations"> | undefined;
    if (lead.messages && lead.messages.length > 0 && lead.mode && lead.status) {
      const lastMsg = lead.messages[lead.messages.length - 1];
      conversationId = await ctx.db.insert("crmConversations", {
        workspaceId,
        contactId,
        channelId,
        externalJid: `${lead.phone}@s.whatsapp.net`,
        mode: lead.mode,
        status: lead.status,
        assignedTo: actingUserId,
        unreadCount: lead.unreadCount ?? 0,
        lastMessageAt: isoAgo(lastMsg.minutesAgo),
        lastMessagePreview: lastMsg.content.slice(0, 120),
        escalationReason: lead.escalationReason,
        isDemo: true,
        createdAt: isoAgo(lead.messages[0].minutesAgo),
        updatedAt: isoAgo(lastMsg.minutesAgo),
      });
      createdConversations += 1;

      for (const msg of lead.messages) {
        await ctx.db.insert("crmMessages", {
          workspaceId,
          conversationId,
          direction: msg.direction,
          senderUserId:
            msg.direction === "outbound_human" ? actingUserId : undefined,
          senderAgentId:
            msg.direction === "outbound_ai" ? primaryAgent?._id : undefined,
          senderName: msg.senderName,
          content: msg.content,
          isDemo: true,
          createdAt: isoAgo(msg.minutesAgo),
        });
      }
    }

    if (lead.task) {
      await ctx.db.insert("crmTasks", {
        workspaceId,
        contactId,
        title: lead.task.title,
        dueAt: lead.task.dueAt,
        completed: lead.task.completed,
        completedAt: lead.task.completed ? isoAgo(720) : undefined,
        assignedTo: actingUserId,
        createdBy: actingUserId,
        isDemo: true,
        createdAt: contactTs,
        updatedAt: contactTs,
      });
      createdTasks += 1;
    }

    seededContacts.push({ name: lead.name, contactId, conversationId, stageId });
  }

  // AI Stage Suggestions for Pipeline & Inbox
  let createdSuggestions = 0;
  const rina = seededContacts.find((c) => c.name === "Rina Kusuma");
  if (rina && stageIds.has("proposal") && rina.stageId !== "proposal") {
    await ctx.db.insert("crmStageSuggestions", {
      workspaceId,
      contactId: rina.contactId,
      conversationId: rina.conversationId,
      fromStageId: rina.stageId,
      toStageId: "proposal",
      confidence: 0.92,
      reason: "Confirmed 25-seat requirement and asked for a 20% annual discount proposal.",
      status: "pending",
      isDemo: true,
      createdAt: isoAgo(6),
      updatedAt: isoAgo(6),
    });
    createdSuggestions += 1;
  }
  const budi = seededContacts.find((c) => c.name === "Budi Santoso");
  if (budi && stageIds.has("contacted") && budi.stageId !== "contacted") {
    await ctx.db.insert("crmStageSuggestions", {
      workspaceId,
      contactId: budi.contactId,
      conversationId: budi.conversationId,
      fromStageId: budi.stageId,
      toStageId: "contacted",
      confidence: 0.86,
      reason: "Active WhatsApp dialogue confirmed 4 staff across 2 Jakarta outlets.",
      status: "pending",
      isDemo: true,
      createdAt: isoAgo(15),
      updatedAt: isoAgo(15),
    });
    createdSuggestions += 1;
  }

  // WhatsApp Rotator Links
  const wsSuffix = String(workspaceId).slice(-5).toLowerCase();
  const [salesSlug, promoSlug, demoFormSlug, partnerFormSlug] = await Promise.all([
    ensureUniqueDemoSlug(ctx, "crmRotatorLinks", `sales-team-${wsSuffix}`),
    ensureUniqueDemoSlug(ctx, "crmRotatorLinks", `promo-q4-${wsSuffix}`),
    ensureUniqueDemoSlug(ctx, "crmLeadForms", `demo-request-${wsSuffix}`),
    ensureUniqueDemoSlug(ctx, "crmLeadForms", `partner-intake-${wsSuffix}`),
  ]);

  await ctx.db.insert("crmRotatorLinks", {
    workspaceId,
    name: "Sales Team Rotator",
    slug: salesSlug,
    mode: "round_robin",
    status: "active",
    companyChannelId: channelId,
    companyPhone: "628111000888",
    operators: [
      { id: "op-1", userId: actingUserId, name: "Rina (Senior AE)", phone: "628123450001", active: true, weight: 1 },
      { id: "op-2", name: "Andi (Account Exec)", phone: "628123450002", active: true, weight: 1 },
    ],
    messageTemplate: "Hi [oname], I'd like a walkthrough of [utm_campaign]!",
    nextOperatorIndex: 1,
    clicks: 47,
    isDemo: true,
    createdBy: actingUserId,
    createdAt: isoAgo(4_320),
    updatedAt: isoAgo(30),
  });
  await ctx.db.insert("crmRotatorLinks", {
    workspaceId,
    name: "Webinar Promo Link",
    slug: promoSlug,
    mode: "sequential",
    status: "active",
    companyChannelId: channelId,
    companyPhone: "628111000888",
    operators: [
      { id: "op-3", name: "Clara (Growth Lead)", phone: "628123450003", active: true, weight: 1 },
      { id: "op-4", name: "Budi (Onboarding)", phone: "628123450004", active: true, weight: 1 },
    ],
    messageTemplate: "Hello [oname]! Interested in the Q4 promo package.",
    nextOperatorIndex: 0,
    clicks: 19,
    isDemo: true,
    createdBy: actingUserId,
    createdAt: isoAgo(2_880),
    updatedAt: isoAgo(120),
  });
  const createdLinks = 2;

  // Lead Capture Forms
  await ctx.db.insert("crmLeadForms", {
    workspaceId,
    name: "Website Demo Request",
    slug: demoFormSlug,
    title: "Request a Live Product Demo",
    description: "Tell us about your team and we'll reach out on WhatsApp within 15 minutes.",
    status: "active",
    pipelineId: pipeline._id,
    stageId: resolveStageId("new_lead"),
    fields: [
      { id: "f-name", label: "Full Name", type: "text", required: true, placeholder: "Rina Kusuma", mapTo: "name" },
      { id: "f-phone", label: "WhatsApp Number", type: "phone", required: true, placeholder: "6281234567890", mapTo: "phone" },
      { id: "f-company", label: "Company Name", type: "text", required: false, placeholder: "PT Nusantara Tech", mapTo: "company" },
      { id: "f-notes", label: "What do you want to automate?", type: "textarea", required: false, placeholder: "Lead follow-up, customer support...", mapTo: "notes" },
    ],
    submitButtonText: "Book Demo via WhatsApp",
    afterSubmitAction: "whatsapp",
    successMessage: "Thanks! Redirecting you to WhatsApp now.",
    whatsappNumber: "628123450001",
    whatsappMessageTemplate: "Hi, I just submitted a demo request for [company] ([name]).",
    tags: ["Website", "Inbound"],
    submissionsCount: 18,
    isDemo: true,
    createdBy: actingUserId,
    createdAt: isoAgo(7_200),
    updatedAt: isoAgo(45),
  });
  await ctx.db.insert("crmLeadForms", {
    workspaceId,
    name: "Partner & Reseller Application",
    slug: partnerFormSlug,
    title: "Become an Implementation Partner",
    description: "Apply to offer Omni-Growth CRM to your clients.",
    status: "active",
    pipelineId: pipeline._id,
    stageId: resolveStageId("qualified"),
    fields: [
      { id: "p-name", label: "Contact Name", type: "text", required: true, mapTo: "name" },
      { id: "p-email", label: "Work Email", type: "email", required: true, mapTo: "email" },
      { id: "p-phone", label: "Phone / WhatsApp", type: "phone", required: true, mapTo: "phone" },
      { id: "p-company", label: "Agency Name", type: "text", required: true, mapTo: "company" },
    ],
    submitButtonText: "Submit Partner Application",
    afterSubmitAction: "message",
    successMessage: "Application received! Our partnerships lead will contact you soon.",
    tags: ["Partner"],
    submissionsCount: 6,
    isDemo: true,
    createdBy: actingUserId,
    createdAt: isoAgo(5_040),
    updatedAt: isoAgo(360),
  });
  const createdForms = 2;

  // Broadcast Campaigns
  await ctx.db.insert("crmBroadcasts", {
    workspaceId,
    name: "Q4 Annual Plan Promo",
    channelId,
    messageTemplate: "Hi {{name}}, lock in our Q4 annual plan bundle with priority onboarding for {{company}} before Friday!",
    targetTag: "Leads",
    recipientCount: 24,
    sentCount: 24,
    failedCount: 0,
    status: "completed",
    isDemo: true,
    createdBy: actingUserId,
    createdAt: isoAgo(2_160),
    updatedAt: isoAgo(2_100),
    completedAt: isoAgo(2_100),
  });
  await ctx.db.insert("crmBroadcasts", {
    workspaceId,
    name: "Workshop Follow-Up Sequence",
    channelId,
    messageTemplate: "Hi {{name}}, thanks for joining our automation session! Reply YES if you'd like the replay & template pack.",
    targetStageId: resolveStageId("contacted"),
    recipientCount: 4,
    sentCount: 0,
    failedCount: 0,
    status: "draft",
    isDemo: true,
    createdBy: actingUserId,
    createdAt: isoAgo(90),
    updatedAt: isoAgo(90),
  });
  const createdBroadcasts = 2;

  return {
    seeded: true,
    createdContacts,
    createdConversations,
    createdTasks,
    createdSuggestions,
    createdLinks,
    createdForms,
    createdBroadcasts,
  };
}

export const getDemoStatus = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");
    const [contacts, conversations, tasks, suggestions, links, forms, broadcasts] =
      await Promise.all([
        ctx.db.query("crmContacts").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(200),
        ctx.db.query("crmConversations").withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId)).take(200),
        ctx.db.query("crmTasks").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(200),
        ctx.db.query("crmStageSuggestions").withIndex("by_workspace_and_status", (q) => q.eq("workspaceId", args.workspaceId)).take(100),
        ctx.db.query("crmRotatorLinks").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(100),
        ctx.db.query("crmLeadForms").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(100),
        ctx.db.query("crmBroadcasts").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(100),
      ]);

    const counts = {
      contacts: contacts.filter((r) => r.isDemo).length,
      conversations: conversations.filter((r) => r.isDemo).length,
      tasks: tasks.filter((r) => r.isDemo).length,
      stageSuggestions: suggestions.filter((r) => r.isDemo).length,
      rotatorLinks: links.filter((r) => r.isDemo).length,
      leadForms: forms.filter((r) => r.isDemo).length,
      broadcasts: broadcasts.filter((r) => r.isDemo).length,
    };
    const active = Object.values(counts).some((n) => n > 0);
    return { active, counts };
  },
});

export const clearDemoData = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const [
      contacts,
      conversations,
      messages,
      tasks,
      suggestions,
      links,
      forms,
      broadcasts,
      channels,
    ] = await Promise.all([
      ctx.db.query("crmContacts").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(500),
      ctx.db.query("crmConversations").withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId)).take(500),
      ctx.db.query("crmMessages").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(1000),
      ctx.db.query("crmTasks").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(500),
      ctx.db.query("crmStageSuggestions").withIndex("by_workspace_and_status", (q) => q.eq("workspaceId", args.workspaceId)).take(500),
      ctx.db.query("crmRotatorLinks").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(200),
      ctx.db.query("crmLeadForms").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(200),
      ctx.db.query("crmBroadcasts").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(200),
      ctx.db.query("whatsappChannels").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(50),
    ]);

    const demoContacts = contacts.filter((r) => r.isDemo);
    const demoContactIds = new Set(demoContacts.map((c) => c._id));
    const demoConvs = conversations.filter((r) => r.isDemo || demoContactIds.has(r.contactId));
    const demoConvIds = new Set(demoConvs.map((c) => c._id));
    const demoMsgs = messages.filter((r) => r.isDemo || demoConvIds.has(r.conversationId));
    const demoTasks = tasks.filter(
      (r) => r.isDemo || (r.contactId ? demoContactIds.has(r.contactId) : false),
    );
    const demoSuggestions = suggestions.filter(
      (r) => r.isDemo || demoContactIds.has(r.contactId),
    );
    const demoLinks = links.filter((r) => r.isDemo);
    const demoForms = forms.filter((r) => r.isDemo);
    const demoBroadcasts = broadcasts.filter((r) => r.isDemo);
    const demoChannels = channels.filter((c) => c.isDemo);

    const demoLinkIds = new Set(demoLinks.map((r) => r._id));
    const rotatorClicks = await ctx.db
      .query("crmRotatorClicks")
      .withIndex("by_workspace_and_created", (q) => q.eq("workspaceId", args.workspaceId))
      .take(500);
    const demoClicks = rotatorClicks.filter(
      (c) => demoLinkIds.has(c.rotatorId) || (c.matchedContactId ? demoContactIds.has(c.matchedContactId) : false),
    );

    await Promise.all([
      ...demoSuggestions.map((r) => ctx.db.delete("crmStageSuggestions", r._id)),
      ...demoMsgs.map((r) => ctx.db.delete("crmMessages", r._id)),
      ...demoConvs.map((r) => ctx.db.delete("crmConversations", r._id)),
      ...demoTasks.map((r) => ctx.db.delete("crmTasks", r._id)),
      ...demoContacts.map((r) => ctx.db.delete("crmContacts", r._id)),
      ...demoClicks.map((r) => ctx.db.delete("crmRotatorClicks", r._id)),
      ...demoLinks.map((r) => ctx.db.delete("crmRotatorLinks", r._id)),
      ...demoForms.map((r) => ctx.db.delete("crmLeadForms", r._id)),
      ...demoBroadcasts.map((r) => ctx.db.delete("crmBroadcasts", r._id)),
    ]);

    for (const ch of demoChannels) {
      const chMsgs = await ctx.db
        .query("whatsappMessages")
        .withIndex("by_channel", (q) => q.eq("channelId", ch._id))
        .take(500);
      await Promise.all(chMsgs.map((m) => ctx.db.delete("whatsappMessages", m._id)));
      await ctx.db.delete("whatsappChannels", ch._id);
    }

    return {
      cleared: true,
      deletedContacts: demoContacts.length,
      deletedConversations: demoConvs.length,
      deletedLinks: demoLinks.length,
      deletedForms: demoForms.length,
      deletedBroadcasts: demoBroadcasts.length,
    };
  },
});

export const seedDemoData = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);
    return await seedDemoDataForWorkspace(ctx, args.workspaceId, user._id);
  },
});

export const seedDemoDataInternal = internalMutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const workspace = await ctx.db.get("workspaces", args.workspaceId);
    if (!workspace) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Workspace not found",
      });
    }
    const members = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", args.workspaceId),
      )
      .take(1);
    const actingUserId = members[0]?.userId;
    if (!actingUserId) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Workspace has no members",
      });
    }
    return await seedDemoDataForWorkspace(ctx, args.workspaceId, actingUserId);
  },
});

export const listStageSuggestions = query({
  args: {
    workspaceId: v.id("workspaces"),
    status: v.optional(crmStageSuggestionStatus),
  },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");
    const suggestions = args.status
      ? await ctx.db
          .query("crmStageSuggestions")
          .withIndex("by_workspace_and_status", (q) =>
            q.eq("workspaceId", args.workspaceId).eq("status", args.status!),
          )
          .order("desc")
          .take(100)
      : await ctx.db
          .query("crmStageSuggestions")
          .withIndex("by_workspace_and_status", (q) =>
            q.eq("workspaceId", args.workspaceId),
          )
          .order("desc")
          .take(100);

    const contacts = await Promise.all(
      suggestions.map((s) => ctx.db.get("crmContacts", s.contactId)),
    );

    return suggestions.map((s, idx) => {
      const contact = contacts[idx];
      return {
        ...s,
        contact:
          contact && contact.workspaceId === args.workspaceId
            ? {
                _id: contact._id,
                name: contact.name,
                phone: contact.phone,
                stageId: contact.stageId,
                pipelineId: contact.pipelineId,
              }
            : null,
      };
    });
  },
});

export const resolveStageSuggestion = mutation({
  args: {
    suggestionId: v.id("crmStageSuggestions"),
    decision: v.union(v.literal("approved"), v.literal("dismissed")),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const suggestion = assertSameWorkspace(
      await ctx.db.get("crmStageSuggestions", args.suggestionId),
      args.workspaceId,
      "Stage suggestion",
    );
    const { user } = await requireEditorRole(ctx, suggestion.workspaceId);
    await assertNotSuspended(ctx, suggestion.workspaceId);

    if (suggestion.status !== "pending") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Stage suggestion has already been resolved",
      });
    }

    const nowIso = new Date().toISOString();

    if (args.decision === "approved") {
      const contact = assertSameWorkspace(
        await ctx.db.get("crmContacts", suggestion.contactId),
        suggestion.workspaceId,
        "Contact",
      );
      const pipeline = assertSameWorkspace(
        await ctx.db.get("crmPipelines", contact.pipelineId),
        suggestion.workspaceId,
        "Pipeline",
      );
      if (!pipeline.stages.some((st) => st.id === suggestion.toStageId)) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "Target stage does not exist in this pipeline",
        });
      }
      await ctx.db.patch("crmContacts", contact._id, {
        stageId: suggestion.toStageId,
        updatedAt: nowIso,
      });
    }

    await ctx.db.patch("crmStageSuggestions", suggestion._id, {
      status: args.decision,
      resolvedBy: user._id,
      resolvedAt: nowIso,
      updatedAt: nowIso,
    });

    return {
      suggestionId: suggestion._id,
      status: args.decision,
      moved: args.decision === "approved",
    };
  },
});

export const getStageScanContextInternal = internalQuery({
  args: {
    workspaceId: v.id("workspaces"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const limit = clampInt(args.limit, 1, 25, 15);
    const [pipelines, conversations, pendingSuggestions] = await Promise.all([
      ctx.db
        .query("crmPipelines")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(20),
      ctx.db
        .query("crmConversations")
        .withIndex("by_workspace_and_last_message", (q) =>
          q.eq("workspaceId", args.workspaceId),
        )
        .order("desc")
        .take(limit * 2),
      ctx.db
        .query("crmStageSuggestions")
        .withIndex("by_workspace_and_status", (q) =>
          q.eq("workspaceId", args.workspaceId).eq("status", "pending"),
        )
        .take(200),
    ]);

    const pendingContactIds = new Set(
      pendingSuggestions.map((s) => s.contactId),
    );
    const pipelineMap = new Map(pipelines.map((p) => [p._id, p]));

    const candidates: Array<{
      contactId: Id<"crmContacts">;
      contactName: string;
      conversationId: Id<"crmConversations">;
      pipelineId: Id<"crmPipelines">;
      currentStageId: string;
      availableStages: Array<{ id: string; name: string; order: number }>;
      messages: Array<{ direction: string; content: string; createdAt: string }>;
    }> = [];

    for (const conv of conversations) {
      if (conv.status === "closed") continue;
      if (pendingContactIds.has(conv.contactId)) continue;

      const contact = await ctx.db.get("crmContacts", conv.contactId);
      if (!contact || contact.workspaceId !== args.workspaceId) continue;

      const pipeline = pipelineMap.get(contact.pipelineId);
      if (!pipeline || pipeline.stages.length < 2) continue;

      const recentMessages = await ctx.db
        .query("crmMessages")
        .withIndex("by_conversation", (q) => q.eq("conversationId", conv._id))
        .order("desc")
        .take(8);

      const nonWhisper = recentMessages
        .filter((m) => m.direction !== "whisper")
        .reverse()
        .map((m) => ({
          direction: m.direction,
          content: m.content,
          createdAt: m.createdAt,
        }));

      if (nonWhisper.length === 0) continue;

      candidates.push({
        contactId: contact._id,
        contactName: contact.name,
        conversationId: conv._id,
        pipelineId: pipeline._id,
        currentStageId: contact.stageId,
        availableStages: pipeline.stages
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((st) => ({ id: st.id, name: st.name, order: st.order })),
        messages: nonWhisper,
      });

      if (candidates.length >= limit) break;
    }

    return {
      workspaceId: args.workspaceId,
      candidates,
    };
  },
});

export const saveStageSuggestionsInternal = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    suggestions: v.array(
      v.object({
        contactId: v.id("crmContacts"),
        conversationId: v.optional(v.id("crmConversations")),
        toStageId: v.string(),
        confidence: v.optional(v.number()),
        reason: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const nowIso = new Date().toISOString();
    const existingPending = await ctx.db
      .query("crmStageSuggestions")
      .withIndex("by_workspace_and_status", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("status", "pending"),
      )
      .take(200);
    const pendingContactIds = new Set(
      existingPending.map((s) => s.contactId),
    );

    const insertedIds: Id<"crmStageSuggestions">[] = [];

    for (const item of args.suggestions) {
      if (pendingContactIds.has(item.contactId)) continue;

      const contact = await ctx.db.get("crmContacts", item.contactId);
      if (!contact || contact.workspaceId !== args.workspaceId) continue;
      if (contact.stageId === item.toStageId) continue;

      const pipeline = await ctx.db.get("crmPipelines", contact.pipelineId);
      if (!pipeline || pipeline.workspaceId !== args.workspaceId) continue;
      if (!pipeline.stages.some((st) => st.id === item.toStageId)) continue;

      if (item.conversationId) {
        const conv = await ctx.db.get("crmConversations", item.conversationId);
        if (!conv || conv.workspaceId !== args.workspaceId) continue;
      }

      const reason = cleanText(item.reason, "Reason", { min: 1, max: 300 });
      const confidence =
        item.confidence !== undefined && Number.isFinite(item.confidence)
          ? Math.min(1, Math.max(0, item.confidence))
          : undefined;

      const id = await ctx.db.insert("crmStageSuggestions", {
        workspaceId: args.workspaceId,
        contactId: contact._id,
        conversationId: item.conversationId,
        fromStageId: contact.stageId,
        toStageId: item.toStageId,
        confidence,
        reason,
        status: "pending",
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      pendingContactIds.add(contact._id);
      insertedIds.push(id);
    }

    return insertedIds;
  },
});

export const listBroadcasts = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");
    return await ctx.db
      .query("crmBroadcasts")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(50);
  },
});

export const createBroadcast = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    channelId: v.optional(v.id("whatsappChannels")),
    templateId: v.optional(v.id("crmTemplates")),
    messageTemplate: v.string(),
    targetStageId: v.optional(v.string()),
    targetTag: v.optional(v.string()),
    intervalSeconds: v.optional(v.number()),
    randomJitter: v.optional(v.boolean()),
    followUpSteps: v.optional(
      v.array(
        v.object({
          id: v.string(),
          delayHours: v.number(),
          messageTemplate: v.string(),
        }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const name = cleanText(args.name, "Broadcast name", { min: 1, max: 100 });
    const messageTemplate = cleanText(
      args.messageTemplate,
      "Message template",
      { min: 1, max: 2000 },
    );

    if (args.channelId) {
      assertSameWorkspace(
        await ctx.db.get("whatsappChannels", args.channelId),
        args.workspaceId,
        "WhatsApp channel",
      );
    }
    if (args.templateId) {
      assertSameWorkspace(
        await ctx.db.get("crmTemplates", args.templateId),
        args.workspaceId,
        "Template",
      );
    }

    const existingSettings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const quota = await resolveBroadcastDayAndQuota(
      ctx,
      args.workspaceId,
      existingSettings,
      args.channelId,
    );

    const contacts = await ctx.db
      .query("crmContacts")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(500);

    const normalizedTag = cleanOptionalText(args.targetTag, "Target tag", 40);
    const targetStageId = cleanOptionalText(
      args.targetStageId,
      "Target stage",
      80,
    );

    const matchedContacts = contacts.filter((c) => {
      if (!c.phone) return false;
      if (targetStageId && c.stageId !== targetStageId) return false;
      if (
        normalizedTag &&
        !c.tags.some((t) => t.toLowerCase() === normalizedTag.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
    const recipients = matchedContacts.filter((c) => !c.optedOut);
    const excludedOptOutCount = matchedContacts.length - recipients.length;

    if (
      recipients.length > 0 &&
      quota.broadcastDailyLimitEnabled &&
      quota.broadcastRemainingToday !== null &&
      quota.broadcastRemainingToday <= 0
    ) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `Daily WhatsApp broadcast limit reached (${quota.broadcastDailyLimit}/${quota.broadcastDailyLimit} sent today). Raise the limit in CRM Settings or try again tomorrow.`,
      });
    }

    const effectiveRecipientCount =
      quota.broadcastDailyLimitEnabled && quota.broadcastRemainingToday !== null
        ? Math.min(recipients.length, quota.broadcastRemainingToday)
        : recipients.length;

    const intervalSeconds = clampInt(
      args.intervalSeconds,
      1,
      300,
      quota.broadcastIntervalSeconds,
    );
    const randomJitter = args.randomJitter ?? quota.broadcastJitterEnabled;
    const followUpSteps = (args.followUpSteps ?? [])
      .slice(0, 5)
      .map((s, idx) => ({
        id: cleanOptionalText(s.id, "Step ID", 60) ?? `step_${idx + 1}`,
        delayHours: clampInt(s.delayHours, 1, 720, 24),
        messageTemplate: cleanText(s.messageTemplate, "Follow-up message", {
          min: 1,
          max: 2000,
        }),
      }));

    const nowIso = new Date().toISOString();
    return await ctx.db.insert("crmBroadcasts", {
      workspaceId: args.workspaceId,
      name,
      channelId: args.channelId,
      ...(args.templateId ? { templateId: args.templateId } : {}),
      messageTemplate,
      targetStageId,
      targetTag: normalizedTag,
      recipientCount: effectiveRecipientCount,
      ...(excludedOptOutCount > 0 ? { excludedOptOutCount } : {}),
      sentCount: 0,
      failedCount: 0,
      status: "draft",
      intervalSeconds,
      randomJitter,
      ...(followUpSteps.length > 0 ? { followUpSteps } : {}),
      createdBy: user._id,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  },
});

export const reserveBroadcastMessageSlot = mutation({
  args: {
    broadcastId: v.id("crmBroadcasts"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const broadcast = assertSameWorkspace(
      await ctx.db.get("crmBroadcasts", args.broadcastId),
      args.workspaceId,
      "Broadcast",
    );
    await requireEditorRole(ctx, broadcast.workspaceId);
    await assertNotSuspended(ctx, broadcast.workspaceId);

    if (
      broadcast.status === "completed" ||
      broadcast.status === "failed" ||
      broadcast.status === "stopped"
    ) {
      return {
        allowed: false as const,
        reason: `Broadcast is already ${broadcast.status}.`,
        sentToday: 0,
        dailyLimit: 0,
        remainingToday: 0,
      };
    }

    const { settings } = await ensureWorkspaceDefaults(
      ctx,
      broadcast.workspaceId,
    );
    const quota = await resolveBroadcastDayAndQuota(
      ctx,
      broadcast.workspaceId,
      settings,
      broadcast.channelId,
    );
    const nowIso = new Date().toISOString();

    if (
      quota.broadcastDailyLimitEnabled &&
      quota.broadcastDailySentCount >= quota.broadcastDailyLimit
    ) {
      return {
        allowed: false as const,
        reason: `Daily limit reached (${quota.broadcastDailyLimit}/${quota.broadcastDailyLimit} sent today).`,
        sentToday: quota.broadcastDailySentCount,
        dailyLimit: quota.broadcastDailyLimit,
        remainingToday: 0,
      };
    }

    const nextSentCount = quota.broadcastDailySentCount + 1;
    await ctx.db.patch("crmSettings", settings._id, {
      broadcastSentDay: quota.today,
      broadcastDailySentCount: nextSentCount,
      updatedAt: nowIso,
    });

    if (broadcast.status === "draft") {
      await ctx.db.patch("crmBroadcasts", broadcast._id, {
        status: "sending",
        updatedAt: nowIso,
      });
    }

    return {
      allowed: true as const,
      sentToday: nextSentCount,
      dailyLimit: quota.broadcastDailyLimit,
      remainingToday: quota.broadcastDailyLimitEnabled
        ? Math.max(0, quota.broadcastDailyLimit - nextSentCount)
        : null,
    };
  },
});

export const recordBroadcastStepResult = mutation({
  args: {
    broadcastId: v.id("crmBroadcasts"),
    workspaceId: v.optional(v.id("workspaces")),
    delivered: v.boolean(),
    contactId: v.optional(v.id("crmContacts")),
  },
  handler: async (ctx, args) => {
    const broadcast = assertSameWorkspace(
      await ctx.db.get("crmBroadcasts", args.broadcastId),
      args.workspaceId,
      "Broadcast",
    );
    await requireEditorRole(ctx, broadcast.workspaceId);
    await assertNotSuspended(ctx, broadcast.workspaceId);

    const nowIso = new Date().toISOString();
    if (args.delivered) {
      await ctx.db.patch("crmBroadcasts", broadcast._id, {
        sentCount: broadcast.sentCount + 1,
        updatedAt: nowIso,
      });

      if (args.contactId) {
        const contact = await ctx.db.get("crmContacts", args.contactId);
        if (
          contact &&
          contact.workspaceId === broadcast.workspaceId &&
          !contact.optedOut
        ) {
          await ctx.db.patch("crmContacts", contact._id, {
            lastBroadcastId: broadcast._id,
            lastBroadcastName: broadcast.name,
            updatedAt: nowIso,
          });

          const firstStep = broadcast.followUpSteps?.[0];
          if (firstStep && contact.phone) {
            const nextRunAt = new Date(
              Date.now() + firstStep.delayHours * 3600_000,
            ).toISOString();
            await ctx.db.insert("crmSequenceEnrollments", {
              workspaceId: broadcast.workspaceId,
              broadcastId: broadcast._id,
              contactId: contact._id,
              ...(broadcast.channelId ? { channelId: broadcast.channelId } : {}),
              phone: contact.phone,
              nextStepIndex: 0,
              nextRunAt,
              status: "active",
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }
        }
      }
      return null;
    }

    await ctx.db.patch("crmBroadcasts", broadcast._id, {
      failedCount: broadcast.failedCount + 1,
      updatedAt: nowIso,
    });

    // Refund the reserved daily slot when the WhatsApp gateway did not deliver.
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) =>
        q.eq("workspaceId", broadcast.workspaceId),
      )
      .unique();
    if (settings) {
      const quota = await resolveBroadcastDayAndQuota(
        ctx,
        broadcast.workspaceId,
        settings,
        broadcast.channelId,
      );
      if (quota.broadcastDailySentCount > 0) {
        await ctx.db.patch("crmSettings", settings._id, {
          broadcastSentDay: quota.today,
          broadcastDailySentCount: quota.broadcastDailySentCount - 1,
          updatedAt: nowIso,
        });
      }
    }
    return null;
  },
});

export const completeBroadcast = mutation({
  args: {
    broadcastId: v.id("crmBroadcasts"),
    workspaceId: v.optional(v.id("workspaces")),
    sentCount: v.number(),
    failedCount: v.number(),
    status: v.optional(
      v.union(
        v.literal("completed"),
        v.literal("stopped"),
        v.literal("failed"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const broadcast = assertSameWorkspace(
      await ctx.db.get("crmBroadcasts", args.broadcastId),
      args.workspaceId,
      "Broadcast",
    );
    await requireEditorRole(ctx, broadcast.workspaceId);
    await assertNotSuspended(ctx, broadcast.workspaceId);

    const nowIso = new Date().toISOString();
    await ctx.db.patch("crmBroadcasts", broadcast._id, {
      sentCount: Math.max(0, Math.round(args.sentCount)),
      failedCount: Math.max(0, Math.round(args.failedCount)),
      status: args.status ?? "completed",
      completedAt: nowIso,
      updatedAt: nowIso,
    });
    return broadcast._id;
  },
});

export const deleteBroadcast = mutation({
  args: {
    broadcastId: v.id("crmBroadcasts"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const broadcast = assertSameWorkspace(
      await ctx.db.get("crmBroadcasts", args.broadcastId),
      args.workspaceId,
      "Broadcast",
    );
    await requireEditorRole(ctx, broadcast.workspaceId);
    await assertNotSuspended(ctx, broadcast.workspaceId);

    await ctx.db.delete("crmBroadcasts", broadcast._id);
    return null;
  },
});

export const repairLidContactPhone = internalMutation({
  args: {
    wrongPhone: v.string(),
    realPhone: v.string(),
  },
  handler: async (ctx, args) => {
    const wrong = normalizePhone(args.wrongPhone);
    const real = normalizePhone(args.realPhone);
    if (!wrong || !real || wrong === real) return { repaired: 0 };

    const allContacts = await ctx.db.query("crmContacts").take(500);
    const wrongContacts = allContacts.filter((c) => c.phone === wrong);
    const nowIso = new Date().toISOString();
    let repaired = 0;

    for (const bad of wrongContacts) {
      const existingReal = allContacts.find(
        (c) =>
          c.workspaceId === bad.workspaceId &&
          c.phone === real &&
          c._id !== bad._id,
      );
      if (!existingReal) {
        await ctx.db.patch("crmContacts", bad._id, {
          phone: real,
          updatedAt: nowIso,
        });
        repaired += 1;
      } else {
        const badConvs = await ctx.db
          .query("crmConversations")
          .withIndex("by_contact", (q) => q.eq("contactId", bad._id))
          .take(50);
        for (const conv of badConvs) {
          await ctx.db.patch("crmConversations", conv._id, {
            contactId: existingReal._id,
            updatedAt: nowIso,
          });
        }
        const badTasks = await ctx.db
          .query("crmTasks")
          .withIndex("by_contact", (q) => q.eq("contactId", bad._id))
          .take(50);
        for (const t of badTasks) {
          await ctx.db.patch("crmTasks", t._id, {
            contactId: existingReal._id,
            updatedAt: nowIso,
          });
        }
        await ctx.db.delete("crmContacts", bad._id);
        repaired += 1;
      }
    }
    return { repaired };
  },
});

export const setContactOptOut = mutation({
  args: {
    contactId: v.id("crmContacts"),
    optedOut: v.boolean(),
    reason: v.optional(v.string()),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const contact = assertSameWorkspace(
      await ctx.db.get("crmContacts", args.contactId),
      args.workspaceId,
      "Contact",
    );
    await requireEditorRole(ctx, contact.workspaceId);
    await assertNotSuspended(ctx, contact.workspaceId);

    const nowIso = new Date().toISOString();
    const reason = cleanOptionalText(args.reason, "Opt-out reason", 120);
    await ctx.db.patch("crmContacts", contact._id, {
      optedOut: args.optedOut,
      optedOutAt: args.optedOut ? nowIso : undefined,
      optOutReason: args.optedOut ? reason ?? "Marked manually" : undefined,
      updatedAt: nowIso,
    });
    return contact._id;
  },
});

export const updateMessageDeliveryStatus = internalMutation({
  args: {
    crmMessageId: v.optional(v.id("crmMessages")),
    externalMessageId: v.optional(v.string()),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("read"),
      v.literal("failed"),
    ),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let msg: Doc<"crmMessages"> | null = null;
    if (args.crmMessageId) {
      msg = await ctx.db.get("crmMessages", args.crmMessageId);
    } else if (args.externalMessageId) {
      msg = await ctx.db
        .query("crmMessages")
        .withIndex("by_external_id", (q) =>
          q.eq("externalMessageId", args.externalMessageId),
        )
        .first();
    }
    if (!msg) return { updated: false };

    const nowIso = new Date().toISOString();
    const currentRank = DELIVERY_RANK[msg.deliveryStatus ?? "queued"] ?? 0;
    const nextRank = DELIVERY_RANK[args.status] ?? 0;

    if (args.status === "failed") {
      if (msg.deliveryStatus === "delivered" || msg.deliveryStatus === "read") {
        return { updated: false };
      }
      await ctx.db.patch("crmMessages", msg._id, {
        ...(args.externalMessageId && !msg.externalMessageId
          ? { externalMessageId: args.externalMessageId.slice(0, 200) }
          : {}),
        deliveryStatus: "failed",
        ...(args.error ? { deliveryError: args.error.slice(0, 300) } : {}),
      });
      return { updated: true };
    }

    const shouldAdvance = nextRank > currentRank || !msg.deliveryStatus;
    const patch: Partial<Doc<"crmMessages">> = {};
    if (args.externalMessageId && !msg.externalMessageId) {
      patch.externalMessageId = args.externalMessageId.slice(0, 200);
    }
    if (shouldAdvance) {
      patch.deliveryStatus = args.status;
      if (args.status === "delivered" && !msg.deliveredAt) {
        patch.deliveredAt = nowIso;
      }
      if (args.status === "read") {
        if (!msg.deliveredAt) patch.deliveredAt = nowIso;
        if (!msg.readAt) patch.readAt = nowIso;
      }
    }

    if (Object.keys(patch).length > 0) {
      await ctx.db.patch("crmMessages", msg._id, patch);
      return { updated: true };
    }
    return { updated: false };
  },
});

export const listTemplates = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");
    const items = await ctx.db
      .query("crmTemplates")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(200);
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
});

export const upsertTemplate = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    templateId: v.optional(v.id("crmTemplates")),
    channelId: v.optional(v.id("whatsappChannels")),
    name: v.string(),
    category: v.union(
      v.literal("marketing"),
      v.literal("utility"),
      v.literal("service"),
    ),
    language: v.optional(v.string()),
    body: v.string(),
    status: v.optional(
      v.union(v.literal("draft"), v.literal("approved"), v.literal("synced")),
    ),
  },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const name = cleanText(args.name, "Template name", { min: 1, max: 80 });
    const body = cleanText(args.body, "Template body", { min: 1, max: 2000 });
    const language =
      cleanOptionalText(args.language, "Language", 16)?.toLowerCase() ?? "en";
    const variables = extractTemplateVariables(body);
    const nowIso = new Date().toISOString();

    if (args.channelId) {
      assertSameWorkspace(
        await ctx.db.get("whatsappChannels", args.channelId),
        args.workspaceId,
        "WhatsApp channel",
      );
    }

    if (args.templateId) {
      const existing = assertSameWorkspace(
        await ctx.db.get("crmTemplates", args.templateId),
        args.workspaceId,
        "Template",
      );
      await ctx.db.patch("crmTemplates", existing._id, {
        channelId: args.channelId,
        name,
        category: args.category,
        language,
        body,
        variables,
        status: args.status ?? existing.status,
        updatedAt: nowIso,
      });
      return existing._id;
    }

    return await ctx.db.insert("crmTemplates", {
      workspaceId: args.workspaceId,
      ...(args.channelId ? { channelId: args.channelId } : {}),
      name,
      category: args.category,
      language,
      body,
      variables,
      status: args.status ?? "approved",
      createdBy: user._id,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  },
});

export const deleteTemplate = mutation({
  args: {
    templateId: v.id("crmTemplates"),
    workspaceId: v.optional(v.id("workspaces")),
  },
  handler: async (ctx, args) => {
    const existing = assertSameWorkspace(
      await ctx.db.get("crmTemplates", args.templateId),
      args.workspaceId,
      "Template",
    );
    await requireEditorRole(ctx, existing.workspaceId);
    await assertNotSuspended(ctx, existing.workspaceId);
    await ctx.db.delete("crmTemplates", existing._id);
    return null;
  },
});

const STARTER_TEMPLATES = [
  {
    name: "welcome_lead",
    category: "utility" as const,
    language: "en",
    body: "Hi {{name}}, thanks for reaching out! How can our team help you today? Reply STOP anytime to opt out.",
  },
  {
    name: "quote_followup",
    category: "utility" as const,
    language: "en",
    body: "Hi {{name}}, just checking in on the quote we shared for {{company}}. Let us know if you have any questions!",
  },
  {
    name: "promo_announcement",
    category: "marketing" as const,
    language: "en",
    body: "Hi {{name}}, we have a special offer this week for {{company}}. Reply YES for details or STOP to unsubscribe.",
  },
];

export const syncTemplates = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    channelId: v.optional(v.id("whatsappChannels")),
  },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    await assertNotSuspended(ctx, args.workspaceId);

    const nowIso = new Date().toISOString();
    const existing = await ctx.db
      .query("crmTemplates")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(200);

    let seeded = 0;
    let synced = 0;

    if (existing.length === 0) {
      for (const tpl of STARTER_TEMPLATES) {
        await ctx.db.insert("crmTemplates", {
          workspaceId: args.workspaceId,
          ...(args.channelId ? { channelId: args.channelId } : {}),
          name: tpl.name,
          category: tpl.category,
          language: tpl.language,
          body: tpl.body,
          variables: extractTemplateVariables(tpl.body),
          status: "synced",
          externalTemplateId: `wa_tpl_${tpl.name}`,
          lastSyncedAt: nowIso,
          createdBy: user._id,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        seeded += 1;
      }
    } else {
      for (const tpl of existing) {
        if (tpl.status === "approved" || tpl.status === "synced") {
          await ctx.db.patch("crmTemplates", tpl._id, {
            status: "synced",
            externalTemplateId:
              tpl.externalTemplateId ?? `wa_tpl_${tpl._id.slice(-8)}`,
            lastSyncedAt: nowIso,
            updatedAt: nowIso,
          });
          synced += 1;
        }
      }
    }

    return { seeded, synced, syncedAt: nowIso };
  },
});

export const listSequenceEnrollments = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    const settings = await ctx.db
      .query("crmSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .unique();
    const isRestrictedRep =
      Boolean(settings?.restrictSalesToAssigned) &&
      (membership.role === "member" || membership.role === "viewer");
    return await ctx.db
      .query("crmSequenceEnrollments")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(500);
  },
});

export const processDueSequenceSteps = internalMutation({
  args: {},
  handler: async (ctx) => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const due = await ctx.db
      .query("crmSequenceEnrollments")
      .withIndex("by_status_and_next_run", (q) =>
        q.eq("status", "active").lte("nextRunAt", nowIso),
      )
      .take(50);

    let processed = 0;
    let queued = 0;

    for (const enr of due) {
      processed += 1;
      const contact = await ctx.db.get("crmContacts", enr.contactId);
      if (!contact || contact.optedOut || !contact.phone) {
        await ctx.db.patch("crmSequenceEnrollments", enr._id, {
          status: contact?.optedOut ? "opted_out" : "cancelled",
          updatedAt: nowIso,
        });
        continue;
      }

      const broadcast = await ctx.db.get("crmBroadcasts", enr.broadcastId);
      const step = broadcast?.followUpSteps?.[enr.nextStepIndex];
      if (!broadcast || !step) {
        await ctx.db.patch("crmSequenceEnrollments", enr._id, {
          status: "completed",
          updatedAt: nowIso,
        });
        continue;
      }

      const rendered = step.messageTemplate
        .replace(/\[name\]|\{\{\s*name\s*\}\}/gi, contact.name || "there")
        .replace(
          /\[company\]|\{\{\s*company\s*\}\}/gi,
          contact.company || "your team",
        );

      await ctx.db.insert("crmWhatsappOutbox", {
        workspaceId: enr.workspaceId,
        ...(enr.channelId ?? broadcast.channelId
          ? { channelId: enr.channelId ?? broadcast.channelId }
          : {}),
        phone: contact.phone,
        text: rendered,
        kind: "sequence_followup",
        status: "pending",
        createdAt: nowIso,
      });
      queued += 1;

      const nextIndex = enr.nextStepIndex + 1;
      const nextStep = broadcast.followUpSteps?.[nextIndex];
      if (nextStep) {
        await ctx.db.patch("crmSequenceEnrollments", enr._id, {
          nextStepIndex: nextIndex,
          nextRunAt: new Date(nowMs + nextStep.delayHours * 3600_000).toISOString(),
          updatedAt: nowIso,
        });
      } else {
        await ctx.db.patch("crmSequenceEnrollments", enr._id, {
          nextStepIndex: nextIndex,
          status: "completed",
          updatedAt: nowIso,
        });
      }
    }

    return { processed, queued };
  },
});

export const getRevenueAttributionSummary = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const [contacts, pipelines, settings] = await Promise.all([
      ctx.db
        .query("crmContacts")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(500),
      ctx.db
        .query("crmPipelines")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(20),
      ctx.db
        .query("crmSettings")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .unique(),
    ]);

    const wonStageIds = new Set<string>(["won"]);
    for (const p of pipelines) {
      for (const s of p.stages) {
        if (s.id.toLowerCase() === "won" || s.name.trim().toLowerCase() === "won") {
          wonStageIds.add(s.id);
        }
      }
    }

    type Bucket = {
      sourceType: "form" | "rotator" | "broadcast" | "channel";
      sourceName: string;
      totalDeals: number;
      wonDeals: number;
      wonValue: number;
    };
    const buckets = new Map<string, Bucket>();
    let totalWonDeals = 0;
    let totalWonValue = 0;

    for (const c of contacts) {
      const isWon = wonStageIds.has(c.stageId) || Boolean(c.wonAt);
      const value = typeof c.dealValue === "number" && c.dealValue > 0 ? c.dealValue : 0;

      let sourceType: Bucket["sourceType"] = "channel";
      let sourceName = c.source === "whatsapp" ? "Direct WhatsApp" : c.source;
      if (c.sourceFormName) {
        sourceType = "form";
        sourceName = c.sourceFormName;
      } else if (c.sourceRotatorName) {
        sourceType = "rotator";
        sourceName = c.sourceRotatorName;
      } else if (c.lastBroadcastName) {
        sourceType = "broadcast";
        sourceName = c.lastBroadcastName;
      }

      const key = `${sourceType}:${sourceName}`;
      const existing = buckets.get(key) ?? {
        sourceType,
        sourceName,
        totalDeals: 0,
        wonDeals: 0,
        wonValue: 0,
      };
      existing.totalDeals += 1;
      if (isWon) {
        existing.wonDeals += 1;
        existing.wonValue += value;
        totalWonDeals += 1;
        totalWonValue += value;
      }
      buckets.set(key, existing);
    }

    const bySource = Array.from(buckets.values())
      .filter((b) => b.wonDeals > 0 || b.sourceType !== "channel")
      .sort((a, b) => b.wonValue - a.wonValue || b.wonDeals - a.wonDeals)
      .slice(0, 10);

    return {
      currency: settings?.defaultCurrency ?? DEFAULT_CURRENCY,
      totalWonDeals,
      totalWonValue,
      bySource,
    };
  },
});
