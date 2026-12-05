import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { getCurrentUser, requireAgentAccess } from "./lib/auth";
import { cleanConfig, pickConfig, resolveEffectiveSettings } from "./lib/agent_config";
import { loadWorkspaceSettings } from "./lib/workspace_settings";
import { buildPageContextBlock, cleanPageContext } from "./lib/page_context";
import { cleanText } from "./lib/validation";
import { MODEL_IDS, resolveOpenAiKey, type ChatMessage } from "./lib/gateway";
import { newStreamState, streamReply } from "./lib/stream_run";
import { buildSystemPrompt } from "./lib/prompt";
import { loadCompanyContextForRun } from "./lib/company_context";
import { loadCompanyRules } from "./lib/company_rules";
import { loadKnowledgeForRun } from "./lib/knowledge_store";
import { knowledgeTools } from "./lib/knowledge_runner";
import { buildMatchedAppSkillsBlock, toSkillBodies } from "./lib/skills";
import { buildIntegrationToolset } from "./lib/integration_tools";
import { hasWeb } from "./lib/integrations";
import { consumeRun } from "./lib/run_limits";
import { consumeMessage, refundMessage } from "./lib/billing";
import { agentConfig } from "./schema/agents";
import { pageContext } from "./schema/page_context";
import { TEST_CHAT_LIMITS } from "./lib/test_chat_limits";

async function requireSession(
  ctx: QueryCtx,
  sessionId: Id<"testSessions">,
): Promise<Doc<"testSessions">> {
  const session = await ctx.db.get("testSessions", sessionId);
  if (!session) throw new ConvexError({ code: "NOT_FOUND", message: "Test session not found" });
  await requireAgentAccess(ctx, session.agentId);
  const user = await getCurrentUser(ctx);
  // Test sessions are private to the person who ran them.
  if (!user || user._id !== session.userId) {
    throw new ConvexError({ code: "FORBIDDEN", message: "This test session belongs to someone else" });
  }
  return session;
}

export const listSessions = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await requireAgentAccess(ctx, args.agentId);
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    return await ctx.db
      .query("testSessions")
      .withIndex("by_agent_and_user_and_last_message", (q) =>
        q.eq("agentId", args.agentId).eq("userId", user._id),
      )
      .order("desc")
      .take(TEST_CHAT_LIMITS.sessionsListed);
  },
});

export const listMessages = query({
  args: { sessionId: v.id("testSessions") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.sessionId);
    const latest = await ctx.db
      .query("testMessages")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
      .order("desc")
      .take(TEST_CHAT_LIMITS.messagesPerSession);
    return latest.reverse();
  },
});

async function getOrCreateSession(
  ctx: MutationCtx,
  agent: Doc<"agents">,
  sessionId: Id<"testSessions"> | undefined,
  firstMessage: string,
): Promise<Doc<"testSessions">> {
  if (sessionId) {
    const session = await requireSession(ctx, sessionId);
    if (session.agentId !== agent._id) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Session belongs to another agent" });
    }
    return session;
  }
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError({ code: "UNAUTHENTICATED", message: "You need to sign in first" });
  const now = new Date().toISOString();
  const id = await ctx.db.insert("testSessions", {
    agentId: agent._id,
    userId: user._id,
    title: firstMessage.slice(0, 60),
    messageCount: 0,
    lastMessageAt: now,
  });
  const created = await ctx.db.get("testSessions", id);
  if (!created) throw new ConvexError({ code: "NOT_FOUND", message: "Test session not found" });
  return created;
}

