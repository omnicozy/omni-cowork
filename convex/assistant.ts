import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireMember } from "./lib/auth";
import { cleanConfig, DEFAULT_CONFIG, pickConfig } from "./lib/agent_config";
import { isChiefOfStaff } from "./lib/chief_of_staff";
import {
  applyAgentProposalToConfig,
  parseDraftSnapshot,
} from "./lib/assistant_agent_patch";
import {
  ASSISTANT_TOOL_DEFINITIONS,
  ASSISTANT_TOOL_NAMES,
  buildAssistantSystemPrompt,
  parseAssistantToolCall,
  type ActiveAgentPromptInfo,
} from "./lib/assistant_prompt";
import { resolveTraits } from "./lib/personality";
import { assertWithinLimit, consumeMessage } from "./lib/billing";
import { RULE_LIMITS } from "./lib/company_rules";
import { MODEL_IDS, type ChatMessage } from "./lib/gateway";
import { newStreamState, streamReply } from "./lib/stream_run";
import { cleanText } from "./lib/validation";
import { runWebTool, WEB_TOOL_DEFINITIONS, WEB_TOOL_NAMES } from "./lib/web_tools";
import {
  buildTourSystemPrompt,
  NAVIGATE_WORKSPACE_TOOL,
  parseNavigateWorkspaceArgs,
} from "./lib/onboarding_script";
import { loadWorkspaceSettings } from "./lib/workspace_settings";
import {
  assistantProposal,
  directPushPayload,
  type AssistantProposal,
  type DirectPushPayload,
} from "./schema/assistant";
import { SOP_LIMITS } from "./sops";

const MAX_MESSAGES_LISTED = 50;
const CONTEXT_MESSAGES = 16;
const MESSAGE_MAX_LEN = 4000;
const AGENT_COLORS = ["vermilion", "teal", "indigo", "amber", "rose", "olive"];

const ONBOARDING_STEP_KEYS = [
  "hire_first_agent",
  "learn_cos",
  "company_info",
  "try_projects",
  "advanced_setup",
] as const;

