import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAdminRole, requireAgentAccess, requireEditorRole, requireMember, requireUser } from "./lib/auth";
import { docVisibility } from "./schema/knowledge";
import { cleanText } from "./lib/validation";
import { assertWithinLimit } from "./lib/billing";
import { KNOWLEDGE_LIMITS, chunkText, summarizeText } from "./lib/knowledge";
import { COMPANY_CONTEXT_LIMITS } from "./lib/company_context";
import { loadKnowledgeSettings, saveMemory, searchPassages } from "./lib/knowledge_store";

const MAX_CHUNKS_PER_DOC = 400;
const MEMORIES_LISTED = 100;

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const getPermissions = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    return { isAdmin: membership.role === "owner" || membership.role === "admin" };
  },
});

export const getMyAiStyle = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    return { adaptToPersonalStyle: settings?.adaptToPersonalStyle ?? true };
  },
});

export const setAdaptToPersonalStyle = mutation({
  args: { adaptToPersonalStyle: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    if (existing) {
      await ctx.db.patch("userSettings", existing._id, {
        adaptToPersonalStyle: args.adaptToPersonalStyle,
      });
    } else {
      await ctx.db.insert("userSettings", {
        userId: user._id,
        language: "en",
        density: "comfortable",
        avatarColor: "indigo",
        notifications: {
          productUpdates: true,
          usageAlerts: true,
          memberActivity: true,
          weeklyDigest: false,
        },
        adaptToPersonalStyle: args.adaptToPersonalStyle,
      });
    }
    return null;
  },
});

export const getSettings = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await loadKnowledgeSettings(ctx, args.workspaceId);
  },
});

export const saveSettings = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    ragEnabled: v.boolean(),
    topK: v.number(),
    memoryEnabled: v.boolean(),
    maxMemories: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    const { workspaceId, ...rest } = args;
    const settings = {
      ...rest,
      topK: Math.min(KNOWLEDGE_LIMITS.topK.max, Math.max(KNOWLEDGE_LIMITS.topK.min, Math.round(rest.topK))),
      maxMemories: Math.min(KNOWLEDGE_LIMITS.memoryHardCap, Math.max(1, Math.round(rest.maxMemories))),
    };
    const existing = await ctx.db
      .query("knowledgeSettings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .unique();
    if (existing) await ctx.db.patch("knowledgeSettings", existing._id, settings);
    else await ctx.db.insert("knowledgeSettings", { workspaceId, ...settings });
    return null;
  },
});

export const listDocs = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db
      .query("knowledgeDocs")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(KNOWLEDGE_LIMITS.maxDocs);
  },
});

export const addDoc = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    title: v.string(),
    body: v.string(),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    summary: v.optional(v.string()),
    visibility: v.optional(docVisibility),
  },
  handler: async (ctx, args): Promise<Id<"knowledgeDocs">> => {
    await requireAdminRole(ctx, args.workspaceId);
    const title = cleanText(args.title, "Title", { min: 1, max: KNOWLEDGE_LIMITS.title });
    const body = cleanText(args.body, "Content", { min: 1, max: KNOWLEDGE_LIMITS.body });
    const existing = await ctx.db
      .query("knowledgeDocs")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(KNOWLEDGE_LIMITS.maxDocs);
    await assertWithinLimit(ctx, args.workspaceId, "knowledgeDocs", existing.length);
    if (existing.length >= KNOWLEDGE_LIMITS.maxDocs) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: `You can keep up to ${KNOWLEDGE_LIMITS.maxDocs} documents`,
      });
    }
    const chunks = chunkText(body);
    if (chunks.length > MAX_CHUNKS_PER_DOC) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "This document is too large to index" });
    }
    const summary = args.summary?.trim().slice(0, 320) || summarizeText(body);
    const docId = await ctx.db.insert("knowledgeDocs", {
      workspaceId: args.workspaceId,
      title,
      storageId: args.storageId,
      fileName: args.fileName?.trim().slice(0, 140) || undefined,
      mimeType: args.mimeType?.trim().slice(0, 120) || undefined,
      fileSize: args.fileSize,
      summary,
      visibility: args.visibility ?? "internal",
      charCount: body.length,
      chunkCount: chunks.length,
    });
    for (const text of chunks) {
      await ctx.db.insert("knowledgeChunks", { workspaceId: args.workspaceId, docId, title, text });
    }
    return docId;
  },
});