/** Sends a message against the client's current draft (or the saved agent config when omitted). */
export const send = mutation({
  args: {
    agentId: v.id("agents"),
    sessionId: v.optional(v.id("testSessions")),
    content: v.string(),
    draft: v.optional(agentConfig),
    pageContext: v.optional(pageContext),
    imageDataUrl: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"testSessions">> => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    const content = cleanText(args.content, "Message", {
      min: 1,
      max: TEST_CHAT_LIMITS.messageLength,
    });
    const draft = cleanConfig(args.draft ?? pickConfig(agent));
    const pageCtx = cleanPageContext(args.pageContext);
    const rawImage = args.imageDataUrl?.trim();
    const safeImageDataUrl =
      rawImage && rawImage.startsWith("data:image/") && rawImage.length <= 600_000
        ? rawImage
        : undefined;
    const session = await getOrCreateSession(ctx, agent, args.sessionId, content);
    if (session.messageCount + 2 > TEST_CHAT_LIMITS.messagesPerSession) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "This test session is full. Start a new one.",
      });
    }
    const workspaceDefaults = await loadWorkspaceSettings(ctx, agent.workspaceId);
    const effective = resolveEffectiveSettings(draft, workspaceDefaults);
    await consumeRun(ctx, agent._id, effective.maxRunsPerDay);
    await consumeMessage(ctx, agent.workspaceId);

    const now = new Date().toISOString();
    await ctx.db.insert("testMessages", {
      sessionId: session._id,
      role: "user",
      content,
      imageDataUrl: safeImageDataUrl,
      status: "done",
    });
    const isProjectAgent = agent.scope === "project";
    const companyRules = isProjectAgent ? [] : await loadCompanyRules(ctx, agent.workspaceId);
    const companyCtx = isProjectAgent
      ? { promptBlock: undefined, trace: undefined }
      : await loadCompanyContextForRun(ctx, agent.workspaceId, session.userId);
    const knowledge = await loadKnowledgeForRun(ctx, agent.workspaceId, agent._id);
    if (!isProjectAgent && !companyCtx.trace?.canEditSharedMemory && knowledge.prompt && knowledge.trace) {
      knowledge.prompt = { ...knowledge.prompt, memory: false };
      knowledge.trace = { ...knowledge.trace, memory: false };
    }
    const basePrompt = buildSystemPrompt({
      agentName: agent.name,
      config: draft,
      companyRules,
      companyContext: companyCtx.promptBlock,
      knowledge: knowledge.prompt,
    });
    const pageBlock = buildPageContextBlock(pageCtx);
    const appSkillsBlock = buildMatchedAppSkillsBlock(draft.skills, pageCtx?.url);
    const systemPrompt = [basePrompt, appSkillsBlock, pageBlock].filter(Boolean).join("\n\n");
    const model = MODEL_IDS[effective.model];
    const assistantId = await ctx.db.insert("testMessages", {
      sessionId: session._id,
      role: "assistant",
      content: "",
      status: "pending",
      trace: {
        model,
        systemPrompt,
        contextMessages: 0,
        skills: toSkillBodies(draft.skills),
        webEnabled: hasWeb(draft.integrations),
        knowledge: knowledge.trace,
        company: companyCtx.trace,
      },
    });
    await ctx.db.patch("testSessions", session._id, {
      messageCount: session.messageCount + 2,
      lastMessageAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.test_chat.run, {
      messageId: assistantId,
      imageDataUrl: safeImageDataUrl ?? pageCtx?.screenshotDataUrl,
    });
    return session._id;
  },
});

export const stop = mutation({
  args: { messageId: v.id("testMessages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("testMessages", args.messageId);
    if (!message) throw new ConvexError({ code: "NOT_FOUND", message: "Message not found" });
    await requireSession(ctx, message.sessionId);
    if (message.status === "pending" || message.status === "streaming") {
      await ctx.db.patch("testMessages", message._id, { status: "stopped" });
    }
    return null;
  },
});

export const deleteSession = mutation({
  args: { sessionId: v.id("testSessions") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.sessionId);
    // Sessions are capped at messagesPerSession, so one bounded batch removes everything.
    const messages = await ctx.db
      .query("testMessages")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
      .take(TEST_CHAT_LIMITS.messagesPerSession);
    await Promise.all(messages.map((m) => ctx.db.delete("testMessages", m._id)));
    await ctx.db.delete("testSessions", args.sessionId);
    return null;
  },
});