export const getSetupStatus = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user, membership } = await requireMember(ctx, args.workspaceId);
    const [
      workspace,
      sops,
      rules,
      agents,
      knowledgeDocs,
      rooms,
      checks,
      progress,
    ] = await Promise.all([
      ctx.db.get("workspaces", args.workspaceId),
      ctx.db.query("sops").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("companyRules").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("knowledgeDocs").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("rooms").withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("competencyChecks").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db
        .query("onboardingProgress")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", args.workspaceId).eq("userId", user._id),
        )
        .unique(),
    ]);

    const cos = agents.find((a) => isChiefOfStaff(a));
    const cosName = cos?.name ?? "Chief of Staff";
    const customAgents = agents.filter((a) => !isChiefOfStaff(a));
    const completedManual = new Set(progress?.completedSteps ?? []);
    const skippedManual = new Set(progress?.skippedSteps ?? []);

    const counts = {
      sops: sops.length,
      rules: rules.length,
      agents: customAgents.length,
    };

    const steps = [
      {
        key: "sops",
        label: "Draft your first SOP",
        done: counts.sops > 0,
        route: `/w/${args.workspaceId}/sops`,
        prompt: "Help me draft our first Playbook / SOP.",
      },
      {
        key: "rules",
        label: "Set rules & guardrails",
        done: counts.rules > 0,
        route: `/w/${args.workspaceId}/rules`,
        prompt: "Suggest 3 essential rules and guardrails every AI agent should follow.",
      },
      {
        key: "agents",
        label: "Hire your first AI agent",
        done: counts.agents > 0,
        route: `/w/${args.workspaceId}`,
        prompt: "Help me design and hire our first specialist AI agent.",
      },
    ];

    const hasCompanyInfo =
      counts.sops > 0 || counts.rules > 0 || knowledgeDocs.length > 0;

    const journey = [
      {
        key: "hire_first_agent",
        title: "Hire & tweak your first agent",
        description: "Open Agents Roster to pick a template or draft a specialist with custom instructions.",
        optional: false,
        done: counts.agents > 0 || completedManual.has("hire_first_agent"),
        skipped: skippedManual.has("hire_first_agent"),
        route: `/w/${args.workspaceId}`,
        actionLabel: "Guide me",
        prompt:
          "Walk me through hiring my first specialist AI agent in Agents Roster and show me how to tweak its instructions and tone.",
      },
      {
        key: "learn_cos",
        title: `See how ${cosName} works everywhere`,
        description:
          "Work with your Chief of Staff across Agents Roster, Project Suites, Meeting Room, The Lounge, and the Chrome Side Panel.",
        optional: false,
        done: completedManual.has("learn_cos"),
        skipped: skippedManual.has("learn_cos"),
        route: `/w/${args.workspaceId}`,
        actionLabel: "Quick tour",
        prompt: `Give me a quick 30-second tour of how you (${cosName}) work across The Office (Agents Roster, Project Suites, Meeting Room, The Lounge) and the Chrome Side Panel.`,
      },
      {
        key: "company_info",
        title: "Set up Company Brain",
        description:
          "Add Knowledge & Memory, Playbooks & SOPs, and Rules & Guardrails so your agents know your business.",
        optional: false,
        done: hasCompanyInfo || completedManual.has("company_info"),
        skipped: skippedManual.has("company_info"),
        route: `/w/${args.workspaceId}/knowledge`,
        actionLabel: "Start setup",
        prompt:
          "Help me set up my Company Brain quickly—Knowledge & Memory, Playbooks & SOPs, and Rules & Guardrails. Ask me for my website URL, company profile, or a few quick basics.",
      },
      {
        key: "try_projects",
        title: "Try Project Suites & Meeting Room",
        description:
          "Collaborate with agents in Project Suites (live Docs, Preview, Browser) or host a live session in Meeting Room.",
        optional: false,
        done: rooms.length > 0 || completedManual.has("try_projects"),
        skipped: skippedManual.has("try_projects"),
        route: `/w/${args.workspaceId}/rooms`,
        actionLabel: "Explain suites",
        prompt:
          "Show me how to get the most out of Project Suites (Docs, Live Preview, Browser), Meeting Room, and The Lounge.",
      },
      {
        key: "advanced_setup",
        title: "Governance, Team & Access",
        description:
          "Optional: configure Governance & Checks, invite humans in Team & Access, and review Settings & Billing.",
        optional: true,
        done: checks.length > 0 || completedManual.has("advanced_setup"),
        skipped: skippedManual.has("advanced_setup"),
        route: `/w/${args.workspaceId}/governance`,
        actionLabel: "Learn more",
        prompt:
          "Explain Governance & Checks, Team & Access, and Workspace Settings in plain English, and recommend when I should configure them.",
      },
    ];

    return {
      workspaceName: workspace?.name ?? "Company",
      cosName,
      isAdmin: membership.role === "owner" || membership.role === "admin",
      counts,
      steps,
      journey,
    };
  },
});

export const setOnboardingStepState = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    stepKey: v.string(),
    state: v.union(v.literal("done"), v.literal("skipped"), v.literal("reset")),
  },
  handler: async (ctx, args) => {
    const { user, membership } = await requireMember(ctx, args.workspaceId);
    if (!(ONBOARDING_STEP_KEYS as readonly string[]).includes(args.stepKey)) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Unknown onboarding step" });
    }
    const existing = await ctx.db
      .query("onboardingProgress")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", user._id),
      )
      .unique();
    const completed = new Set(existing?.completedSteps ?? []);
    const skipped = new Set(existing?.skippedSteps ?? []);

    if (args.state === "done") {
      completed.add(args.stepKey);
      skipped.delete(args.stepKey);
    } else if (args.state === "skipped") {
      skipped.add(args.stepKey);
      completed.delete(args.stepKey);
    } else {
      completed.delete(args.stepKey);
      skipped.delete(args.stepKey);
    }

    const patch = {
      completedSteps: [...completed],
      skippedSteps: [...skipped],
      updatedAt: new Date().toISOString(),
    };
    if (existing) {
      await ctx.db.patch("onboardingProgress", existing._id, patch);
    } else {
      await ctx.db.insert("onboardingProgress", {
        workspaceId: args.workspaceId,
        userId: user._id,
        ...patch,
      });
    }
    return null;
  },
});

export const listMessages = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user, membership } = await requireMember(ctx, args.workspaceId);
    const messages = await ctx.db
      .query("assistantMessages")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", user._id),
      )
      .order("desc")
      .take(MAX_MESSAGES_LISTED);
    return messages.reverse();
  },
});

