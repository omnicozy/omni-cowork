import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { MODEL_IDS, streamChat, type ChatMessage, type ToolDefinition } from "./lib/gateway";
import { dispatchRuns } from "./lib/room_orchestrator";
import { ROOM_LIMITS } from "./lib/room_limits";
import { extractFirstCanvasImage } from "./lib/project_context";
import { NO_REPLY, parseMentions } from "./lib/room_prompt";
import { newStreamState, streamReply } from "./lib/stream_run";
import { knowledgeTools } from "./lib/knowledge_runner";
import { buildIntegrationToolset } from "./lib/integration_tools";
import {
  buildOnboardingSystemPrompt,
  NAVIGATE_WORKSPACE_TOOL,
  parseNavigateWorkspaceArgs,
  parseOnboardingDraftArgs,
  UPDATE_ONBOARDING_DRAFT_TOOL,
} from "./lib/onboarding_script";
import {
  browserSessionId,
  callBrowserGateway,
  formatSnapshotForAgent,
} from "./browser_actions";

/** True while the text so far could still turn into the silent marker, so it is not shown yet. */
function couldBeSilence(content: string): boolean {
  const text = content.trim();
  return NO_REPLY.startsWith(text) || text === NO_REPLY;
}

export const getRunContext = internalQuery({
  args: { messageId: v.id("roomMessages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message?.trace || message.status !== "pending" || message.sender.type !== "agent") return null;
    const selfId = message.sender.agentId;
    const history = await ctx.db
      .query("roomMessages")
      .withIndex("by_room_and_thread", (q) =>
        q.eq("roomId", message.roomId).eq("threadId", message.threadId),
      )
      .order("desc")
      .take(ROOM_LIMITS.contextMessages + 10);
    const visible = history
      .filter(
        (m) =>
          m._id !== message._id &&
          m.sender.type !== "system" &&
          (m.status === "done" || m.status === "stopped") &&
          m.content.trim().length > 0,
      )
      .slice(0, ROOM_LIMITS.contextMessages)
      .reverse();
    const agentIds = [
      ...new Set(visible.flatMap((m) => (m.sender.type === "agent" ? [m.sender.agentId] : []))),
    ];
    const names = new Map(
      (await Promise.all(agentIds.map((id) => ctx.db.get("agents", id))))
        .filter((a): a is Doc<"agents"> => a !== null)
        .map((a) => [a._id, a.name]),
    );
    const context: ChatMessage[] = visible.map((m) => {
      if (m.sender.type === "agent" && m.sender.agentId === selfId) {
        return { role: "assistant", content: m.content };
      }
      const name =
        m.sender.type === "user"
          ? m.sender.name
          : m.sender.type === "agent"
            ? (names.get(m.sender.agentId) ?? "Agent")
            : "OMNI-COWORK";
      return { role: "user", content: `[${name}]: ${m.content}` };
    });
    let canvasImageDataUrl: string | undefined;
    let activeBrowserUrl: string | undefined;
    const activeId = message.trace.project?.activeCanvasItemId;
    if (activeId) {
      const activeCanvas = await ctx.db.get("projectCanvasItems", activeId);
      if (activeCanvas?.roomId === message.roomId && activeCanvas.kind === "doc") {
        canvasImageDataUrl = extractFirstCanvasImage(activeCanvas.content);
      } else if (activeCanvas?.roomId === message.roomId && activeCanvas.kind === "web") {
        activeBrowserUrl = activeCanvas.url;
      }
    }
    const selfAgent = await ctx.db.get("agents", selfId);
    const room = await ctx.db.get("rooms", message.roomId);
    const integrationConfig = selfAgent
      ? { workspaceId: selfAgent.workspaceId, agentId: selfAgent._id, slugs: selfAgent.integrations }
      : undefined;
    const boardContext = {
      roomId: message.roomId,
      activeCanvasItemId: activeId,
      agentId: selfId,
      agentName: selfAgent?.name ?? "Agent",
      isLounge: room?.roomKind === "lounge",
      instructionAgentId: message.trace.project?.instructionAgentId,
      canPushToCenterPane: message.canPushToCenterPane !== false,
      buildTargetTab: message.buildTargetTab,
      hasPresentationBoard: message.hasPresentationBoard,
      activeBrowserUrl,
    };
    const actingUserId = message.trace.company?.userId;
    let onboarding:
      | {
          active: boolean;
          isAdmin: boolean;
          mode: "company_admin" | "member_personal";
          userId: Doc<"users">["_id"];
          workspaceId: Doc<"workspaces">["_id"];
          promptBlock?: string;
        }
      | undefined;
    if (actingUserId && room?.roomKind === "meeting") {
      const [onboardingProgress, membership, workspaceDoc] = await Promise.all([
        ctx.db
          .query("onboardingProgress")
          .withIndex("by_workspace_and_user", (q) =>
            q.eq("workspaceId", room.workspaceId).eq("userId", actingUserId),
          )
          .unique(),
        ctx.db
          .query("workspaceMembers")
          .withIndex("by_workspace_and_user", (q) =>
            q.eq("workspaceId", room.workspaceId).eq("userId", actingUserId),
          )
          .unique(),
        ctx.db.get("workspaces", room.workspaceId),
      ]);
      if (onboardingProgress?.guidedStatus === "in_progress") {
        const isAdmin = membership?.role === "owner" || membership?.role === "admin";
        const mode: "company_admin" | "member_personal" = isAdmin
          ? "company_admin"
          : "member_personal";
        onboarding = {
          active: true,
          isAdmin,
          mode,
          userId: actingUserId,
          workspaceId: room.workspaceId,
          promptBlock: buildOnboardingSystemPrompt({
            companyName: workspaceDoc?.name ?? "your company",
            isAdmin,
            draft: onboardingProgress.guidedDraft as Record<string, unknown> | undefined,
          }),
        };
      }
    }
    return {
      trace: message.trace,
      context,
      canvasImageDataUrl,
      integrationConfig,
      boardContext,
      onboarding,
    };
  },
});

/** Writes streamed progress; returns false if the person pressed stop. */
export const writeProgress = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    content: v.string(),
    firstTokenMs: v.optional(v.number()),
    contextMessages: v.number(),
  },
  handler: async (ctx, args): Promise<boolean> => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message?.trace) return false;
    if (message.status === "stopped") {
      if (args.content.length > message.content.length) {
        await ctx.db.patch("roomMessages", message._id, { content: args.content });
      }
      return false;
    }
    await ctx.db.patch("roomMessages", message._id, {
      content: args.content,
      status: "streaming",
      trace: {
        ...message.trace,
        contextMessages: args.contextMessages,
        firstTokenMs: args.firstTokenMs ?? message.trace.firstTokenMs,
      },
    });
    return true;
  },
});

