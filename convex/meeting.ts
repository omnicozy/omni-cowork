import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { requireEditorRole, requireMember } from "./lib/auth";
import {
  MODEL_IDS,
  resolveOpenAiKey,
  streamChat,
  type ChatMessage,
  type GatewayTool,
  type ToolCall,
} from "./lib/gateway";
import { parseMentions, NO_REPLY } from "./lib/room_prompt";

const ONLINE_WINDOW_MS = 90_000;

const PRESENT_TOOL: GatewayTool = {
  type: "function",
  function: {
    name: "present_on_board",
    description:
      "Append a new presenter block underneath on the shared Meeting Room board so everyone can see your idea, structured breakdown, or live interactive HTML/CSS prototype.",
    parameters: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Short, punchy title for this presentation block (3-8 words).",
        },
        kind: {
          type: "string",
          enum: ["markdown", "html"],
          description:
            "Use 'markdown' for structured ideas, tables, or bullet points; use 'html' for interactive UI mockups, cards, or visual diagrams (self-contained HTML/CSS).",
        },
        content: {
          type: "string",
          description: "The full markdown or self-contained HTML/CSS content to render on the board.",
        },
      },
      required: ["title", "kind", "content"],
    },
  },
};

const ANNOTATE_TOOL: GatewayTool = {
  type: "function",
  function: {
    name: "annotate_board",
    description:
      "Draw a shape (rect, circle, arrow, line) or emoji stamp directly onto a block on the center Meeting Room board to highlight or point at something.",
    parameters: {
      type: "object",
      properties: {
        blockNumber: {
          type: "number",
          description: "1-based block number on the board (e.g. 1 for Block 1).",
        },
        type: {
          type: "string",
          enum: ["rect", "circle", "arrow", "line", "stamp"],
          description: "Annotation type.",
        },
        x1: { type: "number", description: "Start X (0.0 to 1.0, left to right)." },
        y1: { type: "number", description: "Start Y (0.0 to 1.0, top to bottom)." },
        x2: { type: "number", description: "End X (0.0 to 1.0). Optional for stamp." },
        y2: { type: "number", description: "End Y (0.0 to 1.0). Optional for stamp." },
        color: { type: "string", description: "Hex color like #ef4444 or #3b82f6." },
        emoji: { type: "string", description: "Emoji character when type is 'stamp', e.g. '👍' or '🔥'." },
      },
      required: ["blockNumber", "type", "x1", "y1"],
    },
  },
};

function isPresentIntent(text: string): boolean {
  return /\b(present|put on the board|show on the board|put it on the board|stage|mockup|prototype|wireframe|draw|slide)\b/i.test(
    text,
  );
}

/** Updates the caller's live online presence timestamp in this workspace. */
export const heartbeat = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { membership } = await requireMember(ctx, args.workspaceId);
    await ctx.db.patch("workspaceMembers", membership._id, {
      lastSeenAt: Date.now(),
    });
  },
});

/** Lists human teammates (with live online status) and AI agents in the workspace. */
export const getWorkspaceDirectory = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const memberships = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    const now = Date.now();
    const humans = (
      await Promise.all(
        memberships.map(async (m) => {
          const user = await ctx.db.get("users", m.userId);
          if (!user) return null;
          const isOnline = typeof m.lastSeenAt === "number" && now - m.lastSeenAt < ONLINE_WINDOW_MS;
          return {
            userId: user._id,
            name: user.name?.trim() || user.email || "Teammate",
            email: user.email,
            role: m.role,
            isOnline,
          };
        }),
      )
    ).filter((h): h is NonNullable<typeof h> => h !== null);

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();

    return {
      humans: humans.sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || a.name.localeCompare(b.name)),
      agents: agents
        .filter((a) => a.scope !== "project" && a.enabled)
        .map((a) => ({
          _id: a._id,
          name: a.name,
          color: a.color,
          systemRole: a.systemRole,
          description: a.description ?? "",
          model: a.model,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

/** Ensures a temporary Meeting Room exists for the workspace and returns its ID. */
export const ensureMeeting = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.workspaceId);
    const existing = await ctx.db
      .query("meetings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .first();
    if (existing) {
      if (!existing.participantUserIds.includes(user._id)) {
        await ctx.db.patch("meetings", existing._id, {
          participantUserIds: [...existing.participantUserIds, user._id],
        });
      }
      return existing._id;
    }

    const agents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    const defaultAgent = agents.find((a) => a.systemRole === "chief_of_staff") ?? agents[0];

    return await ctx.db.insert("meetings", {
      workspaceId: args.workspaceId,
      title: "Meeting Room",
      groundingPrompt: "",
      facilitatorMode: false,
      facilitatorAgentId: defaultAgent?._id,
      participantAgentIds: defaultAgent ? [defaultAgent._id] : [],
      participantUserIds: [user._id],
      notesMarkdown: "",
      createdAt: Date.now(),
    });
  },
});

