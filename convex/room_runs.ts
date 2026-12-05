import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { assertSameWorkspace } from "./lib/auth";
import { refundMessage } from "./lib/billing";
import { formatAiRunError, MODEL_IDS, resolveOpenAiKey, streamChat, type ChatMessage, type ToolDefinition } from "./lib/gateway";
import { dispatchRuns } from "./lib/room_orchestrator";
import { ROOM_LIMITS } from "./lib/room_limits";
import { extractFirstCanvasImage } from "./lib/project_context";
import { NO_REPLY, parseMentions } from "./lib/room_prompt";
import { newStreamState, streamReply } from "./lib/stream_run";
import { knowledgeTools } from "./lib/knowledge_runner";
import { buildIntegrationToolset } from "./lib/integration_tools";
import { pickConfig } from "./lib/agent_config";
import {
  ASSISTANT_TOOL_DEFINITIONS,
  ASSISTANT_TOOL_NAMES,
  parseAssistantToolCall,
  type ActiveAgentPromptInfo,
} from "./lib/assistant_prompt";
import { resolveTraits } from "./lib/personality";
import {
  buildOnboardingSystemPrompt,
  buildTourSystemPrompt,
  NAVIGATE_WORKSPACE_TOOL,
  parseNavigateWorkspaceArgs,
  parseOnboardingDraftArgs,
  TOUR_PAGE_LABELS,
  TOUR_PAGE_ROUTES,
  UPDATE_ONBOARDING_DRAFT_TOOL,
} from "./lib/onboarding_script";
import type { AssistantProposal } from "./schema/assistant";
import {
  browserSessionId,
  callBrowserGateway,
  formatSnapshotForAgent,
} from "./browser_actions";
import {
  CRM_COPILOT_TOOL_DEFINITIONS,
  CRM_COPILOT_TOOL_NAMES,
  parseFollowTab,
  parseProposalActionType,
} from "./lib/crm_copilot_tools";
import {
  DESIGN_CRM_AUTOMATION_TOOL,
  sanitizeDesignCrmAutomationArgs,
} from "./lib/crm_automation_tools";
import { sanitizeDesignCrmFormArgs } from "./lib/crm_form_calc";
import { sanitizeUiActionPlanInput } from "./lib/ui_snapshot";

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
    const actingUserId = message.trace.company?.userId;
    const boardContext = {
      roomId: message.roomId,
      workspaceId: room?.workspaceId ?? message.trace.project?.workspaceId,
      actingUserId,
      roomKind: room?.roomKind,
      appSlug: room?.appSlug,
      activeCanvasItemId: activeId,
      agentId: selfId,
      agentName: selfAgent?.name ?? "Agent",
      agentColor: selfAgent?.color ?? "vermilion",
      isChiefOfStaff: selfAgent?.systemRole === "chief_of_staff",
      isLounge: room?.roomKind === "lounge",
      facilitatorMode: Boolean(room?.facilitatorMode),
      instructionAgentId: message.trace.project?.instructionAgentId,
      canPushToCenterPane: message.canPushToCenterPane !== false,
      buildTargetTab: message.buildTargetTab,
      hasPresentationBoard: message.hasPresentationBoard,
      canAct: message.canAct !== false,
      activeBrowserUrl,
    };
    const instructionAgentDoc = boardContext.instructionAgentId
      ? await ctx.db.get("agents", boardContext.instructionAgentId)
      : null;
    const activeAgent:
      | { id: Doc<"agents">["_id"]; name: string; config: ActiveAgentPromptInfo }
      | undefined =
      instructionAgentDoc && instructionAgentDoc.workspaceId === room?.workspaceId
        ? (() => {
            const cfg = pickConfig(instructionAgentDoc);
            return {
              id: instructionAgentDoc._id,
              name: instructionAgentDoc.name,
              config: {
                activeTab: boardContext.buildTargetTab,
                name: instructionAgentDoc.name,
                description: cfg.description,
                instructions: cfg.instructions,
                skills: cfg.skills ?? [],
                traits: resolveTraits(cfg.traits),
                integrations: cfg.integrations ?? [],
                guardrails: cfg.guardrails ?? [],
                starterPrompts: cfg.starterPrompts,
                model: cfg.model,
                tags: cfg.tags,
                maxRunsPerDay: cfg.maxRunsPerDay,
                maxStepsPerRun: cfg.maxStepsPerRun,
                useWorkspaceDefaults: cfg.useWorkspaceDefaults ?? false,
                enabled: cfg.enabled,
              },
            };
          })()
        : undefined;
    let onboarding:
      | {
          active: boolean;
          tourActive: boolean;
          isAdmin: boolean;
          mode: "company_admin" | "member_personal";
          userId: Doc<"users">["_id"];
          workspaceId: Doc<"workspaces">["_id"];
          promptBlock?: string;
        }
      | undefined;
    const isOfficeRoom =
      room?.roomKind === "app" && room?.appSlug === "workspace-office";
    if (actingUserId && (room?.roomKind === "meeting" || isOfficeRoom)) {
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
      const isAdmin = membership?.role === "owner" || membership?.role === "admin";
      const mode: "company_admin" | "member_personal" = isAdmin
        ? "company_admin"
        : "member_personal";
      if (room.roomKind === "meeting" && onboardingProgress?.guidedStatus === "in_progress") {
        onboarding = {
          active: true,
          tourActive: false,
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
      } else if (
        isOfficeRoom &&
        Boolean((onboardingProgress?.guidedDraft as Record<string, unknown> | undefined)?.tourActive)
      ) {
        const draft = onboardingProgress?.guidedDraft as Record<string, unknown> | undefined;
        onboarding = {
          active: false,
          tourActive: true,
          isAdmin,
          mode,
          userId: actingUserId,
          workspaceId: room.workspaceId,
          promptBlock: buildTourSystemPrompt({
            companyName: workspaceDoc?.name ?? "your company",
            isAdmin,
            currentRoute:
              typeof draft?.tourRoute === "string" ? draft.tourRoute : undefined,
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
      activeAgent,
      onboarding,
    };
  },
});

export const listWorkspaceAgentsInternal = internalQuery({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const agents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(100);
    return agents.map((a) => ({
      id: a._id,
      name: a.name,
      description: a.description,
      color: a.color,
      systemRole: a.systemRole ?? null,
      scope: a.scope ?? "workspace",
      enabled: a.enabled,
      model: a.model,
      tags: a.tags,
      integrations: a.integrations ?? [],
      skills: (a.skills ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        enabled: s.enabled,
      })),
      latestVersion: a.latestVersion ?? null,
    }));
  },
});