export const getRunContext = internalQuery({
  args: { messageId: v.id("testMessages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("testMessages", args.messageId);
    if (!message?.trace || message.status !== "pending") return null;
    const history = await ctx.db
      .query("testMessages")
      .withIndex("by_session", (q) => q.eq("sessionId", message.sessionId))
      .order("desc")
      .take(TEST_CHAT_LIMITS.contextMessages + 1);
    const context: ChatMessage[] = history
      .filter((m) => m._id !== message._id && m.content.trim().length > 0)
      .reverse()
      .map((m) =>
        m.role === "user" && m.imageDataUrl
          ? { role: "user", content: m.content, imageDataUrl: m.imageDataUrl }
          : { role: m.role, content: m.content },
      );
    const session = await ctx.db.get("testSessions", message.sessionId);
    const agent = session ? await ctx.db.get("agents", session.agentId) : null;
    const integrationConfig = agent
      ? { workspaceId: agent.workspaceId, agentId: agent._id, slugs: agent.integrations }
      : undefined;
    return { trace: message.trace, context, integrationConfig };
  },
});

/** Writes streamed progress; returns false if the user pressed stop. */
export const writeProgress = internalMutation({
  args: {
    messageId: v.id("testMessages"),
    content: v.string(),
    status: v.union(v.literal("streaming"), v.literal("done"), v.literal("error")),
    error: v.optional(v.string()),
    firstTokenMs: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    contextMessages: v.optional(v.number()),
    promptTokens: v.optional(v.number()),
    completionTokens: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<boolean> => {
    const message = await ctx.db.get("testMessages", args.messageId);
    if (!message?.trace) return false;
    if (message.status === "stopped") {
      // Keep the partial text the user saw before stopping.
      if (args.content.length > message.content.length) {
        await ctx.db.patch("testMessages", message._id, { content: args.content });
      }
      return false;
    }
    const { content, status, error } = args;
    const trace = {
      ...message.trace,
      contextMessages: args.contextMessages ?? message.trace.contextMessages,
      firstTokenMs: args.firstTokenMs ?? message.trace.firstTokenMs,
      latencyMs: args.latencyMs ?? message.trace.latencyMs,
      promptTokens: args.promptTokens ?? message.trace.promptTokens,
      completionTokens: args.completionTokens ?? message.trace.completionTokens,
    };
    await ctx.db.patch("testMessages", message._id, { content, status, error, trace });
    if (status === "error" && message.status !== "error") {
      const session = await ctx.db.get("testSessions", message.sessionId);
      const agent = session ? await ctx.db.get("agents", session.agentId) : null;
      if (agent) {
        await refundMessage(ctx, agent.workspaceId);
      }
    }
    return true;
  },
});

export const run = internalAction({
  args: {
    messageId: v.id("testMessages"),
    imageDataUrl: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<null> => {
    const runContext = await ctx.runQuery(internal.test_chat.getRunContext, {
      messageId: args.messageId,
    });
    if (!runContext) return null;
    const { trace, context, integrationConfig } = runContext;
    const integrations = integrationConfig
      ? await buildIntegrationToolset(
          ctx,
          integrationConfig.workspaceId,
          integrationConfig.slugs,
          integrationConfig.agentId,
        )
      : undefined;
    const enrichedContext: ChatMessage[] = context.map((msg, idx) =>
      args.imageDataUrl && msg.role === "user" && idx === context.length - 1
        ? { ...msg, imageDataUrl: args.imageDataUrl }
        : msg,
    );
    const state = newStreamState();

    const flush = (status: "streaming" | "done" | "error", error?: string) =>
      ctx.runMutation(internal.test_chat.writeProgress, {
        messageId: args.messageId,
        content: state.content,
        status,
        error,
        firstTokenMs: state.firstTokenMs,
        latencyMs: status === "streaming" ? undefined : Date.now() - state.startedAt,
        contextMessages: context.length,
        promptTokens: state.promptTokens,
        completionTokens: state.completionTokens,
      });

    try {
      const apiKey = await resolveOpenAiKey(ctx);
      const completed = await streamReply({
        state,
        model: trace.model,
        messages: [{ role: "system", content: trace.systemPrompt }, ...enrichedContext],
        apiKey,
        skills: trace.skills,
        webEnabled: trace.webEnabled,
        knowledge: knowledgeTools(ctx, trace),
        integrations,
        onFlush: () => flush("streaming"),
      });
      if (completed) await flush("done");
    } catch (error) {
      console.error("Test chat run failed", error);
      const raw = error instanceof Error ? error.message : "";
      const friendly = /api key|not configured|401|unauthorized/i.test(raw)
        ? "No AI provider API key is configured yet, so the model could not respond. Add an OpenAI or OpenRouter key in Platform Config or environment settings."
        : "The model could not respond. Please try again.";
      await flush("error", friendly);
    }
    return null;
  },
});