/** Returns full reactive state for the workspace Meeting Room + Vault history. */
export const getState = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.workspaceId);
    const meeting = await ctx.db
      .query("meetings")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .first();

    const vault = await ctx.db
      .query("meetingVault")
      .withIndex("by_workspace_and_archived", (q) => q.eq("workspaceId", args.workspaceId))
      .order("desc")
      .take(30);

    if (!meeting) {
      return { meeting: null, blocks: [], messages: [], threads: [], views: [], vault };
    }

    const rawBlocks = await ctx.db
      .query("meetingBlocks")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    rawBlocks.sort((a, b) => a.createdAt - b.createdAt);

    const blocks = await Promise.all(
      rawBlocks.map(async (b) => ({
        ...b,
        resolvedFileUrl: b.fileStorageId ? await ctx.storage.getUrl(b.fileStorageId) : null,
      })),
    );

    const messages = await ctx.db
      .query("meetingMessages")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    messages.sort((a, b) => a.createdAt - b.createdAt);

    const threads = await ctx.db
      .query("meetingThreads")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    threads.sort((a, b) => b.lastMessageAt - a.lastMessageAt);

    const views = await ctx.db
      .query("meetingViews")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    views.sort((a, b) => a.createdAt - b.createdAt);

    return { meeting, blocks, messages, threads, views, vault };
  },
});

export const createThread = mutation({
  args: {
    meetingId: v.id("meetings"),
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    const { user } = await requireEditorRole(ctx, meeting.workspaceId);
    const now = Date.now();
    return await ctx.db.insert("meetingThreads", {
      meetingId: meeting._id,
      workspaceId: meeting.workspaceId,
      title: args.title?.trim() || "New chat",
      createdBy: user._id,
      createdAt: now,
      lastMessageAt: now,
    });
  },
});

export const createView = mutation({
  args: {
    meetingId: v.id("meetings"),
    kind: v.union(v.literal("board"), v.literal("doc"), v.literal("web")),
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    await requireEditorRole(ctx, meeting.workspaceId);
    const defaultTitle =
      args.kind === "doc" ? "Untitled Document" : args.kind === "web" ? "Browser" : "Presentation Board";
    return await ctx.db.insert("meetingViews", {
      meetingId: meeting._id,
      workspaceId: meeting.workspaceId,
      kind: args.kind,
      title: args.title?.trim() || defaultTitle,
      content: "",
      createdAt: Date.now(),
    });
  },
});

export const updateView = mutation({
  args: {
    viewId: v.id("meetingViews"),
    title: v.optional(v.string()),
    content: v.optional(v.string()),
    url: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const view = await ctx.db.get("meetingViews", args.viewId);
    if (!view) throw new ConvexError({ code: "NOT_FOUND", message: "View not found" });
    await requireEditorRole(ctx, view.workspaceId);
    await ctx.db.patch("meetingViews", view._id, {
      ...(args.title !== undefined ? { title: args.title.trim() || "Untitled" } : {}),
      ...(args.content !== undefined ? { content: args.content } : {}),
      ...(args.url !== undefined ? { url: args.url } : {}),
    });
  },
});

export const deleteView = mutation({
  args: { viewId: v.id("meetingViews") },
  handler: async (ctx, args) => {
    const view = await ctx.db.get("meetingViews", args.viewId);
    if (!view) return;
    await requireEditorRole(ctx, view.workspaceId);
    await ctx.db.delete("meetingViews", view._id);
  },
});

export const updateSettings = mutation({
  args: {
    meetingId: v.id("meetings"),
    title: v.optional(v.string()),
    agenda: v.optional(v.string()),
    participantsNote: v.optional(v.string()),
    groundingPrompt: v.optional(v.string()),
    facilitatorMode: v.optional(v.boolean()),
    facilitatorAgentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    await requireEditorRole(ctx, meeting.workspaceId);
    await ctx.db.patch("meetings", meeting._id, {
      ...(args.title !== undefined ? { title: args.title.trim() || "Untitled Meeting" } : {}),
      ...(args.agenda !== undefined ? { agenda: args.agenda } : {}),
      ...(args.participantsNote !== undefined ? { participantsNote: args.participantsNote } : {}),
      ...(args.groundingPrompt !== undefined ? { groundingPrompt: args.groundingPrompt } : {}),
      ...(args.facilitatorMode !== undefined ? { facilitatorMode: args.facilitatorMode } : {}),
      ...(args.facilitatorAgentId !== undefined ? { facilitatorAgentId: args.facilitatorAgentId } : {}),
    });
  },
});