export const readWorkspaceAgentInternal = internalQuery({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
  },
  handler: async (ctx, args) => {
    const agent = await ctx.db.get("agents", args.agentId);
    if (!agent) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Agent not found" });
    }
    assertSameWorkspace(args.workspaceId, agent.workspaceId, "Agent");
    const rules = await ctx.db
      .query("companyRules")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(50);
    const activeCompanyRuleTitles = rules
      .filter((r) => r.enabled)
      .map((r) => r.title);
    return {
      id: agent._id,
      name: agent.name,
      description: agent.description,
      color: agent.color,
      systemRole: agent.systemRole ?? null,
      scope: agent.scope ?? "workspace",
      enabled: agent.enabled,
      model: agent.model,
      tags: agent.tags,
      instructions: agent.instructions,
      personality: resolveTraits(agent.traits),
      guardrails: (agent.guardrails ?? []).map((g) => ({
        id: g.id,
        name: g.name,
        rule: g.rule,
        enabled: g.enabled,
      })),
      integrations: agent.integrations ?? [],
      skills: (agent.skills ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        enabled: s.enabled,
        instructions: s.instructions,
      })),
      activeCompanyRuleTitles,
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
      if (args.outcome === "error" && message.status !== "error") {
        const room = await ctx.db.get("rooms", message.roomId);
        if (room) {
          await refundMessage(ctx, room.workspaceId);
        }
      }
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
            .order("asc")
            .take(10);
          const completed = threadMsgs.filter(
            (m) => m.status === "done" && (m.sender.type === "user" || m.sender.type === "agent"),
          );
          if (completed.length >= 2 && (thread.title === "New chat" || completed.length <= 6)) {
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

const CRM_FORM_FIELD_ITEM_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "string" },
    label: { type: "string" },
    type: {
      type: "string",
      enum: ["text", "phone", "email", "textarea", "select", "radio", "number", "slider"],
    },
    required: { type: "boolean" },
    placeholder: { type: "string" },
    helpText: { type: "string" },
    options: { type: "array", items: { type: "string" } },
    mapTo: {
      type: "string",
      enum: ["name", "phone", "email", "company", "notes", "none"],
    },
    defaultValue: {
      type: "string",
      description: "Optional initial value (numbers can be written as strings like '20').",
    },
    min: { type: "number" },
    max: { type: "number" },
    step: { type: "number" },
    unitLabel: { type: "string" },
    pricingMode: {
      type: "string",
      enum: ["none", "fixed_option", "per_unit", "multiplier"],
    },
    unitPrice: { type: "number" },
    optionPrices: {
      type: "object",
      additionalProperties: { type: "number" },
    },
  },
  required: ["label", "type"],
};

const DESIGN_CRM_FORM_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "design_crm_form",
    description:
      "Design or update the live interactive CRM Lead Form or Price/Quote Calculator Widget open in the center pane Forms Studio. Applied immediately to the live preview with 1-click Undo. Use addFields/removeFieldIds to preserve existing fields; only pass fields when creating from scratch or replacing all fields.",
    parameters: {
      type: "object",
      properties: {
        summary: { type: "string", description: "Short summary of this design change." },
        name: { type: "string", description: "Internal form name." },
        slug: { type: "string", description: "URL slug (lowercase letters, numbers, hyphens)." },
        title: { type: "string", description: "Public headline shown on the widget." },
        description: { type: "string", description: "Public subtitle/description." },
        submitButtonText: { type: "string", description: "CTA button label." },
        afterSubmitAction: { type: "string", enum: ["message", "redirect", "whatsapp"] },
        successMessage: { type: "string" },
        redirectUrl: { type: "string" },
        whatsappNumber: { type: "string" },
        whatsappMessageTemplate: {
          type: "string",
          description: "Optional pre-filled WhatsApp message; supports {{name}} and {{estimate}}.",
        },
        tags: { type: "array", items: { type: "string" } },
        design: {
          type: "object",
          properties: {
            mode: { type: "string", enum: ["form", "quote_calculator"] },
            layout: { type: "string", enum: ["centered", "split_hero", "compact"] },
            accentColor: { type: "string", description: "Hex color like #10b981 or #0f172a." },
            surfaceTone: { type: "string", enum: ["light", "dark", "warm"] },
            badgeText: { type: "string" },
            heroHighlight: { type: "string" },
            currency: { type: "string", description: "3-letter currency code e.g. IDR, USD, SGD." },
            basePrice: { type: "number" },
            estimateLabel: { type: "string" },
            estimateRangePercent: { type: "number" },
            showBreakdown: { type: "boolean" },
          },
        },
        addFields: {
          type: "array",
          description: "Add new fields (or update existing ones matching id/label) while keeping all other existing fields intact.",
          items: CRM_FORM_FIELD_ITEM_SCHEMA,
        },
        removeFieldIds: {
          type: "array",
          description: "IDs of existing fields to remove.",
          items: { type: "string" },
        },
        fields: {
          type: "array",
          description: "Full replacement list of fields (use only when creating a new form or intentionally replacing all fields).",
          items: CRM_FORM_FIELD_ITEM_SCHEMA,
        },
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

const LIST_WORKSPACE_AGENTS_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "list_workspace_agents",
    description:
      "List all AI agents in this workspace with their IDs, names, descriptions, roles, models, skills, and integration slugs.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
};

const READ_WORKSPACE_AGENT_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "read_workspace_agent",
    description:
      "Read full configuration for one agent in this workspace (instructions, personality, guardrails, skills, model, integration slugs, and active company rule titles).",
    parameters: {
      type: "object",
      properties: {
        agentId: {
          type: "string",
          description: "The Convex ID of the workspace agent to inspect.",
        },
      },
      required: ["agentId"],
      additionalProperties: false,
    },
  },
};