export const send = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    content: v.string(),
    pageContext: v.optional(v.string()),
    agentId: v.optional(v.id("agents")),
    agentTab: v.optional(v.string()),
    draftSnapshot: v.optional(v.string()),
    imageDataUrl: v.optional(v.string()),
    imageAutoCaptured: v.optional(v.boolean()),
    canPushToCenterPane: v.optional(v.boolean()),
    centerPaneLabel: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"assistantMessages">> => {
    const { user, membership } = await requireMember(ctx, args.workspaceId);
    const content = cleanText(args.content, "Message", { min: 1, max: MESSAGE_MAX_LEN });
    const pageContext = args.pageContext?.trim().slice(0, 200) || undefined;
    const centerPaneLabel = args.centerPaneLabel?.trim().slice(0, 120) || undefined;
    const agentTab = args.agentTab?.trim().slice(0, 60) || undefined;
    const draftSnapshot = args.draftSnapshot?.slice(0, 50000) || undefined;
    const rawImage = args.imageDataUrl?.trim();
    const safeImageDataUrl =
      rawImage && rawImage.startsWith("data:image/") && rawImage.length <= 600_000
        ? rawImage
        : undefined;
    let validAgentId: Id<"agents"> | undefined;
    if (args.agentId) {
      const agent = await ctx.db.get("agents", args.agentId);
      if (agent && agent.workspaceId === args.workspaceId) {
        validAgentId = agent._id;
      }
    }
    await consumeMessage(ctx, args.workspaceId);

    await ctx.db.insert("assistantMessages", {
      workspaceId: args.workspaceId,
      userId: user._id,
      role: "user",
      content,
      status: "done",
      pageContext,
      agentId: validAgentId,
      agentTab,
      draftSnapshot,
      imageDataUrl: safeImageDataUrl,
      imageAutoCaptured: safeImageDataUrl ? args.imageAutoCaptured : undefined,
    });

    const assistantId = await ctx.db.insert("assistantMessages", {
      workspaceId: args.workspaceId,
      userId: user._id,
      role: "assistant",
      content: "",
      status: "pending",
      pageContext,
      agentId: validAgentId,
      agentTab,
      draftSnapshot,
      ...(args.canPushToCenterPane !== undefined
        ? { canPushToCenterPane: args.canPushToCenterPane }
        : {}),
      ...(centerPaneLabel ? { centerPaneLabel } : {}),
    });

    await ctx.scheduler.runAfter(0, internal.assistant.run, { messageId: assistantId });
    return assistantId;
  },
});

export const clearHistory = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user, membership } = await requireMember(ctx, args.workspaceId);
    const messages = await ctx.db
      .query("assistantMessages")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", args.workspaceId).eq("userId", user._id),
      )
      .take(200);
    await Promise.all(messages.map((m) => ctx.db.delete("assistantMessages", m._id)));
    return null;
  },
});