export const inviteParticipant = mutation({
  args: {
    meetingId: v.id("meetings"),
    participantType: v.union(v.literal("user"), v.literal("agent")),
    userId: v.optional(v.id("users")),
    agentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    await requireEditorRole(ctx, meeting.workspaceId);

    if (args.participantType === "user" && args.userId) {
      if (!meeting.participantUserIds.includes(args.userId)) {
        await ctx.db.patch("meetings", meeting._id, {
          participantUserIds: [...meeting.participantUserIds, args.userId],
        });
      }
    } else if (args.participantType === "agent" && args.agentId) {
      const agent = await ctx.db.get("agents", args.agentId);
      if (!agent || agent.workspaceId !== meeting.workspaceId) {
        throw new ConvexError({ code: "FORBIDDEN", message: "Invalid agent" });
      }
      if (!meeting.participantAgentIds.includes(args.agentId)) {
        await ctx.db.patch("meetings", meeting._id, {
          participantAgentIds: [...meeting.participantAgentIds, args.agentId],
          ...(meeting.facilitatorAgentId ? {} : { facilitatorAgentId: args.agentId }),
        });
      }
    }
  },
});

export const dismissParticipant = mutation({
  args: {
    meetingId: v.id("meetings"),
    participantType: v.union(v.literal("user"), v.literal("agent")),
    userId: v.optional(v.id("users")),
    agentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    await requireEditorRole(ctx, meeting.workspaceId);

    if (args.participantType === "user" && args.userId) {
      await ctx.db.patch("meetings", meeting._id, {
        participantUserIds: meeting.participantUserIds.filter((id) => id !== args.userId),
      });
    } else if (args.participantType === "agent" && args.agentId) {
      const nextAgents = meeting.participantAgentIds.filter((id) => id !== args.agentId);
      await ctx.db.patch("meetings", meeting._id, {
        participantAgentIds: nextAgents,
        ...(meeting.facilitatorAgentId === args.agentId
          ? { facilitatorAgentId: nextAgents[0] }
          : {}),
      });
    }
  },
});

export const setCurrentPresenter = mutation({
  args: {
    meetingId: v.id("meetings"),
    takeFloor: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    const { user } = await requireEditorRole(ctx, meeting.workspaceId);
    const name = user.name?.trim() || user.email || "Teammate";
    await ctx.db.patch("meetings", meeting._id, {
      currentPresenter:
        args.takeFloor === false ? undefined : { type: "user", userId: user._id, name },
    });
  },
});

export const generateUploadUrl = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    await requireEditorRole(ctx, args.workspaceId);
    return await ctx.storage.generateUploadUrl();
  },
});

export const addBlock = mutation({
  args: {
    meetingId: v.id("meetings"),
    title: v.string(),
    kind: v.union(v.literal("markdown"), v.literal("html"), v.literal("image")),
    content: v.string(),
    imageDataUrl: v.optional(v.string()),
    fileStorageId: v.optional(v.id("_storage")),
    fileMimeType: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    const { user } = await requireEditorRole(ctx, meeting.workspaceId);
    const name = user.name?.trim() || user.email || "Teammate";
    const presenter = { type: "user" as const, userId: user._id, name };

    const blockId = await ctx.db.insert("meetingBlocks", {
      meetingId: meeting._id,
      workspaceId: meeting.workspaceId,
      presenter,
      title: args.title.trim() || "Presented Idea",
      kind: args.kind,
      content: args.content,
      imageDataUrl: args.imageDataUrl,
      fileStorageId: args.fileStorageId,
      fileMimeType: args.fileMimeType,
      createdAt: Date.now(),
    });

    await ctx.db.patch("meetings", meeting._id, { currentPresenter: presenter });
    await ctx.scheduler.runAfter(400, internal.meeting.refreshMeetingNotes, {
      meetingId: meeting._id,
    });
    return blockId;
  },
});

