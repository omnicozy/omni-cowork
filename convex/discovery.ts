import { ConvexError, v } from "convex/values";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireMember, requireRoomAccess } from "./lib/auth";
import { assertWithinLimit, consumeMessage } from "./lib/billing";
import { isChiefOfStaff } from "./lib/chief_of_staff";
import {
  DISCOVERY_LIMITS,
  buildDiscoveryInterviewPrompt,
  buildDiscoverySynthesisPrompt,
} from "./lib/discovery_prompt";
import { MODEL_IDS, resolveOpenAiKey, streamChat, type ChatMessage } from "./lib/gateway";
import { KNOWLEDGE_LIMITS, chunkText } from "./lib/knowledge";
import { CANVAS_LIMITS, PROJECT_LIMITS } from "./lib/project_context";
import { cleanText } from "./lib/validation";
import { readWebStructured } from "./lib/web_tools";
import { discoveryMode } from "./schema/discovery";

const STREAM_FLUSH_MS = 220;
const MAX_CHUNKS_PER_DOC = 120;

async function assertSessionAccess(
  ctx: QueryCtx | MutationCtx,
  sessionId: Id<"discoverySessions">,
) {
  const session = await ctx.db.get("discoverySessions", sessionId);
  if (!session) {
    throw new ConvexError({ code: "NOT_FOUND", message: "Discovery session not found" });
  }
  const { user } = await requireMember(ctx, session.workspaceId);
  if (session.roomId) {
    await requireRoomAccess(ctx, session.roomId);
  }
  return { session, user };
}

function buildBriefSummary(markdown: string): string {
  const lines = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const joined = lines.slice(0, 3).join(" ").replace(/\*\*/g, "");
  return joined.slice(0, PROJECT_LIMITS.briefLength);
}

function extractTitleFromMarkdown(markdown: string, fallback: string): string {
  const match = /^#\s+(.+)$/m.exec(markdown);
  const raw = match ? match[1].trim() : fallback;
  return raw.slice(0, KNOWLEDGE_LIMITS.title) || fallback;
}

export const getLatestSession = query({
  args: {
    workspaceId: v.id("workspaces"),
    mode: discoveryMode,
    roomId: v.optional(v.id("rooms")),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    if (args.roomId) {
      const { room } = await requireRoomAccess(ctx, args.roomId);
      if (room.workspaceId !== args.workspaceId) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Project not found" });
      }
      const sessions = await ctx.db
        .query("discoverySessions")
        .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
        .order("desc")
        .take(5);
      return sessions[0] ?? null;
    }
    const sessions = await ctx.db
      .query("discoverySessions")
      .withIndex("by_workspace_and_mode", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("mode", args.mode),
      )
      .order("desc")
      .take(10);
    return sessions.find((s) => !s.roomId) ?? null;
  },
});

export const verifySessionScope = internalQuery({
  args: {
    workspaceId: v.id("workspaces"),
    roomId: v.optional(v.id("rooms")),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    if (args.roomId) {
      const { room } = await requireRoomAccess(ctx, args.roomId);
      if (room.workspaceId !== args.workspaceId) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Project not found" });
      }
      return { defaultSubjectName: room.clientName?.trim() || room.name };
    }
    const workspace = await ctx.db.get("workspaces", args.workspaceId);
    return { defaultSubjectName: workspace?.name ?? "Our Company" };
  },
});

export const createSessionRecord = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    roomId: v.optional(v.id("rooms")),
    mode: discoveryMode,
    subjectName: v.string(),
    seedUrl: v.optional(v.string()),
    seedNotes: v.optional(v.string()),
    extractedContext: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"discoverySessions">> => {
    const { user } = await requireMember(ctx, args.workspaceId);
    if (args.roomId) {
      await requireRoomAccess(ctx, args.roomId);
    }
    await consumeMessage(ctx, args.workspaceId);

    const now = new Date().toISOString();
    const subjectName = cleanText(args.subjectName, "Subject name", {
      min: 1,
      max: DISCOVERY_LIMITS.subjectName,
    });
    const assistantMsgId = crypto.randomUUID();
    const sessionId = await ctx.db.insert("discoverySessions", {
      workspaceId: args.workspaceId,
      roomId: args.roomId,
      userId: user._id,
      mode: args.mode,
      subjectName,
      seedUrl: args.seedUrl?.trim().slice(0, DISCOVERY_LIMITS.seedUrl) || undefined,
      seedNotes: args.seedNotes?.trim().slice(0, DISCOVERY_LIMITS.seedNotes) || undefined,
      extractedContext:
        args.extractedContext?.trim().slice(0, DISCOVERY_LIMITS.extractedContext) || undefined,
      messages: [
        {
          id: assistantMsgId,
          role: "assistant",
          content: "",
          createdAt: now,
        },
      ],
      status: "streaming",
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.discovery.runInterviewTurn, {
      sessionId,
      assistantMessageId: assistantMsgId,
    });
    return sessionId;
  },
});