export const getDoc = query({
  args: { docId: v.id("knowledgeDocs") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get("knowledgeDocs", args.docId);
    if (!doc) return null;
    await requireMember(ctx, doc.workspaceId);
    const chunks = await ctx.db
      .query("knowledgeChunks")
      .withIndex("by_doc", (q) => q.eq("docId", args.docId))
      .take(MAX_CHUNKS_PER_DOC);
    const fileUrl = doc.storageId ? await ctx.storage.getUrl(doc.storageId) : null;
    return { ...doc, body: chunks.map((c) => c.text).join("\n\n"), fileUrl };
  },
});

export const removeDoc = mutation({
  args: { docId: v.id("knowledgeDocs") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get("knowledgeDocs", args.docId);
    if (!doc) throw new ConvexError({ code: "NOT_FOUND", message: "Document not found" });
    await requireAdminRole(ctx, doc.workspaceId);
    const chunks = await ctx.db
      .query("knowledgeChunks")
      .withIndex("by_doc", (q) => q.eq("docId", args.docId))
      .take(MAX_CHUNKS_PER_DOC);
    for (const c of chunks) await ctx.db.delete("knowledgeChunks", c._id);
    if (doc.storageId) {
      await ctx.storage.delete(doc.storageId).catch(() => {});
    }
    await ctx.db.delete("knowledgeDocs", args.docId);
    return null;
  },
});

/** Tries a search the way an agent would, so people can check what it would find. */
export const preview = query({
  args: { workspaceId: v.id("workspaces"), query: v.string() },
  handler: async (ctx, args) => {
    await requireAdminRole(ctx, args.workspaceId);
    return await searchPassages(ctx, args.workspaceId, args.query);
  },
});

export const listMemories = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await requireAgentAccess(ctx, args.agentId);
    return await ctx.db
      .query("agentMemories")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .order("desc")
      .take(MEMORIES_LISTED);
  },
});

export const removeMemory = mutation({
  args: { memoryId: v.id("agentMemories") },
  handler: async (ctx, args) => {
    const memory = await ctx.db.get("agentMemories", args.memoryId);
    if (!memory) throw new ConvexError({ code: "NOT_FOUND", message: "Memory not found" });
    await requireEditorRole(ctx, memory.workspaceId);
    await ctx.db.delete("agentMemories", args.memoryId);
    return null;
  },
});

export const clearMemories = mutation({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    await requireEditorRole(ctx, agent.workspaceId);
    const rows = await ctx.db
      .query("agentMemories")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .take(MEMORIES_LISTED);
    for (const r of rows) await ctx.db.delete("agentMemories", r._id);
    return null;
  },
});

async function saveUserMemory(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  userId: Id<"users">,
  fact: string,
  replaces?: string,
): Promise<string> {
  const text = fact.trim().replace(/\s+/g, " ").slice(0, COMPANY_CONTEXT_LIMITS.memoryText);
  if (!text) return "Nothing to save.";

  const limit = COMPANY_CONTEXT_LIMITS.maxUserMemories;
  const existing = await ctx.db
    .query("userMemories")
    .withIndex("by_workspace_and_user", (q) =>
      q.eq("workspaceId", workspaceId).eq("userId", userId),
    )
    .order("desc")
    .take(limit + 5);

  const now = new Date().toISOString();
  const active = existing.filter((m) => !m.supersededAt);

  if (replaces?.trim()) {
    const needle = replaces.trim().toLowerCase();
    for (const m of active) {
      if (m.text.toLowerCase().includes(needle) || needle.includes(m.text.toLowerCase())) {
        await ctx.db.patch("userMemories", m._id, { supersededAt: now, updatedAt: now });
      }
    }
  } else if (active.some((m) => m.text.toLowerCase() === text.toLowerCase())) {
    return "Already saved in your personal preferences.";
  }

  for (const stale of active.slice(limit - 1)) {
    await ctx.db.delete("userMemories", stale._id);
  }
  await ctx.db.insert("userMemories", {
    workspaceId,
    userId,
    text,
    kind: "preference",
    updatedAt: now,
  });
  return replaces?.trim() ? "Updated personal user memory." : "Saved to personal user memory.";
}