export const updateBlockMarkings = mutation({
  args: {
    blockId: v.id("meetingBlocks"),
    annotationsJson: v.optional(v.string()),
    stickyNotes: v.optional(
      v.array(
        v.object({
          id: v.string(),
          text: v.string(),
          color: v.string(),
          authorName: v.string(),
          x: v.number(),
          y: v.number(),
        }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const block = await ctx.db.get("meetingBlocks", args.blockId);
    if (!block) throw new ConvexError({ code: "NOT_FOUND", message: "Block not found" });
    await requireEditorRole(ctx, block.workspaceId);
    await ctx.db.patch("meetingBlocks", block._id, {
      ...(args.annotationsJson !== undefined ? { annotationsJson: args.annotationsJson } : {}),
      ...(args.stickyNotes !== undefined ? { stickyNotes: args.stickyNotes } : {}),
    });
  },
});

export const updateBlockContent = mutation({
  args: {
    blockId: v.id("meetingBlocks"),
    title: v.optional(v.string()),
    content: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const block = await ctx.db.get("meetingBlocks", args.blockId);
    if (!block) throw new ConvexError({ code: "NOT_FOUND", message: "Block not found" });
    await requireEditorRole(ctx, block.workspaceId);
    await ctx.db.patch("meetingBlocks", block._id, {
      ...(args.title !== undefined ? { title: args.title.trim() || "Untitled Document" } : {}),
      ...(args.content !== undefined ? { content: args.content } : {}),
    });
  },
});

export const deleteBlock = mutation({
  args: { blockId: v.id("meetingBlocks") },
  handler: async (ctx, args) => {
    const block = await ctx.db.get("meetingBlocks", args.blockId);
    if (!block) return;
    await requireEditorRole(ctx, block.workspaceId);
    if (block.fileStorageId) {
      await ctx.storage.delete(block.fileStorageId).catch(() => {});
    }
    await ctx.db.delete("meetingBlocks", block._id);
  },
});

export const updateNotes = mutation({
  args: {
    meetingId: v.id("meetings"),
    notesMarkdown: v.string(),
  },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    await requireEditorRole(ctx, meeting.workspaceId);
    await ctx.db.patch("meetings", meeting._id, {
      notesMarkdown: args.notesMarkdown,
      notesUpdatedAt: Date.now(),
    });
  },
});

export const sendMessage = mutation({
  args: {
    meetingId: v.id("meetings"),
    threadId: v.optional(v.id("meetingThreads")),
    content: v.string(),
    forcePresentAgentId: v.optional(v.id("agents")),
    boardImageDataUrl: v.optional(v.string()),
    canAct: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    const { user } = await requireEditorRole(ctx, meeting.workspaceId);
    const trimmed = args.content.trim();
    if (!trimmed) return;

    const userName = user.name?.trim() || user.email || "Teammate";
    const now = Date.now();

    if (args.threadId) {
      const thread = await ctx.db.get("meetingThreads", args.threadId);
      if (thread && thread.meetingId === meeting._id) {
        await ctx.db.patch("meetingThreads", thread._id, {
          lastMessageAt: now,
          ...(thread.title === "New chat" ? { title: trimmed.slice(0, 48) } : {}),
        });
      }
    }

    await ctx.db.insert("meetingMessages", {
      meetingId: meeting._id,
      threadId: args.threadId,
      workspaceId: meeting.workspaceId,
      sender: { type: "user", userId: user._id, name: userName },
      content: trimmed,
      status: "done",
      createdAt: now,
    });

    const participantAgents = (
      await Promise.all(meeting.participantAgentIds.map((id) => ctx.db.get("agents", id)))
    ).filter((a): a is Doc<"agents"> => a !== null);

    let targets: Doc<"agents">[] = [];
    if (args.forcePresentAgentId) {
      const forced = participantAgents.find((a) => a._id === args.forcePresentAgentId);
      if (forced) targets = [forced];
    } else {
      const mentionedIds = parseMentions(
        trimmed,
        participantAgents.map((a) => ({ id: a._id, name: a.name })),
      );
      if (mentionedIds.length > 0) {
        targets = participantAgents.filter((a) => mentionedIds.includes(a._id));
      } else if (meeting.facilitatorMode) {
        const facilitator =
          participantAgents.find((a) => a._id === meeting.facilitatorAgentId) ?? participantAgents[0];
        if (facilitator) targets = [facilitator];
      }
    }

    const shouldPresent = Boolean(args.forcePresentAgentId) || isPresentIntent(trimmed);

    for (let i = 0; i < targets.length; i++) {
      const agent = targets[i];
      const replyId = await ctx.db.insert("meetingMessages", {
        meetingId: meeting._id,
        threadId: args.threadId,
        workspaceId: meeting.workspaceId,
        sender: { type: "agent", agentId: agent._id, name: agent.name },
        content: "",
        status: "pending",
        createdAt: now + i + 1,
      });
      await ctx.scheduler.runAfter(i * 150, internal.meeting.runAgentTurn, {
        meetingId: meeting._id,
        agentId: agent._id,
        messageId: replyId,
        presentMode: shouldPresent,
        canAct: Boolean(args.canAct),
        boardImageDataUrl: args.boardImageDataUrl,
      });
    }
  },
});

export const stopMessage = mutation({
  args: { messageId: v.id("meetingMessages") },
  handler: async (ctx, args) => {
    const msg = await ctx.db.get("meetingMessages", args.messageId);
    if (!msg) return;
    await requireEditorRole(ctx, msg.workspaceId);
    if (msg.status === "pending" || msg.status === "streaming") {
      await ctx.db.patch("meetingMessages", msg._id, { status: "stopped" });
    }
  },
});

export const clearAndArchive = mutation({
  args: { meetingId: v.id("meetings") },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting not found" });
    const { user } = await requireEditorRole(ctx, meeting.workspaceId);

    const rawBlocks = await ctx.db
      .query("meetingBlocks")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    rawBlocks.sort((a, b) => a.createdAt - b.createdAt);

    const blocks = await Promise.all(
      rawBlocks.map(async (b) => ({
        ...b,
        resolvedFileUrl: b.fileStorageId ? await ctx.storage.getUrl(b.fileStorageId) : null,
      })),
    );

    const messages = await ctx.db
      .query("meetingMessages")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    messages.sort((a, b) => a.createdAt - b.createdAt);

    const hasContent =
      blocks.length > 0 ||
      messages.some((m) => m.sender.type !== "system" && m.content.trim().length > 0) ||
      meeting.notesMarkdown.trim().length > 0;

    if (hasContent) {
      const participantNamesSet = new Set<string>();
      for (const b of blocks) participantNamesSet.add(b.presenter.name);
      for (const m of messages) {
        if (m.sender.type !== "system") participantNamesSet.add(m.sender.name);
      }

      const blockExcerpt = blocks
        .slice(0, 6)
        .map((b) => `• [${b.presenter.name}] ${b.title}: ${b.content.replace(/\s+/g, " ").slice(0, 140)}`)
        .join("\n");
      const chatExcerpt = messages
        .filter((m) => m.sender.type !== "system" && m.content.trim())
        .slice(-4)
        .map((m) => `${m.sender.type === "system" ? "System" : m.sender.name}: ${m.content.replace(/\s+/g, " ").slice(0, 120)}`)
        .join("\n");

      const excerptSummary = [blockExcerpt, chatExcerpt].filter(Boolean).join("\n\n") || "Empty session";

      await ctx.db.insert("meetingVault", {
        workspaceId: meeting.workspaceId,
        title: meeting.title || "Meeting Room",
        groundingPrompt: meeting.groundingPrompt,
        notesMarkdown: meeting.notesMarkdown,
        excerptSummary,
        participantNames: [...participantNamesSet],
        blockCount: blocks.length,
        messageCount: messages.filter((m) => m.sender.type !== "system").length,
        archivedAt: Date.now(),
        archivedBy: user._id,
      });
    }

    for (const b of blocks) {
      if (b.fileStorageId) {
        await ctx.storage.delete(b.fileStorageId).catch(() => {});
      }
      await ctx.db.delete("meetingBlocks", b._id);
    }
    for (const m of messages) {
      await ctx.db.delete("meetingMessages", m._id);
    }
    const threads = await ctx.db
      .query("meetingThreads")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    for (const t of threads) {
      await ctx.db.delete("meetingThreads", t._id);
    }
    const views = await ctx.db
      .query("meetingViews")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    for (const vRow of views) {
      await ctx.db.delete("meetingViews", vRow._id);
    }

    await ctx.db.patch("meetings", meeting._id, {
      notesMarkdown: "",
      notesUpdatedAt: undefined,
      currentPresenter: undefined,
    });

    if (hasContent) {
      await ctx.db.insert("meetingMessages", {
        meetingId: meeting._id,
        workspaceId: meeting.workspaceId,
        sender: { type: "system" },
        content: "Board and chat cleared — meeting notes & excerpt saved to Meeting Room Vault.",
        status: "done",
        createdAt: Date.now(),
      });
    }
  },
});

export const deleteVaultEntry = mutation({
  args: { vaultId: v.id("meetingVault") },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get("meetingVault", args.vaultId);
    if (!entry) return;
    await requireEditorRole(ctx, entry.workspaceId);
    await ctx.db.delete("meetingVault", entry._id);
  },
});