export const startSession = action({
  args: {
    workspaceId: v.id("workspaces"),
    mode: discoveryMode,
    roomId: v.optional(v.id("rooms")),
    subjectName: v.optional(v.string()),
    seedUrl: v.optional(v.string()),
    seedNotes: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"discoverySessions">> => {
    const scope = await ctx.runQuery(internal.discovery.verifySessionScope, {
      workspaceId: args.workspaceId,
      roomId: args.roomId,
    });

    const subjectName = args.subjectName?.trim() || scope.defaultSubjectName;
    const rawUrl = args.seedUrl?.trim() ?? "";
    let normalizedUrl: string | undefined;
    let extractedContext: string | undefined;

    if (rawUrl) {
      normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const res = await readWebStructured(normalizedUrl);
      if (res.ok) {
        extractedContext = `Page title: ${res.title ?? res.url}\nURL: ${res.url}\n\n${res.text}`.slice(
          0,
          DISCOVERY_LIMITS.extractedContext,
        );
      } else {
        extractedContext = `Attempted to read URL (${res.url}), note: ${res.text}`;
      }
    }

    return await ctx.runMutation(internal.discovery.createSessionRecord, {
      workspaceId: args.workspaceId,
      roomId: args.roomId,
      mode: args.mode,
      subjectName,
      seedUrl: normalizedUrl,
      seedNotes: args.seedNotes,
      extractedContext,
    });
  },
});

export const sendReply = mutation({
  args: {
    sessionId: v.id("discoverySessions"),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const { session } = await assertSessionAccess(ctx, args.sessionId);
    if (session.status === "streaming" || session.status === "synthesizing") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Wait for the facilitator to finish before replying.",
      });
    }
    if (session.messages.length >= DISCOVERY_LIMITS.maxMessages) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "This interview reached the message cap. Generate the draft or start a fresh discovery.",
      });
    }
    await consumeMessage(ctx, session.workspaceId);
    const content = cleanText(args.content, "Reply", { min: 1, max: DISCOVERY_LIMITS.message });
    const now = new Date().toISOString();
    const userMsg = {
      id: crypto.randomUUID(),
      role: "user" as const,
      content,
      createdAt: now,
    };
    const assistantMsgId = crypto.randomUUID();
    const assistantMsg = {
      id: assistantMsgId,
      role: "assistant" as const,
      content: "",
      createdAt: now,
    };
    await ctx.db.patch("discoverySessions", session._id, {
      messages: [...session.messages, userMsg, assistantMsg],
      status: "streaming",
      error: undefined,
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.discovery.runInterviewTurn, {
      sessionId: session._id,
      assistantMessageId: assistantMsgId,
    });
    return null;
  },
});

export const synthesizeDraft = mutation({
  args: { sessionId: v.id("discoverySessions") },
  handler: async (ctx, args) => {
    const { session } = await assertSessionAccess(ctx, args.sessionId);
    if (session.status === "streaming" || session.status === "synthesizing") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Facilitator is still generating a response.",
      });
    }
    await consumeMessage(ctx, session.workspaceId);
    await ctx.db.patch("discoverySessions", session._id, {
      status: "synthesizing",
      error: undefined,
      updatedAt: new Date().toISOString(),
    });
    await ctx.scheduler.runAfter(0, internal.discovery.runSynthesis, {
      sessionId: session._id,
    });
    return null;
  },
});