/** Completes a run: records the result, then hands off to any agent the reply @mentions. */
export const finish = internalMutation({
  args: {
    messageId: v.id("roomMessages"),
    content: v.string(),
    outcome: v.union(v.literal("done"), v.literal("error")),
    error: v.optional(v.string()),
    firstTokenMs: v.optional(v.number()),
    latencyMs: v.number(),
    contextMessages: v.number(),
    promptTokens: v.optional(v.number()),
    completionTokens: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<null> => {
    const message = await ctx.db.get("roomMessages", args.messageId);
    if (!message?.trace || message.status === "stopped") return null;
    const trace = {
      ...message.trace,
      contextMessages: args.contextMessages,
      firstTokenMs: args.firstTokenMs,
      latencyMs: args.latencyMs,
      promptTokens: args.promptTokens,
      completionTokens: args.completionTokens,
    };
    const silent = args.outcome === "done" && args.content.trim() === NO_REPLY;
    if (args.outcome === "error" || silent) {
      await ctx.db.patch("roomMessages", message._id, {
        status: silent ? "skipped" : "error",
        content: silent ? "" : args.content,
        error: args.error,
        trace,
      });
      return null;
    }
    const room = await ctx.db.get("rooms", message.roomId);
    const participants = room
      ? (await Promise.all(room.participantAgentIds.map((id) => ctx.db.get("agents", id)))).filter(
          (a): a is Doc<"agents"> => a !== null,
        )
      : [];
    const mentioned = parseMentions(
      args.content,
      participants.map((a) => ({ id: a._id, name: a.name })),
    ) as Doc<"agents">["_id"][];
    await ctx.db.patch("roomMessages", message._id, {
      status: "done",
      content: args.content.trim(),
      mentionedAgentIds: mentioned,
      trace,
    });
    if (message.threadId) {
      const thread = await ctx.db.get("projectThreads", message.threadId);
      if (thread) {
        await ctx.db.patch("projectThreads", thread._id, {
          lastMessageAt: new Date().toISOString(),
        });
        if (thread.titleSource !== "manual" && thread.title !== "Project Brief") {
          const threadMsgs = await ctx.db
            .query("roomMessages")
            .withIndex("by_room_and_thread", (q) =>
              q.eq("roomId", message.roomId).eq("threadId", message.threadId),
            )
            .take(6);
          const completed = threadMsgs.filter(
            (m) => m.status === "done" && (m.sender.type === "user" || m.sender.type === "agent"),
          );
          if (completed.length >= 2 && completed.length <= 4) {
            await ctx.scheduler.runAfter(0, internal.room_runs.synthesizeThreadTitle, {
              threadId: thread._id,
            });
          }
        }
      }
    }
    const updated = await ctx.db.get("roomMessages", message._id);
    if (room && updated && mentioned.length > 0) {
      await dispatchRuns(ctx, { room, parent: updated, targetAgentIds: mentioned });
    }
    return null;
  },
});

const PRESENT_ON_BOARD_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "present_on_board",
    description:
      "Append a new block directly onto the shared Interactive Screen so everyone in the room can see and interact with it immediately. Use kind='html' for self-contained HTML/CSS/JS prototypes or demos, and kind='markdown' for structured notes or tables.",
    parameters: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Short, punchy title for this block on the Interactive Screen (3-8 words).",
        },
        kind: {
          type: "string",
          enum: ["html", "markdown"],
          description: "Block format: 'html' for interactive HTML/CSS/JS, or 'markdown' for formatted text.",
        },
        content: {
          type: "string",
          description: "Full self-contained HTML document/snippet or Markdown content to render on the Interactive Screen.",
        },
      },
      required: ["title", "kind", "content"],
    },
  },
};