/* ---------------- Internal Queries / Mutations / Actions ---------------- */

export const getAgentTurnContext = internalQuery({
  args: { meetingId: v.id("meetings"), agentId: v.id("agents"), messageId: v.id("meetingMessages") },
  handler: async (ctx, args) => {
    const [meeting, agent, message] = await Promise.all([
      ctx.db.get("meetings", args.meetingId),
      ctx.db.get("agents", args.agentId),
      ctx.db.get("meetingMessages", args.messageId),
    ]);
    if (!meeting || !agent || !message || message.status !== "pending") return null;

    const rawBlocks = await ctx.db
      .query("meetingBlocks")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    rawBlocks.sort((a, b) => a.createdAt - b.createdAt);

    const blocks = await Promise.all(
      rawBlocks.map(async (b) => ({
        ...b,
        resolvedFileUrl: b.fileStorageId ? await ctx.storage.getUrl(b.fileStorageId) : null,
      })),
    );

    const messages = await ctx.db
      .query("meetingMessages")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    messages.sort((a, b) => a.createdAt - b.createdAt);

    const recentMessages = messages
      .filter(
        (m) =>
          m._id !== message._id &&
          m.threadId === message.threadId &&
          m.sender.type !== "system" &&
          m.content.trim().length > 0,
      )
      .slice(-24);

    return { meeting, agent, blocks: blocks.slice(-12), recentMessages };
  },
});