export const applyProposal = mutation({
  args: {
    messageId: v.id("assistantMessages"),
    proposalId: v.string(),
    draftOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("assistantMessages", args.messageId);
    if (!message) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Assistant message not found" });
    }
    const { user } = await requireMember(ctx, message.workspaceId);
    if (message.userId !== user._id) {
      throw new ConvexError({ code: "FORBIDDEN", message: "This setup thread belongs to someone else" });
    }
    const proposals = message.proposals ?? [];
    const target = proposals.find((p) => p.id === args.proposalId);
    if (!target) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Proposal not found" });
    }
    if (target.status !== "pending") {
      throw new ConvexError({ code: "BAD_REQUEST", message: "This proposal was already handled" });
    }

    let createdId = "";
    if (target.kind === "create_sop") {
      const department = cleanText(target.subtitle ?? "", "Department", { max: SOP_LIMITS.department });
      createdId = await ctx.db.insert("sops", {
        workspaceId: message.workspaceId,
        title: cleanText(target.title, "Title", { min: 1, max: SOP_LIMITS.title }),
        department: department || undefined,
        status: "draft",
        body: cleanText(target.body, "Procedure", { max: SOP_LIMITS.body }),
      });
    } else if (target.kind === "create_rule") {
      const existing = await ctx.db
        .query("companyRules")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId))
        .take(RULE_LIMITS.maxRules);
      if (existing.length >= RULE_LIMITS.maxRules) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: `You can have up to ${RULE_LIMITS.maxRules} rules.`,
        });
      }
      createdId = await ctx.db.insert("companyRules", {
        workspaceId: message.workspaceId,
        title: cleanText(target.title, "Title", { min: 1, max: RULE_LIMITS.title }),
        text: cleanText(target.body, "Rule", { min: 1, max: RULE_LIMITS.text }),
        enabled: true,
      });
    } else if (target.kind === "create_agent") {
      const existing = await ctx.db
        .query("agents")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId))
        .take(200);
      const customCount = existing.filter((a) => !isChiefOfStaff(a)).length;
      await assertWithinLimit(ctx, message.workspaceId, "agents", customCount);
      const settings = await loadWorkspaceSettings(ctx, message.workspaceId);
      const name = cleanText(target.title, "Agent name", { min: 1, max: 60 });
      let blueprint: {
        skills?: Array<{ name: string; description: string; instructions: string }>;
        guardrails?: Array<{ name: string; rule: string }>;
        personality?: Partial<typeof DEFAULT_CONFIG.traits>;
        starterPrompts?: string[];
        tags?: string[];
      } = {};
      if (target.payloadJson) {
        try {
          blueprint = JSON.parse(target.payloadJson) as typeof blueprint;
        } catch {
          blueprint = {};
        }
      }
      const config = cleanConfig({
        ...DEFAULT_CONFIG,
        useWorkspaceDefaults: true,
        model: settings.defaultModel,
        maxRunsPerDay: settings.defaultMaxRunsPerDay,
        maxStepsPerRun: settings.defaultMaxStepsPerRun,
        description: target.subtitle ?? "",
        instructions: target.body,
        ...(blueprint.personality
          ? {
              traits: {
                formality: 50,
                assertiveness: 50,
                empathy: 50,
                cadenceTags: [],
                memory: "",
                knowledgeBoundaries: "",
                ...DEFAULT_CONFIG.traits,
                ...blueprint.personality,
              },
            }
          : {}),
        ...(blueprint.skills
          ? {
              skills: blueprint.skills.map((s) => ({
                id: crypto.randomUUID(),
                name: s.name,
                description: s.description,
                instructions: s.instructions,
                enabled: true,
              })),
            }
          : {}),
        ...(blueprint.guardrails
          ? {
              guardrails: blueprint.guardrails.map((g) => ({
                id: crypto.randomUUID(),
                name: g.name,
                rule: g.rule,
                enabled: true,
              })),
            }
          : {}),
        ...(blueprint.starterPrompts ? { starterPrompts: blueprint.starterPrompts } : {}),
        ...(blueprint.tags ? { tags: blueprint.tags } : {}),
      });
      const color = AGENT_COLORS[Math.floor(Math.random() * AGENT_COLORS.length)];
      createdId = await ctx.db.insert("agents", {
        workspaceId: message.workspaceId,
        name,
        color,
        ...config,
      });
    } else if (target.kind === "update_agent") {
      if (!target.agentId) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Missing target agent" });
      }
      const agent = await ctx.db.get("agents", target.agentId);
      if (!agent || agent.workspaceId !== message.workspaceId) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Agent not found in this company" });
      }
      if (!args.draftOnly) {
        const current = pickConfig(agent);
        const nextConfig = cleanConfig(applyAgentProposalToConfig(current, target));
        await ctx.db.patch("agents", agent._id, nextConfig);
      }
      createdId = agent._id;
    }

    const userSettings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();
    const actorName =
      userSettings?.displayName?.trim() || user.name?.trim() || user.email?.trim() || "Team Member";

    await ctx.db.insert("decisionLineage", {
      workspaceId: message.workspaceId,
      userId: user._id,
      actorName,
      ...(target.kind === "update_agent" && target.agentId ? { agentId: target.agentId } : {}),
      agentName: target.kind === "update_agent" ? target.title : "Setup Assistant",
      action: "assistant_apply_proposal",
      summary: `${target.kind}: ${target.title}`.slice(0, 240),
      outcome: "allowed",
      resultNote: "Approved and saved by user from Setup Assistant.",
      createdAt: new Date().toISOString(),
    });

    await ctx.db.patch("assistantMessages", message._id, {
      proposals: proposals.map((p) => (p.id === args.proposalId ? { ...p, status: "applied" } : p)),
    });

    return { kind: target.kind, createdId };
  },
});