const PUSH_TO_CENTER_PANE_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "push_to_center_pane",
    description:
      "Push text or Markdown directly into the user's open center pane (Agent Instructions, Document, Board, or Code). Use # or ## headings to separate top-level sections (### stays inside the same block). Applied immediately—no approval card.",
    parameters: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Optional short label for this pushed content (max 120 chars).",
        },
        content: {
          type: "string",
          description: "Text or Markdown content to push directly into the open center pane.",
        },
      },
      required: ["content"],
    },
  },
};

const EDIT_ACTIVE_BUILD_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "edit_active_build",
    description:
      "Directly update the active Build tab's live draft controls (Tone sliders, Cadence tags, Custom memory, Knowledge boundaries) WITHOUT saving, publishing, or pushing to client. Only pass fields you are changing; unrelated fields are preserved.",
    parameters: {
      type: "object",
      properties: {
        formality: { type: "number", description: "0-100 (Tone -> Formality)" },
        assertiveness: { type: "number", description: "0-100 (Tone -> Assertiveness)" },
        empathy: { type: "number", description: "0-100 (Tone -> Empathy)" },
        addCadenceTags: {
          type: "array",
          description: "Cadence habit tags to turn on/add without removing existing ones.",
          items: { type: "string" },
        },
        removeCadenceTags: {
          type: "array",
          description: "Cadence habit tags to turn off/remove.",
          items: { type: "string" },
        },
        cadenceTags: {
          type: "array",
          description: "Full replacement list of cadence tags (use only when replacing all).",
          items: { type: "string" },
        },
        memory: { type: "string", description: "Custom memory text." },
        knowledgeBoundaries: { type: "string", description: "Knowledge boundaries text." },
      },
    },
  },
};

const BROWSER_OPEN_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "browser_open",
    description:
      "Open a public website URL in the Project's live headless browser and return its title, visible text, and numbered interactive elements.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http/https URL to open." },
      },
      required: ["url"],
    },
  },
};

const BROWSER_READ_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "browser_read",
    description:
      "Read the currently open website in the Project's live headless browser (title, URL, visible text, and numbered interactive elements).",
    parameters: {
      type: "object",
      properties: {},
    },
  },
};