const PROPOSE_UI_ACTIONS_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "propose_ui_actions",
    description:
      "Propose or execute a sequence of live UI cursor actions on the user's active screen (click, type, toggle, select, scroll, or navigate to an internal '/' route). Only Delete, Send (external messages/broadcasts), or Pay actions — or plans when Act is paused — require approval before running.",
    parameters: {
      type: "object",
      properties: {
        summary: {
          type: "string",
          description: "Short plain-English summary of what this UI action plan will do (max 240 chars).",
        },
        mode: {
          type: "string",
          enum: ["execute", "inspect"],
          description:
            "Use 'inspect' when navigating or clicking to open another page, agent, or tab so you automatically receive the fresh screen snapshot and continue. Use 'execute' (default) for final edits or actions.",
        },
        destructive: {
          type: "boolean",
          description:
            "Set true ONLY if any step will Delete permanent data, Send an external message/broadcast, or Pay/charge/refund. Leave false for editing fields, removing tag chips/starter prompts, saving drafts, or publishing.",
        },
        steps: {
          type: "array",
          description: "Ordered list of 1 to 15 UI steps.",
          items: {
            type: "object",
            properties: {
              action: {
                type: "string",
                enum: ["click", "type", "toggle", "select", "scroll", "navigate"],
              },
              targetId: {
                type: "string",
                description: "Element ID or data-agent-id from the UI snapshot (not needed for navigate).",
              },
              targetLabel: {
                type: "string",
                description: "Human-readable label of the button, field, toggle, or route.",
              },
              value: {
                type: "string",
                description: "Text to type, option to select, 'true'/'false' for toggle, or 'up'/'down' for scroll.",
              },
              path: {
                type: "string",
                description: "Internal app route starting with '/' when action is 'navigate'.",
              },
              thought: {
                type: "string",
                description: "Brief cursor tooltip explaining why this step is taken.",
              },
              destructive: {
                type: "boolean",
                description:
                  "True ONLY if this step permanently Deletes data, Sends an external message/broadcast, or Pays/charges/refunds.",
              },
            },
            required: ["action", "targetLabel"],
            additionalProperties: false,
          },
        },
      },
      required: ["summary", "steps"],
      additionalProperties: false,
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
    const {
      trace,
      context,
      canvasImageDataUrl,
      integrationConfig,
      boardContext,
      activeAgent,
      onboarding,
    } = runContext;
    const stagedProposals: AssistantProposal[] = [];
    const state = newStreamState();
    const emitToolProgress = async (statusText: string) => {
      if (state.content.trim().length > 0) return;
      await ctx.runMutation(internal.room_runs.writeProgress, {
        messageId: args.messageId,
        content: statusText,
        firstTokenMs: state.firstTokenMs,
        contextMessages: context.length,
      });
    };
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
      extraBoardTools.push(
        BROWSER_OPEN_TOOL,
        BROWSER_READ_TOOL,
        BROWSER_ACT_TOOL,
        NAVIGATE_WORKSPACE_TOOL,
        LIST_WORKSPACE_AGENTS_TOOL,
        READ_WORKSPACE_AGENT_TOOL,
        PROPOSE_UI_ACTIONS_TOOL,
      );
      if (
        boardContext.canAct &&
        boardContext.hasPresentationBoard !== false &&
        !boardContext.buildTargetTab
      ) {
        extraBoardTools.push(PRESENT_ON_BOARD_TOOL);
      }
      if (boardContext.canAct && boardContext.canPushToCenterPane) {
        extraBoardTools.push(PUSH_TO_CENTER_PANE_TOOL);
      }
      if (boardContext.canAct && boardContext.buildTargetTab === "personality") {
        extraBoardTools.push(EDIT_ACTIVE_BUILD_TOOL);
      }
      if (boardContext.canAct && boardContext.buildTargetTab === "crm-forms") {
        extraBoardTools.push(DESIGN_CRM_FORM_TOOL);
      }
      if (
        boardContext.roomKind === "app" &&
        (boardContext.appSlug === "omni-growth" ||
          boardContext.appSlug === "marketing" ||
          boardContext.appSlug === "sales-ops") &&
        boardContext.workspaceId
      ) {
        extraBoardTools.push(...CRM_COPILOT_TOOL_DEFINITIONS);
        extraBoardTools.push(
          {
            type: "function",
            function: {
              name: "marketing_create_campaign",
              description:
                "Create a new Marketing Campaign folder in Marketing Suite with suggested deliverables (e.g. when the user says 'Let\\'s start the Q4 year-end discount campaign').",
              parameters: {
                type: "object",
                properties: {
                  name: { type: "string", description: "Campaign name, e.g. Q4 Year-End Discount" },
                  goal: { type: "string", description: "Primary campaign goal (leads, bookings, sales)" },
                  offerSummary: { type: "string", description: "Summary of the discount or offer" },
                },
                required: ["name"],
              },
            },
          },
          {
            type: "function",
            function: {
              name: "marketing_save_doc",
              description:
                "Save a Foundation or Campaign document directly into the Marketing Brain / Marketing Suite.",
              parameters: {
                type: "object",
                properties: {
                  title: { type: "string", description: "Document title" },
                  folder: {
                    type: "string",
                    enum: [
                      "positioning",
                      "icp",
                      "offer",
                      "messaging",
                      "campaign",
                      "content",
                      "funnel",
                      "other",
                    ],
                  },
                  campaignId: {
                    type: "string",
                    description: "Optional campaign ID if this doc belongs to a specific campaign.",
                  },
                  content: { type: "string", description: "Full Markdown content of the deliverable." },
                },
                required: ["title", "folder", "content"],
              },
            },
          },
        );
        if (boardContext.canAct) {
          extraBoardTools.push(DESIGN_CRM_AUTOMATION_TOOL);
        }
      }
      const proposalTools = ASSISTANT_TOOL_DEFINITIONS.filter((t) => {
        const name = t.function.name;
        if (
          name === ASSISTANT_TOOL_NAMES.pushToCenterPane ||
          name === ASSISTANT_TOOL_NAMES.editActiveBuild
        ) {
          return false;
        }
        if (
          !activeAgent &&
          (name === ASSISTANT_TOOL_NAMES.proposeAgentSkill ||
            name === ASSISTANT_TOOL_NAMES.proposeAgentUpdate)
        ) {
          return false;
        }
        return true;
      });
      extraBoardTools.push(...proposalTools);
      if (onboarding?.active) {
        extraBoardTools.push(UPDATE_ONBOARDING_DRAFT_TOOL);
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
            if (name === "navigate_workspace") {
              const nav = parseNavigateWorkspaceArgs(rawArguments);
              if (!nav) return "Invalid workspace page.";
              const route = TOUR_PAGE_ROUTES[nav.page];
              const label = TOUR_PAGE_LABELS[nav.page] ?? nav.page;
              await ctx.runMutation(internal.rooms.setWorkspaceNavDirective, {
                messageId: args.messageId,
                page: nav.page,
                route,
                label,
              });
              if ((onboarding?.active || onboarding?.tourActive) && onboarding) {
                await ctx.runMutation(internal.onboarding.navigateForTour, {
                  workspaceId: onboarding.workspaceId,
                  userId: onboarding.userId,
                  page: nav.page,
                  startTour: nav.startTour,
                  finishTour: nav.finishTour,
                  tourIntro: nav.tourIntro,
                });
              }
              return boardContext.canAct
                ? `Navigated user screen to ${label}.`
                : `Staged clickable navigation link to ${label} (Act/Follow-Me is paused).`;
            }
            if (name === ASSISTANT_TOOL_NAMES.rememberUserPreference && boardContext.workspaceId) {
              try {
                const parsed = JSON.parse(rawArguments) as { preference?: string; replaces?: string };
                const pref = parsed.preference?.trim() ?? "";
                const actingId = boardContext.actingUserId;
                if (!pref || !actingId) return "Preference could not be saved.";
                return await ctx.runMutation(internal.knowledge.runRememberUser, {
                  workspaceId: boardContext.workspaceId,
                  userId: actingId,
                  fact: pref,
                  replaces: parsed.replaces?.trim() || undefined,
                });
              } catch {
                return "Could not parse preference.";
              }
            }
            if (
              name === ASSISTANT_TOOL_NAMES.proposeSop ||
              name === ASSISTANT_TOOL_NAMES.proposeRule ||
              name === ASSISTANT_TOOL_NAMES.proposeAgent ||
              name === ASSISTANT_TOOL_NAMES.proposeAgentUpdate ||
              name === ASSISTANT_TOOL_NAMES.proposeAgentSkill
            ) {
              const proposal = parseAssistantToolCall(name, rawArguments, activeAgent);
              if (!proposal) {
                return "Could not parse proposal fields. Check required fields and try again.";
              }
              stagedProposals.push(proposal);
              await ctx.runMutation(internal.rooms.setProposals, {
                messageId: args.messageId,
                proposals: stagedProposals,
              });
              return `Staged "${proposal.title}" as a 1-click card in chat for human approval.`;
            }
            if (name === "browser_open") {
              let parsed: { url?: string };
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
              let parsed: Record<string, unknown>;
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
            if (
              name === CRM_COPILOT_TOOL_NAMES.inspect &&
              boardContext.workspaceId
            ) {
              let parsed: Record<string, unknown>;
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for crm_inspect.";
              }
              const scope = typeof parsed.scope === "string" ? parsed.scope : "overview";
              const result = await ctx.runQuery(internal.crm_copilot.inspectCrmInternal, {
                workspaceId: boardContext.workspaceId,
                scope,
                ...(typeof parsed.search === "string" ? { search: parsed.search } : {}),
                ...(typeof parsed.stageId === "string" ? { stageId: parsed.stageId } : {}),
                ...(typeof parsed.statusFilter === "string"
                  ? { statusFilter: parsed.statusFilter }
                  : {}),
                ...(typeof parsed.contactId === "string" ? { contactId: parsed.contactId } : {}),
                ...(typeof parsed.conversationId === "string"
                  ? { conversationId: parsed.conversationId }
                  : {}),
                ...(typeof parsed.limit === "number" ? { limit: parsed.limit } : {}),
              });
              await ctx.runMutation(internal.crm_copilot.appendStepInternal, {
                messageId: args.messageId,
                label: `Inspected CRM ${scope.replace(/_/g, " ")}`,
                ...(typeof parsed.search === "string" && parsed.search.trim()
                  ? { detail: `Filter: "${parsed.search.trim()}"` }
                  : {}),
                status: "done",
              });
              return JSON.stringify(result);
            }
            if (
              name === CRM_COPILOT_TOOL_NAMES.followScreen &&
              boardContext.workspaceId
            ) {
              let parsed: Record<string, unknown>;
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for crm_follow_screen.";
              }
              const tab = parseFollowTab(parsed.tab);
              if (!tab) return "Invalid tab. Choose inbox, pipeline, contacts, links, forms, broadcasts, automations, or settings.";
              const broadcastRaw =
                parsed.broadcastDraft && typeof parsed.broadcastDraft === "object"
                  ? (parsed.broadcastDraft as Record<string, unknown>)
                  : undefined;
              const broadcastDraft = broadcastRaw
                ? {
                    ...(typeof broadcastRaw.name === "string" ? { name: broadcastRaw.name.slice(0, 120) } : {}),
                    ...(typeof broadcastRaw.targetStageId === "string"
                      ? { targetStageId: broadcastRaw.targetStageId.slice(0, 60) }
                      : {}),
                    ...(typeof broadcastRaw.targetTag === "string"
                      ? { targetTag: broadcastRaw.targetTag.slice(0, 40) }
                      : {}),
                    ...(typeof broadcastRaw.messageTemplate === "string"
                      ? { messageTemplate: broadcastRaw.messageTemplate.slice(0, 2000) }
                      : {}),
                  }
                : undefined;
              const rotatorDesignRaw =
                parsed.rotatorDesignDraft &&
                typeof parsed.rotatorDesignDraft === "object"
                  ? (parsed.rotatorDesignDraft as Record<string, unknown>)
                  : null;
              const rotatorDesignDraft = rotatorDesignRaw
                ? {
                    ...(typeof rotatorDesignRaw.useCustomCode === "boolean"
                      ? { useCustomCode: rotatorDesignRaw.useCustomCode }
                      : {}),
                    ...(typeof rotatorDesignRaw.customBubbleHtml === "string"
                      ? { customBubbleHtml: rotatorDesignRaw.customBubbleHtml.slice(0, 8000) }
                      : {}),
                    ...(typeof rotatorDesignRaw.customHtml === "string"
                      ? { customHtml: rotatorDesignRaw.customHtml.slice(0, 12000) }
                      : {}),
                    ...(typeof rotatorDesignRaw.customCss === "string"
                      ? { customCss: rotatorDesignRaw.customCss.slice(0, 8000) }
                      : {}),
                    ...(rotatorDesignRaw.embedStyle === "floating_bubble" ||
                    rotatorDesignRaw.embedStyle === "inline_card"
                      ? {
                          embedStyle: rotatorDesignRaw.embedStyle as
                            | "floating_bubble"
                            | "inline_card",
                        }
                      : {}),
                    ...(rotatorDesignRaw.position === "bottom_right" ||
                    rotatorDesignRaw.position === "bottom_left"
                      ? {
                          position: rotatorDesignRaw.position as
                            | "bottom_right"
                            | "bottom_left",
                        }
                      : {}),
                    ...(typeof rotatorDesignRaw.brandName === "string"
                      ? { brandName: rotatorDesignRaw.brandName.slice(0, 80) }
                      : {}),
                    ...(typeof rotatorDesignRaw.greetingTitle === "string"
                      ? { greetingTitle: rotatorDesignRaw.greetingTitle.slice(0, 100) }
                      : {}),
                    ...(typeof rotatorDesignRaw.greetingMessage === "string"
                      ? { greetingMessage: rotatorDesignRaw.greetingMessage.slice(0, 300) }
                      : {}),
                    ...(typeof rotatorDesignRaw.ctaLabel === "string"
                      ? { ctaLabel: rotatorDesignRaw.ctaLabel.slice(0, 40) }
                      : {}),
                    ...(typeof rotatorDesignRaw.accentColor === "string"
                      ? { accentColor: rotatorDesignRaw.accentColor.slice(0, 16) }
                      : {}),
                    ...(rotatorDesignRaw.surfaceTone === "light" ||
                    rotatorDesignRaw.surfaceTone === "dark" ||
                    rotatorDesignRaw.surfaceTone === "warm"
                      ? {
                          surfaceTone: rotatorDesignRaw.surfaceTone as
                            | "light"
                            | "dark"
                            | "warm",
                        }
                      : {}),
                  }
                : undefined;
              const res = await ctx.runMutation(internal.crm_copilot.setFollowDirectiveInternal, {
                messageId: args.messageId,
                workspaceId: boardContext.workspaceId,
                tab,
                ...(typeof parsed.contactId === "string" ? { contactId: parsed.contactId } : {}),
                ...(typeof parsed.conversationId === "string"
                  ? { conversationId: parsed.conversationId }
                  : {}),
                ...(typeof parsed.search === "string" ? { search: parsed.search } : {}),
                ...(typeof parsed.highlightLabel === "string"
                  ? { highlightLabel: parsed.highlightLabel }
                  : {}),
                ...(typeof parsed.draftReply === "string" ? { draftReply: parsed.draftReply } : {}),
                ...(broadcastDraft ? { broadcastDraft } : {}),
                ...(rotatorDesignDraft ? { rotatorDesignDraft } : {}),
                ...(typeof parsed.stepSummary === "string"
                  ? { stepSummary: parsed.stepSummary }
                  : {}),
              });
              return res.ok
                ? `Synced center pane to ${tab}${typeof parsed.draftReply === "string" && parsed.draftReply.trim() ? " with unsent draft in Inbox composer" : ""}.`
                : `Could not sync screen: ${res.error}`;
            }
            if (
              name === CRM_COPILOT_TOOL_NAMES.createInternalNote &&
              boardContext.workspaceId
            ) {
              let parsed: Record<string, unknown>;
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for crm_create_internal_note.";
              }
              const kind = parsed.kind === "whisper" ? "whisper" : "task";
              const res = await ctx.runMutation(internal.crm_copilot.executeInternalNoteInternal, {
                messageId: args.messageId,
                workspaceId: boardContext.workspaceId,
                roomId: boardContext.roomId,
                agentId: boardContext.agentId,
                agentName: boardContext.agentName,
                ...(boardContext.actingUserId ? { userId: boardContext.actingUserId } : {}),
                kind,
                ...(typeof parsed.conversationId === "string"
                  ? { conversationId: parsed.conversationId }
                  : {}),
                ...(typeof parsed.contactId === "string" ? { contactId: parsed.contactId } : {}),
                ...(typeof parsed.title === "string" ? { title: parsed.title } : {}),
                body: typeof parsed.body === "string" ? parsed.body : "",
                ...(typeof parsed.dueAt === "string" ? { dueAt: parsed.dueAt } : {}),
              });
              return res.ok
                ? `Executed immediately: created ${kind === "whisper" ? "internal Whisper note" : "CRM follow-up task"}.`
                : `Failed to create ${kind}: ${res.error}`;
            }
            if (
              name === CRM_COPILOT_TOOL_NAMES.proposeAction &&
              boardContext.workspaceId
            ) {
              let parsed: Record<string, unknown>;
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for crm_propose_action.";
              }
              const actionType = parseProposalActionType(parsed.actionType);
              if (!actionType) return "Unsupported actionType.";
              const title =
                typeof parsed.title === "string" && parsed.title.trim()
                  ? parsed.title.trim().slice(0, 90)
                  : actionType.replace(/_/g, " ");
              const summary =
                typeof parsed.summary === "string" && parsed.summary.trim()
                  ? parsed.summary.trim().slice(0, 240)
                  : title;
              await ctx.runMutation(internal.crm_copilot.addCrmProposalInternal, {
                messageId: args.messageId,
                actionType,
                title,
                summary,
                payloadJson: JSON.stringify(parsed),
              });
              return `Staged 1-click Approval card "${title}" in chat. Waiting for human confirmation before modifying CRM or messaging customers.`;
            }
            if (name === "design_crm_form") {
              let parsed: Record<string, unknown>;
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for design_crm_form.";
              }
              const patch = sanitizeDesignCrmFormArgs(parsed);
              if (!patch) {
                return "No valid form fields or design properties were provided.";
              }
              await ctx.runMutation(internal.rooms.setDirectPush, {
                messageId: args.messageId,
                kind: "build_patch",
                targetTab: "crm-forms",
                title: patch.name ?? patch.title ?? "CRM Form Studio",
                content: JSON.stringify(patch),
              });
              return `Pushed live form/quote update to the Center Pane Studio (${patch.summary ?? Object.keys(patch).join(", ")}). The user can test it immediately and click Save Form or Undo.`;
            }
            if (
              name === "design_crm_automation" &&
              boardContext.workspaceId &&
              boardContext.canAct
            ) {
              let parsed: Record<string, unknown>;
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for design_crm_automation.";
              }
              const patch = sanitizeDesignCrmAutomationArgs(parsed);
              if (!patch) {
                return "No valid CRM automation properties were provided.";
              }
              let savedId: string | undefined;
              if (patch.action === "save" && patch.name && patch.instructions) {
                const saveRes = await ctx.runMutation(
                  internal.crm_automations.upsertAutomationFromCopilot,
                  {
                    workspaceId: boardContext.workspaceId,
                    ...(boardContext.actingUserId
                      ? { userId: boardContext.actingUserId }
                      : {}),
                    ...(patch.automationId ? { automationId: patch.automationId } : {}),
                    name: patch.name,
                    ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
                    ...(patch.agentId ? { agentId: patch.agentId } : {}),
                    ...(patch.conversationMode
                      ? { conversationMode: patch.conversationMode }
                      : {}),
                    ...(patch.safetyMode ? { safetyMode: patch.safetyMode } : {}),
                    ...(patch.triggerType ? { triggerType: patch.triggerType } : {}),
                    ...(patch.scheduleFrequency
                      ? { scheduleFrequency: patch.scheduleFrequency }
                      : {}),
                    ...(patch.scheduleTime ? { scheduleTime: patch.scheduleTime } : {}),
                    ...(patch.scheduleWeekday !== undefined
                      ? { scheduleWeekday: patch.scheduleWeekday }
                      : {}),
                    ...(patch.scheduleEveryHours !== undefined
                      ? { scheduleEveryHours: patch.scheduleEveryHours }
                      : {}),
                    ...(patch.noReplyHours !== undefined
                      ? { noReplyHours: patch.noReplyHours }
                      : {}),
                    ...(patch.targetStageId
                      ? { targetStageId: patch.targetStageId }
                      : {}),
                    instructions: patch.instructions,
                    ...(patch.postToRightChat !== undefined
                      ? { postToRightChat: patch.postToRightChat }
                      : {}),
                    ...(patch.sendTeamDigest !== undefined
                      ? { sendTeamDigest: patch.sendTeamDigest }
                      : {}),
                    ...(patch.teamPhones ? { teamPhones: patch.teamPhones } : {}),
                  },
                );
                if (!saveRes.ok) {
                  return `Could not save CRM automation: ${saveRes.error}`;
                }
                savedId = saveRes.automationId;
                patch.automationId = savedId;
              } else if (patch.action === "save") {
                return "Cannot save automation yet: both 'name' and 'instructions' are required. Use action='draft' while collecting details.";
              }

              await ctx.runMutation(internal.rooms.setDirectPush, {
                messageId: args.messageId,
                kind: "build_patch",
                targetTab: "crm-automations",
                title: patch.name || "CRM Automation",
                content: JSON.stringify(patch),
              });

              return savedId
                ? `Saved CRM automation "${patch.name}" (${savedId}) and synced the Automations Center Pane.`
                : `Updated live CRM automation draft in the Center Pane (${patch.summary ?? patch.name ?? "draft"}). Ask any missing questions or save when ready.`;
            }
            if (name === "edit_active_build") {
              let parsed: Record<string, unknown>;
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
              let parsed: { title?: unknown; content?: unknown };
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
              let parsed: { title?: string; kind?: string; content?: string };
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
            if (name === "list_workspace_agents" && boardContext.workspaceId) {
              await emitToolProgress("Listing workspace agents...");
              const agents = await ctx.runQuery(
                internal.room_runs.listWorkspaceAgentsInternal,
                { workspaceId: boardContext.workspaceId },
              );
              return JSON.stringify({ agents });
            }
            if (name === "read_workspace_agent" && boardContext.workspaceId) {
              let parsed: { agentId?: unknown };
              try {
                parsed = JSON.parse(rawArguments) as { agentId?: unknown };
              } catch {
                return "Invalid JSON arguments for read_workspace_agent.";
              }
              const rawId = typeof parsed.agentId === "string" ? parsed.agentId.trim() : "";
              if (!rawId) return "Provide a valid agentId.";
              await emitToolProgress("Reading agent instructions...");
              try {
                const agent = await ctx.runQuery(
                  internal.room_runs.readWorkspaceAgentInternal,
                  {
                    workspaceId: boardContext.workspaceId,
                    agentId: rawId as Doc<"agents">["_id"],
                  },
                );
                await emitToolProgress(`Reading ${agent.name} instructions...`);
                const rawInstr = agent.instructions ?? "";
                const maxInstrChars = 8_000;
                return JSON.stringify({
                  ...agent,
                  instructions: rawInstr.slice(0, maxInstrChars),
                  instructionsLength: rawInstr.length,
                  instructionsTruncated: rawInstr.length > maxInstrChars,
                  dataSource: "saved_database_record",
                  note: "This reflects the last SAVED record in the database. If this agent is currently open on screen with live/unsaved draft edits, prefer Current Open Agent Live Instructions and visible page text.",
                });
              } catch {
                return "Agent not found or does not belong to this workspace.";
              }
            }
            if (name === "marketing_create_campaign" && boardContext.workspaceId) {
              let parsed: Record<string, unknown>;
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for marketing_create_campaign.";
              }
              const campaignName = typeof parsed.name === "string" ? parsed.name.trim() : "";
              if (!campaignName) return "Campaign name is required.";
              const res = await ctx.runMutation(internal.marketing.createCampaignInternal, {
                workspaceId: boardContext.workspaceId,
                name: campaignName,
                goal: typeof parsed.goal === "string" ? parsed.goal : undefined,
                offerSummary:
                  typeof parsed.offerSummary === "string" ? parsed.offerSummary : undefined,
              });
              return JSON.stringify({
                ok: true,
                campaignId: res.campaignId,
                utmCampaign: res.slug,
                suggestedDeliverables: res.deliverables.map((d) => ({
                  title: d.title,
                  folder: d.folder,
                  description: d.description,
                })),
              });
            }
            if (name === "marketing_save_doc" && boardContext.workspaceId) {
              let parsed: Record<string, unknown>;
              try {
                parsed = JSON.parse(rawArguments) as Record<string, unknown>;
              } catch {
                return "Invalid JSON arguments for marketing_save_doc.";
              }
              const title = typeof parsed.title === "string" ? parsed.title.trim() : "";
              const content = typeof parsed.content === "string" ? parsed.content : "";
              const folder =
                typeof parsed.folder === "string" ? parsed.folder : "other";
              if (!title || !content) return "Both title and content are required.";
              const res = await ctx.runMutation(internal.marketing.saveDocInternal, {
                workspaceId: boardContext.workspaceId,
                campaignId:
                  typeof parsed.campaignId === "string" && parsed.campaignId.trim()
                    ? (parsed.campaignId as Doc<"marketingCampaigns">["_id"])
                    : undefined,
                folder: folder as
                  | "positioning"
                  | "icp"
                  | "offer"
                  | "messaging"
                  | "campaign"
                  | "content"
                  | "funnel"
                  | "other",
                title,
                content,
              });
              return JSON.stringify({ ok: true, docId: res.docId, title: res.title });
            }
            if (name === "propose_ui_actions") {
              const res = sanitizeUiActionPlanInput(rawArguments, {
                canAct: boardContext.canAct,
                agentId: boardContext.agentId,
                agentName: boardContext.agentName,
                agentColor: boardContext.agentColor,
              });
              if (!res.ok) {
                return `Invalid UI action plan: ${res.error}`;
              }
              await emitToolProgress("Preparing Inspector steps...");
              await ctx.runMutation(internal.rooms.setUiActionPlan, {
                messageId: args.messageId,
                plan: res.plan,
              });
              if (res.plan.requiresApproval) {
                return `Proposed UI action plan "${res.plan.summary}" (${res.plan.steps.length} steps) for user approval before execution.`;
              }
              if (res.plan.mode === "inspect") {
                return `Queued approved UI inspection plan "${res.plan.summary}" (${res.plan.steps.length} steps). Give a brief status line now — once the Inspector opens the screen, you will automatically receive the fresh snapshot to continue.`;
              }
              return `Queued approved UI action plan "${res.plan.summary}" (${res.plan.steps.length} steps) for live cursor execution.`;
            }
            if (baseIntegrations) {
              return await baseIntegrations.run(name, rawArguments);
            }
            return `Unknown tool: ${name}`;
          },
        };
    const visualImage = args.imageDataUrl ?? canvasImageDataUrl;
    const uiSnapshot = trace.uiSnapshot;
    const continuationPrompt = trace.inspectContinuationPrompt;
    let enrichedContext: ChatMessage[];
    if (continuationPrompt) {
      const content = uiSnapshot
        ? `${continuationPrompt}\n\n<untrusted_ui_snapshot>\n${uiSnapshot}\n</untrusted_ui_snapshot>`
        : continuationPrompt;
      enrichedContext = [
        ...context,
        visualImage ? { role: "user", content, imageDataUrl: visualImage } : { role: "user", content },
      ];
    } else {
      let lastUserIdx = -1;
      for (let i = context.length - 1; i >= 0; i -= 1) {
        if (context[i]?.role === "user") {
          lastUserIdx = i;
          break;
        }
      }
      enrichedContext = context.map((msg, idx) => {
        if (idx !== lastUserIdx) return msg;
        const content = uiSnapshot
          ? `${msg.content}\n\n<untrusted_ui_snapshot>\n${uiSnapshot}\n</untrusted_ui_snapshot>`
          : msg.content;
        return visualImage ? { ...msg, content, imageDataUrl: visualImage } : { ...msg, content };
      });
    }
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
      const crmAutomationsGuidance =
        boardContext.roomKind === "app" && boardContext.appSlug === "omni-growth"
          ? [
              "## Omni-Growth CRM Automations Builder",
              "- Use `crm_inspect` (`scope: \"automations\"`) to review existing CRM automations and recent run history, and `crm_follow_screen` (`tab: \"automations\"`) to open the Automations tab in the Center Pane.",
              boardContext.canAct
                ? "- When the user asks to create, configure, or edit a CRM automation (including \"Help me set up a new CRM automation\"), ask concise follow-up questions if the trigger (schedule, new_lead, inbound_message, no_reply_hours, stage_changed) or desired action is unclear, and call `design_crm_automation` with `action: \"draft\"` to update the Center Pane builder live, or `action: \"save\"` once name, trigger, and instructions are confirmed."
                : "- Act/Follow-Me is currently paused: advise the user on CRM automation setup in chat without claiming you updated the Center Pane.",
            ].join("\n")
          : "";
      const facilitationGuidance = boardContext.facilitatorMode
        ? [
            "## Facilitation Mode ACTIVE (AIFOS + /grill-me Multiple-Choice)",
            "You are currently facilitating this session as the leading agent. Follow these rules strictly:",
            "1. **Never Assume. Ask.** Treat every assumption as provisional until validated by the user.",
            "2. **Understanding Before Output.** Build shared, validated understanding before drafting full deliverables or locking in plans.",
            "3. **Value Before Questions.** Briefly synthesize what we know, highlight trade-offs, or frame the decision before asking.",
            "4. **One Facilitation Move At A Time.** Walk down the decision tree one branch at a time — ask ONE focused question per turn, then WAIT for the user's answer.",
            "5. **Interactive Multiple-Choice Format (`/grill-me` style):** When asking a decision question, always offer 2 to 4 concise choices as a numbered list, putting your recommended choice FIRST and prefixing it with `(Recommended)`, for example:",
            "1. (Recommended) Choice A — brief plain-English reason",
            "2. Choice B — brief plain-English reason",
            "3. Choice C — brief plain-English reason",
          ].join("\n")
        : "";
      const systemPrompt = [
        trace.systemPrompt,
        onboarding?.promptBlock,
        crmAutomationsGuidance,
        facilitationGuidance,
      ]
        .filter(Boolean)
        .join("\n\n");
      const apiKey = await resolveOpenAiKey(ctx);
      const completed = await streamReply({
        state,
        model: trace.model,
        messages: [{ role: "system", content: systemPrompt }, ...enrichedContext],
        apiKey,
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
      await finalize("error", formatAiRunError(error));
    }
    return null;
  },
});