export const listUserMemories = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const rows = await ctx.db
      .query("userMemories")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", user._id),
      )
      .order("desc")
      .take(COMPANY_CONTEXT_LIMITS.maxUserMemories);
    return rows.filter((r) => !r.supersededAt);
  },
});

export const addUserMemory = mutation({
  args: { workspaceId: v.id("workspaces"), text: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const cleaned = cleanText(args.text, "Preference", {
      min: 1,
      max: COMPANY_CONTEXT_LIMITS.memoryText,
    });
    return await saveUserMemory(ctx, args.workspaceId, user._id, cleaned);
  },
});

export const updateUserMemory = mutation({
  args: { memoryId: v.id("userMemories"), text: v.string() },
  handler: async (ctx, args) => {
    const memory = await ctx.db.get("userMemories", args.memoryId);
    if (!memory) throw new ConvexError({ code: "NOT_FOUND", message: "Personal note not found" });
    const { user } = await requireMember(ctx, memory.workspaceId);
    if (memory.userId !== user._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "You can only edit your own personal notes",
      });
    }
    const cleaned = cleanText(args.text, "Preference", {
      min: 1,
      max: COMPANY_CONTEXT_LIMITS.memoryText,
    });
    await ctx.db.patch("userMemories", args.memoryId, {
      text: cleaned,
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const removeUserMemory = mutation({
  args: { memoryId: v.id("userMemories") },
  handler: async (ctx, args) => {
    const memory = await ctx.db.get("userMemories", args.memoryId);
    if (!memory) throw new ConvexError({ code: "NOT_FOUND", message: "Personal note not found" });
    const { user } = await requireMember(ctx, memory.workspaceId);
    if (memory.userId !== user._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "You can only delete your own personal notes",
      });
    }
    await ctx.db.delete("userMemories", args.memoryId);
    return null;
  },
});

export const clearUserMemories = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const rows = await ctx.db
      .query("userMemories")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", user._id),
      )
      .take(COMPANY_CONTEXT_LIMITS.maxUserMemories);
    await Promise.all(rows.map((r) => ctx.db.delete("userMemories", r._id)));
    return null;
  },
});

export const listCompanyMemories = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    return await ctx.db
      .query("companyMemories")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(100);
  },
});

export const removeCompanyMemory = mutation({
  args: { memoryId: v.id("companyMemories") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get("companyMemories", args.memoryId);
    if (!row) throw new ConvexError({ code: "NOT_FOUND", message: "Company memory not found" });
    await requireAdminRole(ctx, row.workspaceId);
    await ctx.db.delete("companyMemories", args.memoryId);
    return null;
  },
});

export const setDocVisibility = mutation({
  args: { docId: v.id("knowledgeDocs"), visibility: docVisibility },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get("knowledgeDocs", args.docId);
    if (!doc) throw new ConvexError({ code: "NOT_FOUND", message: "Document not found" });
    await requireAdminRole(ctx, doc.workspaceId);
    await ctx.db.patch("knowledgeDocs", args.docId, { visibility: args.visibility });
    return null;
  },
});

/** Used by running agents. The ids come from the run trace, which only the server writes. */
export const runSearch = internalQuery({
  args: {
    workspaceId: v.id("workspaces"),
    query: v.string(),
    agentId: v.optional(v.id("agents")),
    audience: v.optional(v.union(v.literal("internal"), v.literal("external"))),
  },
  handler: async (ctx, args) =>
    await searchPassages(ctx, args.workspaceId, args.query, args.agentId, args.audience ?? "internal"),
});

export const runRemember = internalMutation({
  args: { workspaceId: v.id("workspaces"), agentId: v.id("agents"), fact: v.string() },
  handler: async (ctx, args) => await saveMemory(ctx, args.workspaceId, args.agentId, args.fact),
});

export const runRememberUser = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    fact: v.string(),
    replaces: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    await saveUserMemory(ctx, args.workspaceId, args.userId, args.fact, args.replaces),
});