export const writeAgentProgress = internalMutation({
  args: {
    messageId: v.id("meetingMessages"),
    content: v.string(),
    status: v.optional(
      v.union(v.literal("streaming"), v.literal("done"), v.literal("error")),
    ),
    error: v.optional(v.string()),
    linkedBlockId: v.optional(v.id("meetingBlocks")),
  },
  handler: async (ctx, args) => {
    const msg = await ctx.db.get("meetingMessages", args.messageId);
    if (!msg || msg.status === "stopped") return false;
    await ctx.db.patch("meetingMessages", msg._id, {
      content: args.content,
      ...(args.status ? { status: args.status } : {}),
      ...(args.error !== undefined ? { error: args.error } : {}),
      ...(args.linkedBlockId ? { linkedBlockId: args.linkedBlockId } : {}),
    });
    return true;
  },
});

export const insertAgentBlock = internalMutation({
  args: {
    meetingId: v.id("meetings"),
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    agentName: v.string(),
    title: v.string(),
    kind: v.union(v.literal("markdown"), v.literal("html")),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const presenter = { type: "agent" as const, agentId: args.agentId, name: args.agentName };
    const blockId = await ctx.db.insert("meetingBlocks", {
      meetingId: args.meetingId,
      workspaceId: args.workspaceId,
      presenter,
      title: args.title.trim() || `${args.agentName}'s Idea`,
      kind: args.kind,
      content: args.content,
      createdAt: Date.now(),
    });
    await ctx.db.patch("meetings", args.meetingId, { currentPresenter: presenter });
    return blockId;
  },
});

export const addAgentAnnotation = internalMutation({
  args: {
    blockId: v.id("meetingBlocks"),
    annotationJson: v.string(),
  },
  handler: async (ctx, args) => {
    const block = await ctx.db.get("meetingBlocks", args.blockId);
    if (!block) return;
    let existing: unknown[] = [];
    try {
      const parsed = JSON.parse(block.annotationsJson || "[]");
      if (Array.isArray(parsed)) existing = parsed;
    } catch {
      existing = [];
    }
    const item = JSON.parse(args.annotationJson);
    await ctx.db.patch("meetingBlocks", block._id, {
      annotationsJson: JSON.stringify([...existing, item]),
    });
  },
});