export const dismissProposal = mutation({
  args: {
    messageId: v.id("assistantMessages"),
    proposalId: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("assistantMessages", args.messageId);
    if (!message) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Assistant message not found" });
    }
    const { user } = await requireMember(ctx, message.workspaceId);
    if (message.userId !== user._id) {
      throw new ConvexError({ code: "FORBIDDEN", message: "This setup thread belongs to someone else" });
    }
    const proposals = message.proposals ?? [];
    await ctx.db.patch("assistantMessages", message._id, {
      proposals: proposals.map((p) =>
        p.id === args.proposalId && p.status === "pending" ? { ...p, status: "dismissed" } : p,
      ),
    });
    return null;
  },
});

export const markDirectPushApplied = mutation({
  args: {
    messageId: v.id("assistantMessages"),
    status: v.optional(v.union(v.literal("applied"), v.literal("fallback"))),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("assistantMessages", args.messageId);
    if (!message) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Assistant message not found" });
    }
    const { user } = await requireMember(ctx, message.workspaceId);
    if (message.userId !== user._id) {
      throw new ConvexError({ code: "FORBIDDEN", message: "This setup thread belongs to someone else" });
    }
    const nextStatus = args.status ?? "applied";
    if (!message.directPush || message.directPush.status !== "pending") {
      return null;
    }
    await ctx.db.patch("assistantMessages", message._id, {
      directPush: {
        ...message.directPush,
        status: nextStatus,
      },
    });
    return null;
  },
});

export const getRunContext = internalQuery({
  args: { messageId: v.id("assistantMessages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("assistantMessages", args.messageId);
    if (!message || message.status !== "pending") return null;

    const [workspace, sops, rules, agents, history, activeAgentDoc, userMemories, userSettings] = await Promise.all([
      ctx.db.get("workspaces", message.workspaceId),
      ctx.db.query("sops").withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId)).take(25),
      ctx.db.query("companyRules").withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId)).take(25),
      ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId)).take(25),
      ctx.db
        .query("assistantMessages")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", message.workspaceId).eq("userId", message.userId),
        )
        .order("desc")
        .take(CONTEXT_MESSAGES + 1),
      message.agentId ? ctx.db.get("agents", message.agentId) : Promise.resolve(null),
      ctx.db
        .query("userMemories")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", message.workspaceId).eq("userId", message.userId),
        )
        .take(25),
      ctx.db
        .query("userSettings")
        .withIndex("by_user", (q) => q.eq("userId", message.userId))
        .unique(),
    ]);

    const scopedAgent =
      activeAgentDoc && activeAgentDoc.workspaceId === message.workspaceId ? activeAgentDoc : null;

    const draftOverride = parseDraftSnapshot(message.draftSnapshot);
    const activeAgentInfo: ActiveAgentPromptInfo | undefined = scopedAgent
      ? (() => {
          const base = pickConfig(scopedAgent);
          const merged = draftOverride ? { ...base, ...draftOverride } : base;
          return {
            activeTab: message.agentTab,
            name: scopedAgent.name,
            description: merged.description,
            instructions: merged.instructions,
            skills: merged.skills ?? [],
            traits: resolveTraits(merged.traits),
            integrations: merged.integrations ?? [],
            guardrails: merged.guardrails ?? [],
            starterPrompts: merged.starterPrompts,
            model: merged.model,
            tags: merged.tags,
            maxRunsPerDay: merged.maxRunsPerDay,
            maxStepsPerRun: merged.maxStepsPerRun,
            useWorkspaceDefaults: merged.useWorkspaceDefaults ?? false,
            enabled: merged.enabled,
          };
        })()
      : undefined;

    const cosAgent = agents.find((a) => isChiefOfStaff(a));
    const customAgents = agents.filter((a) => !isChiefOfStaff(a));

    const userPreferences =
      userSettings?.adaptToPersonalStyle !== false
        ? userMemories.filter((m) => !m.supersededAt).map((m) => m.text)
        : [];

    const canPushToCenterPane = message.canPushToCenterPane !== false;
    const systemPrompt = buildAssistantSystemPrompt({
      workspaceName: workspace?.name ?? "Company",
      cosName: cosAgent?.name ?? "Chief of Staff",
      pageContext: message.pageContext,
      counts: {
        sops: sops.length,
        rules: rules.length,
        agents: customAgents.length,
      },
      existingTitles: {
        sops: sops.map((x) => x.title),
        rules: rules.map((x) => x.title),
        agents: customAgents.map((x) => x.name),
      },
      userPreferences,
      activeAgent: activeAgentInfo,
      canPushToCenterPane,
      centerPaneLabel: message.centerPaneLabel,
    });

    const context: ChatMessage[] = history
      .filter((m) => m._id !== message._id && m.content.trim().length > 0)
      .reverse()
      .map((m) =>
        m.role === "user" && m.imageDataUrl
          ? { role: "user", content: m.content, imageDataUrl: m.imageDataUrl }
          : { role: m.role, content: m.content },
      );

    const [onboardingProgress, membership, workspaceDoc] = await Promise.all([
      ctx.db
        .query("onboardingProgress")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", message.workspaceId).eq("userId", message.userId),
        )
        .unique(),
      ctx.db
        .query("workspaceMembers")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", message.workspaceId).eq("userId", message.userId),
        )
        .unique(),
      ctx.db.get("workspaces", message.workspaceId),
    ]);
    const draft = (onboardingProgress?.guidedDraft as Record<string, unknown> | undefined) ?? {};
    const tourActive = Boolean(draft.tourActive);
    const isAdmin = membership?.role === "owner" || membership?.role === "admin";
    const fullSystemPrompt = tourActive
      ? `${systemPrompt}\n\n${buildTourSystemPrompt({
          companyName: workspaceDoc?.name ?? "your company",
          isAdmin,
          currentRoute: typeof draft.tourRoute === "string" ? draft.tourRoute : undefined,
        })}`
      : systemPrompt;

    return {
      workspaceId: message.workspaceId,
      userId: message.userId,
      cosAgentId: cosAgent?._id,
      canPushToCenterPane,
      tourActive,
      systemPrompt: fullSystemPrompt,
      context,
      activeAgent:
        scopedAgent && activeAgentInfo
          ? { id: scopedAgent._id, name: scopedAgent.name, config: activeAgentInfo }
          : undefined,
    };
  },
});