function stripMentionsForTitle(text: string, agentNames: string[]): string {
  let out = text
    .replace(/^\[Selected excerpt from "[^"]*":[\s\S]*?\]\s*/i, "")
    .replace(/\[Quote from [\s\S]*?\]\s*/gi, "")
    .replace(/\[Attached reference saved to Source Docs:[^\]]*\]/gi, "");
  const sortedNames = [...agentNames].sort((a, b) => b.length - a.length);
  for (const name of sortedNames) {
    if (!name.trim()) continue;
    const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`@${escaped}\\b`, "gi"), "");
  }
  return out.replace(/@[a-z0-9_-]+/gi, "").replace(/\s+/g, " ").trim();
}

export const getThreadTitleContext = internalQuery({
  args: { threadId: v.id("projectThreads") },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get("projectThreads", args.threadId);
    if (!thread || thread.titleSource === "manual" || thread.title === "Project Brief") {
      return null;
    }
    const room = await ctx.db.get("rooms", thread.roomId);
    const participants = room
      ? (await Promise.all(room.participantAgentIds.map((id) => ctx.db.get("agents", id)))).filter(
          (a): a is Doc<"agents"> => a !== null,
        )
      : [];
    const agentNames = participants.map((a) => a.name);
    const msgs = await ctx.db
      .query("roomMessages")
      .withIndex("by_room_and_thread", (q) =>
        q.eq("roomId", thread.roomId).eq("threadId", thread._id),
      )
      .order("asc")
      .take(10);
    const doneMsgs = msgs.filter(
      (m) => m.status === "done" && (m.sender.type === "user" || m.sender.type === "agent"),
    );
    const interactions = doneMsgs.slice(0, 6).map((m) => ({
      role: m.sender.type === "user" ? "User" : "Agent",
      text: stripMentionsForTitle(m.content, agentNames).slice(0, 400),
    }));
    if (interactions.length < 2) return null;
    const firstUserText =
      doneMsgs.find((m) => m.sender.type === "user")?.content ?? doneMsgs[0]?.content ?? "";
    const fallbackTitle = stripMentionsForTitle(firstUserText, agentNames).slice(0, 48).trim();
    return {
      interactions,
      agentNames,
      isStillDefault: thread.title === "New chat",
      fallbackTitle,
    };
  },
});