export const runAgentTurn = internalAction({
  args: {
    meetingId: v.id("meetings"),
    agentId: v.id("agents"),
    messageId: v.id("meetingMessages"),
    presentMode: v.boolean(),
    canAct: v.optional(v.boolean()),
    boardImageDataUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const data = await ctx.runQuery(internal.meeting.getAgentTurnContext, {
      meetingId: args.meetingId,
      agentId: args.agentId,
      messageId: args.messageId,
    });
    if (!data) return;

    const { meeting, agent, blocks, recentMessages } = data;
    const boardSummary =
      blocks.length === 0
        ? "(Board is currently empty.)"
        : blocks
            .map((b, idx) => {
              const cleaned =
                b.kind === "html"
                  ? b.content
                      .replace(/<style[\s\S]*?<\/style>/gi, "")
                      .replace(/<script[\s\S]*?<\/script>/gi, "")
                      .replace(/\s+/g, " ")
                      .trim()
                  : b.content;
              return `Block ${idx + 1} [${b.presenter.name} — ${b.kind}]: "${b.title}"\n${cleaned.slice(0, 1200)}`;
            })
            .join("\n\n---\n\n");

    const systemParts = [
      `You are ${agent.name}${agent.description ? `, ${agent.description}` : ""}.`,
      agent.instructions ? `Your core persona:\n${agent.instructions}` : "",
      `## Temporary Meeting Room (Zero Long-Term Memory)`,
      `You are in a live, temporary brainstorming Meeting Room with humans and teammates. Do not claim to save long-term memory.`,
      meeting.agenda?.trim()
        ? `## Meeting Agenda & Goals:\n${meeting.agenda.trim()}`
        : "",
      meeting.participantsNote?.trim()
        ? `## Attendees / Participants in the Room:\n${meeting.participantsNote.trim()}`
        : "",
      meeting.groundingPrompt.trim()
        ? `## Meeting Grounding Prompt (Temporary Context):\n${meeting.groundingPrompt.trim()}`
        : "",
      meeting.facilitatorMode
        ? `## Facilitator Mode is ON:\nHelp keep turns structured, surface open decisions, and summarize key agreements concisely.`
        : "",
      `## Current Scrolling Board Content:\n${boardSummary}`,
      args.presentMode
        ? `## Your Turn to Present:\nThe team asked you to present an idea or prototype on the center Board! Call the \`present_on_board\` tool FIRST with a clear title, kind ('markdown' or 'html'), and rich content, and then reply briefly in Team Chat (1-2 sentences) introducing what you put on the board.`
        : `## How to Participate:\n- Keep Team Chat replies concise and conversational.\n- Only call \`present_on_board\` if presenting a structured idea, diagram, or HTML prototype adds real value to the center Board.\n- If Facilitator Mode is on and you were NOT directly addressed and have nothing useful to add, reply with exactly ${NO_REPLY}.`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const chatHistory: ChatMessage[] = [
      { role: "system", content: systemParts },
      ...recentMessages.map((m, idx) => {
        if (m.sender.type === "agent" && m.sender.agentId === agent._id) {
          return { role: "assistant" as const, content: m.content };
        }
        const label = m.sender.type === "system" ? "System" : m.sender.name;
        const isLastUser = idx === recentMessages.length - 1 && m.sender.type === "user";
        return {
          role: "user" as const,
          content: `[${label}]: ${m.content}`,
          ...(isLastUser && args.boardImageDataUrl ? { imageDataUrl: args.boardImageDataUrl } : {}),
        };
      }),
    ];

    const modelSpec = agent.model === "pro" ? MODEL_IDS.pro : MODEL_IDS.lite;
    const tools: GatewayTool[] | undefined = args.canAct
      ? [PRESENT_TOOL, ANNOTATE_TOOL]
      : args.presentMode
        ? [PRESENT_TOOL]
        : undefined;
    let linkedBlockId: Id<"meetingBlocks"> | undefined;

    try {
      const apiKey = await resolveOpenAiKey(ctx);
      let acc = "";
      const toolCalls: ToolCall[] = [];

      for await (const chunk of streamChat(modelSpec, chatHistory, tools, apiKey)) {
        const delta = chunk.choices?.[0]?.delta;
        if (delta?.content) {
          acc += delta.content;
          if (!NO_REPLY.startsWith(acc.trim())) {
            const keepGoing = await ctx.runMutation(internal.meeting.writeAgentProgress, {
              messageId: args.messageId,
              content: acc,
              status: "streaming",
            });
            if (!keepGoing) return;
          }
        }
        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            const existing = toolCalls[tc.index] ?? {
              id: tc.id ?? `call_${tc.index}`,
              type: "function" as const,
              function: { name: "", arguments: "" },
            };
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.function.name += tc.function.name;
            if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
            toolCalls[tc.index] = existing;
          }
        }
      }

      if (toolCalls.length > 0) {
        const toolResults: ChatMessage[] = [];
        for (const call of toolCalls) {
          if (call.function.name === "present_on_board") {
            let parsed: { title?: string; kind?: "markdown" | "html"; content?: string } = {};
            try {
              parsed = JSON.parse(call.function.arguments || "{}");
            } catch {
              parsed = { title: `${agent.name}'s Idea`, kind: "markdown", content: call.function.arguments };
            }
            const kind = parsed.kind === "html" ? "html" : "markdown";
            linkedBlockId = await ctx.runMutation(internal.meeting.insertAgentBlock, {
              meetingId: meeting._id,
              workspaceId: meeting.workspaceId,
              agentId: agent._id,
              agentName: agent.name,
              title: parsed.title || `${agent.name}'s Presentation`,
              kind,
              content: parsed.content || "",
            });
            toolResults.push({
              role: "tool",
              tool_call_id: call.id,
              content: JSON.stringify({ ok: true, blockId: linkedBlockId }),
            });
          } else if (call.function.name === "annotate_board") {
            let parsed: {
              blockNumber?: number;
              type?: "rect" | "circle" | "arrow" | "line" | "stamp";
              x1?: number;
              y1?: number;
              x2?: number;
              y2?: number;
              color?: string;
              emoji?: string;
            } = {};
            try {
              parsed = JSON.parse(call.function.arguments || "{}");
            } catch {
              parsed = {};
            }
            const idx = Math.max(0, Math.min(blocks.length - 1, (parsed.blockNumber ?? blocks.length) - 1));
            const targetBlock = blocks[idx];
            if (targetBlock) {
              const ann =
                parsed.type === "stamp"
                  ? {
                      id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      type: "stamp",
                      x: parsed.x1 ?? 0.5,
                      y: parsed.y1 ?? 0.5,
                      emoji: parsed.emoji || "👍",
                    }
                  : {
                      id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      type: parsed.type || "rect",
                      x1: parsed.x1 ?? 0.2,
                      y1: parsed.y1 ?? 0.2,
                      x2: parsed.x2 ?? 0.8,
                      y2: parsed.y2 ?? 0.5,
                      strokeColor: parsed.color || "#ef4444",
                      fillColor: null,
                      strokeWidth: 6,
                    };
              await ctx.runMutation(internal.meeting.addAgentAnnotation, {
                blockId: targetBlock._id,
                annotationJson: JSON.stringify(ann),
              });
              toolResults.push({
                role: "tool",
                tool_call_id: call.id,
                content: JSON.stringify({ ok: true, blockId: targetBlock._id }),
              });
            } else {
              toolResults.push({
                role: "tool",
                tool_call_id: call.id,
                content: JSON.stringify({ ok: false, error: "No target block found on board" }),
              });
            }
          }
        }

        if (!acc.trim()) {
          const followUp: ChatMessage[] = [
            ...chatHistory,
            { role: "assistant", content: acc, tool_calls: toolCalls },
            ...toolResults,
          ];
          for await (const chunk of streamChat(modelSpec, followUp, undefined, apiKey)) {
            const delta = chunk.choices?.[0]?.delta?.content;
            if (delta) {
              acc += delta;
              const keepGoing = await ctx.runMutation(internal.meeting.writeAgentProgress, {
                messageId: args.messageId,
                content: acc,
                status: "streaming",
                linkedBlockId,
              });
              if (!keepGoing) return;
            }
          }
        }
      }

      const finalContent = acc.trim() === NO_REPLY ? "" : acc.trim() || (linkedBlockId ? "I've added my presentation to the board." : "");
      await ctx.runMutation(internal.meeting.writeAgentProgress, {
        messageId: args.messageId,
        content: finalContent,
        status: "done",
        linkedBlockId,
      });

      if (finalContent || linkedBlockId) {
        await ctx.scheduler.runAfter(500, internal.meeting.refreshMeetingNotes, {
          meetingId: meeting._id,
        });
      }
    } catch (err) {
      await ctx.runMutation(internal.meeting.writeAgentProgress, {
        messageId: args.messageId,
        content: "",
        status: "error",
        error: err instanceof Error ? err.message : "Agent turn failed",
      });
    }
  },
});