export const loadTurnContext = internalQuery({
  args: { sessionId: v.id("discoverySessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get("discoverySessions", args.sessionId);
    if (!session) return null;
    const [workspace, agents] = await Promise.all([
      ctx.db.get("workspaces", session.workspaceId),
      ctx.db
        .query("agents")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", session.workspaceId))
        .take(50),
    ]);
    const cos = agents.find((a) => isChiefOfStaff(a));
    return {
      session,
      workspaceName: workspace?.name ?? "Company",
      cosName: cos?.name ?? "Chief of Staff",
    };
  },
});

export const writeTurnProgress = internalMutation({
  args: {
    sessionId: v.id("discoverySessions"),
    assistantMessageId: v.string(),
    content: v.string(),
    status: v.union(v.literal("streaming"), v.literal("interviewing"), v.literal("error")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get("discoverySessions", args.sessionId);
    if (!session) return;
    const messages = session.messages.map((m) =>
      m.id === args.assistantMessageId ? { ...m, content: args.content } : m,
    );
    await ctx.db.patch("discoverySessions", session._id, {
      messages,
      status: args.status,
      error: args.error,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const writeDraftResult = internalMutation({
  args: {
    sessionId: v.id("discoverySessions"),
    draftTitle: v.optional(v.string()),
    draftSummary: v.optional(v.string()),
    draftMarkdown: v.optional(v.string()),
    status: v.union(v.literal("ready"), v.literal("error")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get("discoverySessions", args.sessionId);
    if (!session) return;
    await ctx.db.patch("discoverySessions", session._id, {
      ...(args.draftTitle !== undefined ? { draftTitle: args.draftTitle } : {}),
      ...(args.draftSummary !== undefined ? { draftSummary: args.draftSummary } : {}),
      ...(args.draftMarkdown !== undefined ? { draftMarkdown: args.draftMarkdown } : {}),
      status: args.status,
      error: args.error,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const runInterviewTurn = internalAction({
  args: {
    sessionId: v.id("discoverySessions"),
    assistantMessageId: v.string(),
  },
  handler: async (ctx, args) => {
    const loaded = await ctx.runQuery(internal.discovery.loadTurnContext, {
      sessionId: args.sessionId,
    });
    if (!loaded) return;
    const { session, workspaceName, cosName } = loaded;

    const systemPrompt = buildDiscoveryInterviewPrompt({
      mode: session.mode,
      cosName,
      workspaceName,
      subjectName: session.subjectName,
      extractedContext: session.extractedContext,
      seedNotes: session.seedNotes,
    });

    const prior = session.messages
      .filter((m) => m.id !== args.assistantMessageId && m.content.trim().length > 0)
      .map((m): ChatMessage => ({ role: m.role, content: m.content }));

    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      ...(prior.length > 0
        ? prior
        : [
            {
              role: "user" as const,
              content:
                session.mode === "company"
                  ? `Begin our Company Discovery & Diagnostic Interview for "${session.subjectName}".`
                  : `Begin our Client Discovery & KYC Diagnostic Interview for "${session.subjectName}".`,
            },
          ]),
    ];

    let full = "";
    let lastFlush = 0;
    try {
      const apiKey = await resolveOpenAiKey(ctx);
      for await (const chunk of streamChat(MODEL_IDS.pro, messages, undefined, apiKey)) {
        const delta = chunk.choices?.[0]?.delta?.content ?? "";
        if (!delta) continue;
        full += delta;
        const now = Date.now();
        if (now - lastFlush >= STREAM_FLUSH_MS) {
          lastFlush = now;
          await ctx.runMutation(internal.discovery.writeTurnProgress, {
            sessionId: session._id,
            assistantMessageId: args.assistantMessageId,
            content: full,
            status: "streaming",
          });
        }
      }
      await ctx.runMutation(internal.discovery.writeTurnProgress, {
        sessionId: session._id,
        assistantMessageId: args.assistantMessageId,
        content: full.trim() || "Let's continue—what is the main goal you want to focus on first?",
        status: "interviewing",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not run facilitator turn";
      await ctx.runMutation(internal.discovery.writeTurnProgress, {
        sessionId: session._id,
        assistantMessageId: args.assistantMessageId,
        content: full,
        status: "error",
        error: msg,
      });
    }
  },
});

export const runSynthesis = internalAction({
  args: { sessionId: v.id("discoverySessions") },
  handler: async (ctx, args) => {
    const loaded = await ctx.runQuery(internal.discovery.loadTurnContext, {
      sessionId: args.sessionId,
    });
    if (!loaded) return;
    const { session, workspaceName } = loaded;

    const systemPrompt = buildDiscoverySynthesisPrompt({
      mode: session.mode,
      workspaceName,
      subjectName: session.subjectName,
      extractedContext: session.extractedContext,
      seedNotes: session.seedNotes,
    });

    const transcript = session.messages
      .filter((m) => m.content.trim().length > 0)
      .map((m) => `${m.role === "user" ? "Participant" : "Facilitator"}: ${m.content}`)
      .join("\n\n");

    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: transcript
          ? `Interview transcript:\n\n${transcript}`
          : `Synthesize the available starting notes for "${session.subjectName}".`,
      },
    ];

    let full = "";
    try {
      const apiKey = await resolveOpenAiKey(ctx);
      for await (const chunk of streamChat(MODEL_IDS.pro, messages, undefined, apiKey)) {
        full += chunk.choices?.[0]?.delta?.content ?? "";
      }
      const markdown = full.trim().slice(0, DISCOVERY_LIMITS.markdown);
      if (!markdown) {
        throw new Error("Synthesizer returned empty output.");
      }
      const fallbackTitle =
        session.mode === "company"
          ? `Company Discovery Profile — ${session.subjectName}`
          : `Client Brief — ${session.subjectName}`;
      await ctx.runMutation(internal.discovery.writeDraftResult, {
        sessionId: session._id,
        draftTitle: extractTitleFromMarkdown(markdown, fallbackTitle),
        draftSummary: buildBriefSummary(markdown),
        draftMarkdown: markdown,
        status: "ready",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not synthesize discovery output";
      await ctx.runMutation(internal.discovery.writeDraftResult, {
        sessionId: session._id,
        status: "error",
        error: msg,
      });
    }
  },
});

export const saveOutput = mutation({
  args: {
    sessionId: v.id("discoverySessions"),
    title: v.string(),
    markdown: v.string(),
  },
  handler: async (ctx, args) => {
    const { session } = await assertSessionAccess(ctx, args.sessionId);
    const title = cleanText(args.title, "Title", { min: 1, max: KNOWLEDGE_LIMITS.title });
    const markdown = cleanText(args.markdown, "Content", {
      min: 1,
      max: DISCOVERY_LIMITS.markdown,
    });

    if (session.mode === "company") {
      const existingDocs = await ctx.db
        .query("knowledgeDocs")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", session.workspaceId))
        .take(KNOWLEDGE_LIMITS.maxDocs);
      await assertWithinLimit(ctx, session.workspaceId, "knowledgeDocs", existingDocs.length);
      const chunks = chunkText(markdown);
      if (chunks.length > MAX_CHUNKS_PER_DOC) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Document is too large to index" });
      }
      const docId = await ctx.db.insert("knowledgeDocs", {
        workspaceId: session.workspaceId,
        title,
        charCount: markdown.length,
        chunkCount: chunks.length,
      });
      for (const text of chunks) {
        await ctx.db.insert("knowledgeChunks", {
          workspaceId: session.workspaceId,
          docId,
          title,
          text,
        });
      }
      await ctx.db.patch("discoverySessions", session._id, {
        draftTitle: title,
        draftMarkdown: markdown,
        status: "saved",
        savedDocId: String(docId),
        updatedAt: new Date().toISOString(),
      });
      return { savedDocId: String(docId), savedCanvasItemId: undefined };
    }

    if (!session.roomId) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Client discovery requires a project." });
    }
    const room = await ctx.db.get("rooms", session.roomId);
    if (!room || room.workspaceId !== session.workspaceId) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Project not found" });
    }
    if (room.status === "archived") {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "This project is archived. Restore it before saving a client brief.",
      });
    }

    const existingDocs = await ctx.db
      .query("projectDocs")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(PROJECT_LIMITS.maxDocs);
    let docId: Id<"projectDocs"> | undefined;
    if (existingDocs.length < PROJECT_LIMITS.maxDocs) {
      const chunks = chunkText(markdown);
      docId = await ctx.db.insert("projectDocs", {
        roomId: room._id,
        workspaceId: room.workspaceId,
        title,
        sourceUrl: session.seedUrl,
        charCount: markdown.length,
        chunkCount: chunks.length,
      });
      for (const text of chunks) {
        await ctx.db.insert("projectDocChunks", {
          roomId: room._id,
          docId,
          title,
          text,
        });
      }
    }

    const summary = buildBriefSummary(markdown);
    if (summary) {
      await ctx.db.patch("rooms", room._id, { description: summary });
    }

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", room.workspaceId))
      .take(50);
    const cos = agents.find((a) => isChiefOfStaff(a));
    const existingCanvas = await ctx.db
      .query("projectCanvasItems")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(CANVAS_LIMITS.maxItems);
    let canvasItemId: Id<"projectCanvasItems"> | undefined;
    if (existingCanvas.length < CANVAS_LIMITS.maxItems) {
      canvasItemId = await ctx.db.insert("projectCanvasItems", {
        roomId: room._id,
        workspaceId: room.workspaceId,
        kind: "doc",
        title: title.slice(0, CANVAS_LIMITS.title),
        content: markdown.slice(0, CANVAS_LIMITS.content),
        updatedBy: "agent",
        agentName: cos?.name ?? "Chief of Staff",
        updatedAt: new Date().toISOString(),
      });
    }

    await ctx.db.patch("discoverySessions", session._id, {
      draftTitle: title,
      draftSummary: summary || undefined,
      draftMarkdown: markdown,
      status: "saved",
      savedDocId: docId ? String(docId) : undefined,
      savedCanvasItemId: canvasItemId,
      updatedAt: new Date().toISOString(),
    });
    return {
      savedDocId: docId ? String(docId) : undefined,
      savedCanvasItemId: canvasItemId,
    };
  },
});

export const resetSession = mutation({
  args: { sessionId: v.id("discoverySessions") },
  handler: async (ctx, args) => {
    const { session } = await assertSessionAccess(ctx, args.sessionId);
    await ctx.db.delete("discoverySessions", session._id);
    return null;
  },
});