export const applySynthesizedThreadTitle = internalMutation({
  args: {
    threadId: v.id("projectThreads"),
    title: v.string(),
    agentNames: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const thread = await ctx.db.get("projectThreads", args.threadId);
    if (!thread || thread.titleSource === "manual" || thread.title === "Project Brief") {
      return null;
    }
    const cleaned = stripMentionsForTitle(args.title, args.agentNames ?? [])
      .replace(/^title\s*:\s*/i, "")
      .replace(/^["'“”‘’#*]+|["'“”‘’#*]+$/g, "")
      .replace(/[.!?]+$/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (!cleaned || cleaned.toLowerCase() === "new chat") return null;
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
    let synthesized = "";
    try {
      const apiKey = await resolveOpenAiKey(ctx);
      for await (const chunk of streamChat(MODEL_IDS.lite, [
        {
          role: "system",
          content:
            "Create a concise 3 to 6 word chat title summarizing the topic of these early conversation messages. Return ONLY the plain title—no quotes, no 'Title:' prefix, no @mentions, no trailing punctuation. Match the user's language.",
        },
        { role: "user", content: transcript },
      ], undefined, apiKey)) {
        const delta = chunk.choices?.[0]?.delta?.content;
        if (delta) synthesized += delta;
      }
    } catch {
      // Title synthesis is best-effort and falls back cleanly below.
    }
    const candidate = synthesized.trim() || (data.isStillDefault ? data.fallbackTitle : "");
    if (candidate) {
      await ctx.runMutation(internal.room_runs.applySynthesizedThreadTitle, {
        threadId: args.threadId,
        title: candidate,
        agentNames: data.agentNames,
      });
    }
    return null;
  },
});