const BROWSER_ACT_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "browser_act",
    description:
      "Interact with the live headless browser: click an elementIndex or selector, type text, press a key, scroll up/down, or navigate back/forward/reload.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["click", "type", "press", "scroll", "back", "forward", "reload"],
        },
        elementIndex: { type: "number", description: "1-based index from Interactive Elements." },
        selector: { type: "string", description: "Optional CSS selector." },
        text: { type: "string", description: "Text to type when action is 'type'." },
        submit: { type: "boolean", description: "Press Enter after typing." },
        key: { type: "string", description: "Key name when action is 'press' (e.g. Enter, Tab)." },
        direction: { type: "string", enum: ["up", "down"] },
      },
      required: ["action"],
    },
  },
};

export const run = internalAction({
  args: {
    messageId: v.id("roomMessages"),
    imageDataUrl: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<null> => {
    const runContext = await ctx.runQuery(internal.room_runs.getRunContext, {
      messageId: args.messageId,
    });
    if (!runContext) return null;
    const { trace, context, canvasImageDataUrl, integrationConfig, boardContext, onboarding } =
      runContext;
    const baseIntegrations = integrationConfig
      ? await buildIntegrationToolset(
          ctx,
          integrationConfig.workspaceId,
          integrationConfig.slugs,
          integrationConfig.agentId,
        )
      : undefined;
    const extraBoardTools: ToolDefinition[] = [];
    if (!boardContext.isLounge) {
      extraBoardTools.push(BROWSER_OPEN_TOOL, BROWSER_READ_TOOL, BROWSER_ACT_TOOL);
      if (boardContext.hasPresentationBoard !== false && !boardContext.buildTargetTab) {
        extraBoardTools.push(PRESENT_ON_BOARD_TOOL);
      }
      if (boardContext.canPushToCenterPane) {
        extraBoardTools.push(PUSH_TO_CENTER_PANE_TOOL);
      }
      if (boardContext.buildTargetTab === "personality") {
        extraBoardTools.push(EDIT_ACTIVE_BUILD_TOOL);
      }
      if (onboarding?.active) {
        extraBoardTools.push(UPDATE_ONBOARDING_DRAFT_TOOL, NAVIGATE_WORKSPACE_TOOL);
      }
    }

    const integrations =
      extraBoardTools.length === 0
        ? baseIntegrations
        : {
          definitions: [...extraBoardTools, ...(baseIntegrations?.definitions ?? [])],
          run: async (name: string, rawArguments: string) => {
            const sessionId = browserSessionId(
              boardContext.roomId,
              boardContext.activeCanvasItemId,
            );
            if (name === "update_onboarding_draft" && onboarding?.active) {
              const patch = parseOnboardingDraftArgs(rawArguments, onboarding.isAdmin);
              if (!patch) return "No valid onboarding fields were provided.";
              await ctx.runMutation(internal.onboarding.applyAgentDraftPatch, {
                workspaceId: onboarding.workspaceId,
                userId: onboarding.userId,
                mode: onboarding.mode,
                patch,
              });
              return `Saved onboarding draft (${Object.keys(patch).join(", ")}).`;
            }
            if (name === "navigate_workspace" && onboarding?.active) {
              const nav = parseNavigateWorkspaceArgs(rawArguments);
              if (!nav) return "Invalid workspace page.";
              await ctx.runMutation(internal.onboarding.navigateForTour, {
                workspaceId: onboarding.workspaceId,
                userId: onboarding.userId,
                page: nav.page,
                startTour: nav.startTour,
                finishTour: nav.finishTour,
                tourIntro: nav.tourIntro,
              });
              return `Navigated user to ${nav.page} and opened Chief of Staff side panel to continue the tour.`;
            }
            if (name === "browser_open") {
              let parsed: { url?: string } = {};
              try {
                parsed = JSON.parse(rawArguments) as { url?: string };
              } catch {
                return "Invalid JSON arguments for browser_open.";
              }
              if (!parsed.url?.trim()) return "Provide a URL to open.";
              const snap = await callBrowserGateway("/session/navigate", {
                sessionId,
                url: parsed.url.trim(),
              });
              return formatSnapshotForAgent(snap);
            }
            if (name === "browser_read") {
              const snap = await callBrowserGateway("/session/state", {
                sessionId,
                ...(boardContext.activeBrowserUrl ? { url: boardContext.activeBrowserUrl } : {}),
              });
              return formatSnapshotForAgent(snap);
            }
            if (name === "browser_act") {
              let parsed: Record<string, unknown> = {};
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for browser_act.";
              }
              const snap = await callBrowserGateway("/session/act", {
                sessionId,
                ...parsed,
              });
              return formatSnapshotForAgent(snap);
            }
            if (name === "edit_active_build") {
              let parsed: Record<string, unknown> = {};
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for edit_active_build.";
              }
              const patch: Record<string, unknown> = {};
              const clamp = (val: unknown) =>
                typeof val === "number" && Number.isFinite(val)
                  ? Math.min(100, Math.max(0, Math.round(val)))
                  : undefined;
              const readTags = (val: unknown) =>
                Array.isArray(val)
                  ? val
                      .filter((x): x is string => typeof x === "string")
                      .map((s) => s.trim().slice(0, 40))
                      .filter(Boolean)
                      .slice(0, 12)
                  : undefined;

              const formality = clamp(parsed.formality);
              const assertiveness = clamp(parsed.assertiveness);
              const empathy = clamp(parsed.empathy);
              if (formality !== undefined) patch.formality = formality;
              if (assertiveness !== undefined) patch.assertiveness = assertiveness;
              if (empathy !== undefined) patch.empathy = empathy;
              const addCadenceTags = readTags(parsed.addCadenceTags);
              const removeCadenceTags = readTags(parsed.removeCadenceTags);
              const cadenceTags = readTags(parsed.cadenceTags);
              if (addCadenceTags?.length) patch.addCadenceTags = addCadenceTags;
              if (removeCadenceTags?.length) patch.removeCadenceTags = removeCadenceTags;
              if (cadenceTags !== undefined) patch.cadenceTags = cadenceTags;
              if (typeof parsed.memory === "string") patch.memory = parsed.memory.trim().slice(0, 2000);
              if (typeof parsed.knowledgeBoundaries === "string") {
                patch.knowledgeBoundaries = parsed.knowledgeBoundaries.trim().slice(0, 2000);
              }
              if (Object.keys(patch).length === 0) {
                return "No valid Personality fields were provided; nothing was changed.";
              }
              await ctx.runMutation(internal.rooms.setDirectPush, {
                messageId: args.messageId,
                kind: "build_patch",
                targetTab: boardContext.buildTargetTab ?? "personality",
                title: "Personality",
                content: JSON.stringify(patch),
              });
              return `Applied live draft update to Personality (${Object.keys(patch).join(", ")}). Not saved or published.`;
            }
            if (name === "push_to_center_pane") {
              let parsed: { title?: unknown; content?: unknown } = {};
              try {
                parsed = JSON.parse(rawArguments) as { title?: unknown; content?: unknown };
              } catch {
                return "Invalid JSON arguments for push_to_center_pane.";
              }
              const content =
                typeof parsed.content === "string" ? parsed.content.trim().slice(0, 30_000) : "";
              if (!content) return "Error: content cannot be empty.";
              const title =
                typeof parsed.title === "string"
                  ? parsed.title.trim().slice(0, 120) || undefined
                  : undefined;
              await ctx.runMutation(internal.rooms.setDirectPush, {
                messageId: args.messageId,
                title,
                content,
              });
              return "Pushed directly into the user's center pane.";
            }
            if (name === "present_on_board") {
              let parsed: { title?: string; kind?: string; content?: string } = {};
              try {
                parsed = JSON.parse(rawArguments) as { title?: string; kind?: string; content?: string };
              } catch {
                return "Invalid JSON arguments for present_on_board.";
              }
              const content = (parsed.content ?? "").trim();
              if (!content) return "Error: content cannot be empty.";
              const kind = parsed.kind === "html" ? "html" : "markdown";
              const title = (parsed.title ?? "").trim() || "Presented Idea";
              const res = await ctx.runMutation(internal.project_board.addBlockFromAgent, {
                roomId: boardContext.roomId,
                activeCanvasItemId: boardContext.activeCanvasItemId,
                agentId: boardContext.agentId,
                agentName: boardContext.agentName,
                title,
                kind,
                content,
              });
              return `Presented "${title}" (${kind}) directly on the "${res.canvasTitle}" Interactive Screen.`;
            }
            if (baseIntegrations) {
              return await baseIntegrations.run(name, rawArguments);
            }
            return `Unknown tool: ${name}`;
          },
        };
    const visualImage = args.imageDataUrl ?? canvasImageDataUrl;
    const enrichedContext: ChatMessage[] = context.map((msg, idx) =>
      visualImage && msg.role === "user" && idx === context.length - 1
        ? { ...msg, imageDataUrl: visualImage }
        : msg,
    );
    const state = newStreamState();
    const finalize = (outcome: "done" | "error", error?: string) =>
      ctx.runMutation(internal.room_runs.finish, {
        messageId: args.messageId,
        content: state.content,
        outcome,
        error,
        firstTokenMs: state.firstTokenMs,
        latencyMs: Date.now() - state.startedAt,
        contextMessages: context.length,
        promptTokens: state.promptTokens,
        completionTokens: state.completionTokens,
      });
    try {
      const systemPrompt = onboarding?.promptBlock
        ? `${trace.systemPrompt}\n\n${onboarding.promptBlock}`
        : trace.systemPrompt;
      const completed = await streamReply({
        state,
        model: trace.model,
        messages: [{ role: "system", content: systemPrompt }, ...enrichedContext],
        skills: trace.skills,
        webEnabled: trace.webEnabled,
        knowledge: knowledgeTools(ctx, trace, args.messageId),
        integrations,
        holdBack: couldBeSilence,
        onFlush: () =>
          ctx.runMutation(internal.room_runs.writeProgress, {
            messageId: args.messageId,
            content: state.content,
            firstTokenMs: state.firstTokenMs,
            contextMessages: context.length,
          }),
      });
      if (completed) await finalize("done");
    } catch (error) {
      console.error("Room run failed", error);
      await finalize("error", "The model could not respond. Please try again.");
    }
    return null;
  },
});