export const getNotesContext = internalQuery({
  args: { meetingId: v.id("meetings") },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) return null;
    const rawBlocks = await ctx.db
      .query("meetingBlocks")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    rawBlocks.sort((a, b) => a.createdAt - b.createdAt);

    const blocks = await Promise.all(
      rawBlocks.map(async (b) => ({
        ...b,
        resolvedFileUrl: b.fileStorageId ? await ctx.storage.getUrl(b.fileStorageId) : null,
      })),
    );
    const messages = await ctx.db
      .query("meetingMessages")
      .withIndex("by_meeting", (q) => q.eq("meetingId", meeting._id))
      .collect();
    messages.sort((a, b) => a.createdAt - b.createdAt);
    return {
      meeting,
      blocks: blocks.slice(-15),
      messages: messages.filter((m) => m.sender.type !== "system" && m.content.trim()).slice(-20),
    };
  },
});

export const saveAutoNotes = internalMutation({
  args: { meetingId: v.id("meetings"), notesMarkdown: v.string() },
  handler: async (ctx, args) => {
    const meeting = await ctx.db.get("meetings", args.meetingId);
    if (!meeting) return;
    await ctx.db.patch("meetings", meeting._id, {
      notesMarkdown: args.notesMarkdown,
      notesUpdatedAt: Date.now(),
    });
  },
});

export const refreshMeetingNotes = internalAction({
  args: { meetingId: v.id("meetings") },
  handler: async (ctx, args) => {
    const data = await ctx.runQuery(internal.meeting.getNotesContext, { meetingId: args.meetingId });
    if (!data) return;
    if (data.blocks.length === 0 && data.messages.length === 0) return;

    const blocksText = data.blocks
      .map((b, i) => `${i + 1}. [${b.presenter.name}] ${b.title}: ${b.content.slice(0, 400)}`)
      .join("\n");
    const chatText = data.messages
      .map((m) => `${m.sender.type === "system" ? "System" : m.sender.name}: ${m.content.slice(0, 250)}`)
      .join("\n");

    const messages: ChatMessage[] = [
      {
        role: "system",
        content:
          "You are an automatic Meeting Scribe. Produce concise, clean markdown meeting notes with 3 short sections: **Topic & Goal**, **Key Ideas & Decisions**, and **Action Items**. Keep it scannable and accurate to what was actually presented or discussed.",
      },
      {
        role: "user",
        content: [
          data.meeting.agenda ? `Agenda: ${data.meeting.agenda}` : "",
          data.meeting.participantsNote ? `Participants: ${data.meeting.participantsNote}` : "",
          data.meeting.groundingPrompt ? `Grounding Prompt: ${data.meeting.groundingPrompt}` : "",
          blocksText ? `Board Presentations:\n${blocksText}` : "",
          chatText ? `Recent Team Chat:\n${chatText}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ];

    try {
      const apiKey = await resolveOpenAiKey(ctx);
      let notes = "";
      for await (const chunk of streamChat(MODEL_IDS.lite, messages, undefined, apiKey)) {
        const delta = chunk.choices?.[0]?.delta?.content;
        if (delta) notes += delta;
      }
      if (notes.trim()) {
        await ctx.runMutation(internal.meeting.saveAutoNotes, {
          meetingId: args.meetingId,
          notesMarkdown: notes.trim(),
        });
      }
    } catch {
      // Non-fatal if background auto-notes fail.
    }
  },
});