export const saveUserPreference = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    preference: v.string(),
  },
  handler: async (ctx, args) => {
    const cleaned = args.preference.trim().slice(0, 400);
    if (!cleaned) return null;
    await ctx.db.insert("userMemories", {
      workspaceId: args.workspaceId,
      userId: args.userId,
      text: cleaned,
      kind: "preference",
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

export const writeProgress = internalMutation({
  args: {
    messageId: v.id("assistantMessages"),
    content: v.string(),
    status: v.union(v.literal("streaming"), v.literal("done"), v.literal("error")),
    error: v.optional(v.string()),
    proposals: v.optional(v.array(assistantProposal)),
    directPush: v.optional(directPushPayload),
  },
  handler: async (ctx, args): Promise<boolean> => {
    const message = await ctx.db.get("assistantMessages", args.messageId);
    if (!message) return false;
    await ctx.db.patch("assistantMessages", message._id, {
      content: args.content,
      status: args.status,
      error: args.error,
      ...(args.proposals !== undefined ? { proposals: args.proposals } : {}),
      ...(args.directPush !== undefined ? { directPush: args.directPush } : {}),
    });
    return true;
  },
});

export const run = internalAction({
  args: { messageId: v.id("assistantMessages") },
  handler: async (ctx, args): Promise<null> => {
    const runContext = await ctx.runQuery(internal.assistant.getRunContext, {
      messageId: args.messageId,
    });
    if (!runContext) return null;

    const staged: AssistantProposal[] = [];
    let directPush: DirectPushPayload | undefined;
    const state = newStreamState();
    const flush = (status: "streaming" | "done" | "error", error?: string) =>
      ctx.runMutation(internal.assistant.writeProgress, {
        messageId: args.messageId,
        content: state.content,
        status,
        error,
        proposals: staged.length > 0 ? staged : undefined,
        directPush,
      });

    const baseTools = ASSISTANT_TOOL_DEFINITIONS.filter((t) => {
      if (!runContext.canPushToCenterPane && t.function.name === ASSISTANT_TOOL_NAMES.pushToCenterPane) {
        return false;
      }
      if (
        !runContext.activeAgent &&
        (t.function.name === ASSISTANT_TOOL_NAMES.proposeAgentSkill ||
          t.function.name === ASSISTANT_TOOL_NAMES.proposeAgentUpdate)
      ) {
        return false;
      }
      if (
        t.function.name === ASSISTANT_TOOL_NAMES.editActiveBuild &&
        runContext.activeAgent?.config?.activeTab !== "personality"
      ) {
        return false;
      }
      return true;
    });
    const toolDefinitions = [
      ...baseTools,
      ...WEB_TOOL_DEFINITIONS,
      ...(runContext.tourActive ? [NAVIGATE_WORKSPACE_TOOL] : []),
    ];

    try {
      const completed = await streamReply({
        state,
        model: MODEL_IDS.lite,
        messages: [{ role: "system", content: runContext.systemPrompt }, ...runContext.context],
        knowledge: {
          definitions: toolDefinitions,
          run: async (name, rawArgs) => {
            if (WEB_TOOL_NAMES.includes(name)) {
              return await runWebTool(name, rawArgs);
            }
            if (name === "navigate_workspace") {
              const nav = parseNavigateWorkspaceArgs(rawArgs);
              if (!nav) return "Invalid workspace page.";
              await ctx.runMutation(internal.onboarding.navigateForTour, {
                workspaceId: runContext.workspaceId,
                userId: runContext.userId,
                page: nav.page,
                startTour: nav.startTour,
                finishTour: nav.finishTour,
                tourIntro: nav.tourIntro,
              });
              return nav.finishTour
                ? `Navigated to ${nav.page} and finished the guided tour.`
                : `Navigated user screen to ${nav.page}.`;
            }
            if (name === ASSISTANT_TOOL_NAMES.rememberUserPreference) {
              try {
                const parsed = JSON.parse(rawArgs) as { preference?: string; replaces?: string };
                const pref = parsed.preference?.trim() ?? "";
                if (!pref) return "Preference text was empty.";
                return await ctx.runMutation(internal.knowledge.runRememberUser, {
                  workspaceId: runContext.workspaceId,
                  userId: runContext.userId,
                  fact: pref,
                  replaces: parsed.replaces?.trim() || undefined,
                });
              } catch {
                return "Could not parse preference.";
              }
            }
            if (name === ASSISTANT_TOOL_NAMES.pushToCenterPane) {
              try {
                const parsed = JSON.parse(rawArgs) as { title?: unknown; content?: unknown };
                const content =
                  typeof parsed.content === "string" ? parsed.content.trim().slice(0, 30_000) : "";
                if (!content) return "Content cannot be empty.";
                const title =
                  typeof parsed.title === "string"
                    ? parsed.title.trim().slice(0, 120) || undefined
                    : undefined;
                directPush = {
                  id: crypto.randomUUID(),
                  kind: "text",
                  ...(title ? { title } : {}),
                  content,
                  status: "pending",
                };
                return "Pushed directly to the user's center pane.";
              } catch {
                return "Could not parse push_to_center_pane arguments.";
              }
            }
            if (name === ASSISTANT_TOOL_NAMES.editActiveBuild) {
              try {
                const parsed = JSON.parse(rawArgs) as Record<string, unknown>;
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
                directPush = {
                  id: crypto.randomUUID(),
                  kind: "build_patch",
                  targetTab: runContext.activeAgent?.config?.activeTab ?? "personality",
                  title: "Agent Personality",
                  content: JSON.stringify(patch),
                  status: "pending",
                };
                return `Applied live draft update to Personality (${Object.keys(patch).join(", ")}). Not saved or published.`;
              } catch {
                return "Could not parse edit_active_build arguments.";
              }
            }
            const proposal = parseAssistantToolCall(name, rawArgs, runContext.activeAgent);
            if (!proposal) return "Could not parse proposal fields. Check required fields and try again.";
            staged.push(proposal);
            return `Staged "${proposal.title}" for user review and approval.`;
          },
        },
        onFlush: () => flush("streaming"),
      });
      if (completed) {
        if (!state.content.trim() && directPush) {
          state.content = "Pushed directly to your center pane.";
        } else if (!state.content.trim() && staged.length > 0) {
          state.content = "Here is a draft you can review and save below:";
        }
        await flush("done");
      }
    } catch (error) {
      console.error("Setup assistant run failed", error);
      await flush("error", "The assistant could not respond right now. Please try again.");
    }
    return null;
  },
});