export const getThreadTitleContext = internalQuery({
  args: { threadId: v.id("projectThreads") },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get("projectThreads", args.threadId);
    if (!thread || thread.titleSource === "manual" || thread.title === "Project Brief") {
      return null;
    }
    const msgs = await ctx.db
      .query("roomMessages")
      .withIndex("by_room_and_thread", (q) =>
        q.eq("roomId", thread.roomId).eq("threadId", thread._id),
      )
      .order("asc")
      .take(6);
    const interactions = msgs
      .filter((m) => m.status === "done" && (m.sender.type === "user" || m.sender.type === "agent"))
      .slice(0, 4)
      .map((m) => ({
        role: m.sender.type === "user" ? "User" : "Agent",
        text: m.content.slice(0, 400),
      }));
    if (interactions.length < 2) return null;
    return { interactions };
  },
});

export const applySynthesizedThreadTitle = internalMutation({
  args: { threadId: v.id("projectThreads"), title: v.string() },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get("projectThreads", args.threadId);
    if (!thread || thread.titleSource === "manual" || thread.title === "Project Brief") {
      return null;
    }
    const cleaned = args.title
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
      .replace(/[.!?]+$/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (!cleaned) return null;
    await ctx.db.patch("projectThreads", thread._id, {
      title: cleaned,
      titleSource: "auto",
    });
    return null;
  },
});

export const synthesizeThreadTitle = internalAction({
  args: { threadId: v.id("projectThreads") },
  handler: async (ctx, args): Promise<null> => {
    const data = await ctx.runQuery(internal.room_runs.getThreadTitleContext, {
      threadId: args.threadId,
    });
    if (!data) return null;
    const transcript = data.interactions.map((i) => `${i.role}: ${i.text}`).join("\n");
    try {
      let synthesized = "";
      for await (const chunk of streamChat(MODEL_IDS.lite, [
        {
          role: "system",
          content:
            "Create a concise 3 to 6 word chat title summarizing the topic of these first chat interactions. Return ONLY the title—no quotes, no @mentions, no trailing punctuation. Match the user's language.",
        },
        { role: "user", content: transcript },
      ])) {
        const delta = chunk.choices?.[0]?.delta?.content;
        if (delta) synthesized += delta;
      }
      if (synthesized.trim()) {
        await ctx.runMutation(internal.room_runs.applySynthesizedThreadTitle, {
          threadId: args.threadId,
          title: synthesized.trim(),
        });
      }
    } catch {
      // Title synthesis is best-effort and never interrupts chat.
    }
    return null;
  },
});
