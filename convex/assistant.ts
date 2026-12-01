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
import { VALUE_LIMITS } from "./lib/company_values";
import { MODEL_IDS, type ChatMessage } from "./lib/gateway";
import { newStreamState, streamReply } from "./lib/stream_run";
import { cleanText } from "./lib/validation";
import { loadWorkspaceSettings } from "./lib/workspace_settings";
import { assistantProposal, type AssistantProposal } from "./schema/assistant";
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
  "team_org",
  "advanced_setup",
] as const;

export const getSetupStatus = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const [
      workspace,
      values,
      sops,
      rules,
      agents,
      team,
      knowledgeDocs,
      rooms,
      orgPlacements,
      checks,
      progress,
    ] = await Promise.all([
      ctx.db.get("workspaces", args.workspaceId),
      ctx.db.query("companyValues").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("sops").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("companyRules").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("teamMembers").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("knowledgeDocs").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("rooms").withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("orgPlacements").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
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
      values: values.length,
      sops: sops.length,
      rules: rules.length,
      agents: customAgents.length,
      team: team.length,
    };

    const steps = [
      {
        key: "values",
        label: "Define company values",
        done: counts.values > 0,
        route: `/w/${args.workspaceId}/values`,
        prompt: "Help me define 3 core company values for our team and AI agents.",
      },
      {
        key: "sops",
        label: "Draft your first SOP",
        done: counts.sops > 0,
        route: `/w/${args.workspaceId}/sops`,
        prompt: "Help me draft our first Standard Operating Procedure (SOP).",
      },
      {
        key: "rules",
        label: "Set company rules & guardrails",
        done: counts.rules > 0,
        route: `/w/${args.workspaceId}/rules`,
        prompt: "Suggest 3 essential company rules and guardrails every AI agent should follow.",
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
      counts.values > 0 || counts.sops > 0 || counts.rules > 0 || knowledgeDocs.length > 0;

    const journey = [
      {
        key: "hire_first_agent",
        title: "Hire & tweak your first agent",
        description: "Pick a ready-made template or draft a specialist and customize its instructions.",
        optional: false,
        done: counts.agents > 0 || completedManual.has("hire_first_agent"),
        skipped: skippedManual.has("hire_first_agent"),
        route: `/w/${args.workspaceId}`,
        actionLabel: "Guide me",
        prompt:
          "Walk me through hiring my first specialist AI agent from a template and show me how to tweak its instructions and tone.",
      },
      {
        key: "learn_cos",
        title: `See how ${cosName} works everywhere`,
        description: "Work solo with your Chief of Staff in the workspace, Projects, and Chrome Side Panel.",
        optional: false,
        done: completedManual.has("learn_cos"),
        skipped: skippedManual.has("learn_cos"),
        route: `/w/${args.workspaceId}`,
        actionLabel: "Quick tour",
        prompt: `Give me a quick 30-second tour of how you (${cosName}) work across the workspace, Project Rooms, and the Chrome Side Panel, and how you coordinate specialist agents when needed.`,
      },
      {
        key: "company_info",
        title: "Set up company info & knowledge",
        description: "Start from a website URL, company profile, or quick basics—then upload knowledge docs.",
        optional: false,
        done: hasCompanyInfo || completedManual.has("company_info"),
        skipped: skippedManual.has("company_info"),
        route: `/w/${args.workspaceId}/knowledge`,
        actionLabel: "Start setup",
        prompt:
          "Help me set up my company information quickly. Ask me for my website URL, company profile summary, or a few quick basics so we can draft our core values, rules, and knowledge together.",
      },
      {
        key: "try_projects",
        title: "Try a Project Room",
        description: "Collaborate with AI in a Project Room using the live Docs, Preview, and Browser canvas.",
        optional: false,
        done: rooms.length > 0 || completedManual.has("try_projects"),
        skipped: skippedManual.has("try_projects"),
        route: `/w/${args.workspaceId}/rooms`,
        actionLabel: "Explain rooms",
        prompt:
          "Show me how to get the most out of a Project Room and the center canvas (Docs, Live Preview, and Browser).",
      },
      {
        key: "team_org",
        title: "Build Team & Org Chart",
        description: "Optional: add human teammates and map reporting lines as your AI team grows.",
        optional: true,
        done: counts.team > 0 || orgPlacements.length > 0 || completedManual.has("team_org"),
        skipped: skippedManual.has("team_org"),
        route: `/w/${args.workspaceId}/org`,
        actionLabel: "Plan team",
        prompt:
          "Help me plan when to expand beyond working solo with my Chief of Staff into a specialized Team and Organization Chart.",
      },
      {
        key: "advanced_setup",
        title: "Knowledge Graph, Memory & Governance",
        description: "Optional: fine-tune memory, knowledge search, and quality/governance checks.",
        optional: true,
        done: checks.length > 0 || completedManual.has("advanced_setup"),
        skipped: skippedManual.has("advanced_setup"),
        route: `/w/${args.workspaceId}/governance`,
        actionLabel: "Learn more",
        prompt:
          "Explain Knowledge & Memory settings and Governance & Checks in plain English, and recommend when I should turn them on.",
      },
    ];

    return {
      workspaceName: workspace?.name ?? "Company",
      cosName,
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
    const { user } = await requireMember(ctx, args.workspaceId);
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
    const { user } = await requireMember(ctx, args.workspaceId);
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
  },
  handler: async (ctx, args): Promise<Id<"assistantMessages">> => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const content = cleanText(args.content, "Message", { min: 1, max: MESSAGE_MAX_LEN });
    const pageContext = args.pageContext?.trim().slice(0, 200) || undefined;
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
    });

    await ctx.scheduler.runAfter(0, internal.assistant.run, { messageId: assistantId });
    return assistantId;
  },
});

export const clearHistory = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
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
    } else if (target.kind === "create_value") {
      const existing = await ctx.db
        .query("companyValues")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId))
        .take(VALUE_LIMITS.maxValues);
      if (existing.length >= VALUE_LIMITS.maxValues) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: `You can have up to ${VALUE_LIMITS.maxValues} values.`,
        });
      }
      createdId = await ctx.db.insert("companyValues", {
        workspaceId: message.workspaceId,
        name: cleanText(target.title, "Name", { min: 1, max: VALUE_LIMITS.name }),
        description: cleanText(target.body, "Description", { min: 1, max: VALUE_LIMITS.description }),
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
      const config = cleanConfig({
        ...DEFAULT_CONFIG,
        useWorkspaceDefaults: true,
        model: settings.defaultModel,
        maxRunsPerDay: settings.defaultMaxRunsPerDay,
        maxStepsPerRun: settings.defaultMaxStepsPerRun,
        description: target.subtitle ?? "",
        instructions: target.body,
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

export const getRunContext = internalQuery({
  args: { messageId: v.id("assistantMessages") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get("assistantMessages", args.messageId);
    if (!message || message.status !== "pending") return null;

    const [workspace, values, sops, rules, agents, team, history, activeAgentDoc, userMemories, userSettings] = await Promise.all([
      ctx.db.get("workspaces", message.workspaceId),
      ctx.db.query("companyValues").withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId)).take(20),
      ctx.db.query("sops").withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId)).take(25),
      ctx.db.query("companyRules").withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId)).take(25),
      ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId)).take(25),
      ctx.db.query("teamMembers").withIndex("by_workspace", (q) => q.eq("workspaceId", message.workspaceId)).take(25),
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

    const systemPrompt = buildAssistantSystemPrompt({
      workspaceName: workspace?.name ?? "Company",
      cosName: cosAgent?.name ?? "Chief of Staff",
      pageContext: message.pageContext,
      counts: {
        values: values.length,
        sops: sops.length,
        rules: rules.length,
        agents: customAgents.length,
        team: team.length,
      },
      existingTitles: {
        values: values.map((x) => x.name),
        sops: sops.map((x) => x.title),
        rules: rules.map((x) => x.title),
        agents: customAgents.map((x) => x.name),
      },
      userPreferences,
      activeAgent: activeAgentInfo,
    });

    const context: ChatMessage[] = history
      .filter((m) => m._id !== message._id && m.content.trim().length > 0)
      .reverse()
      .map((m) =>
        m.role === "user" && m.imageDataUrl
          ? { role: "user", content: m.content, imageDataUrl: m.imageDataUrl }
          : { role: m.role, content: m.content },
      );

    return {
      workspaceId: message.workspaceId,
      userId: message.userId,
      cosAgentId: cosAgent?._id,
      systemPrompt,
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
  },
  handler: async (ctx, args): Promise<boolean> => {
    const message = await ctx.db.get("assistantMessages", args.messageId);
    if (!message) return false;
    await ctx.db.patch("assistantMessages", message._id, {
      content: args.content,
      status: args.status,
      error: args.error,
      ...(args.proposals !== undefined ? { proposals: args.proposals } : {}),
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
    const state = newStreamState();
    const flush = (status: "streaming" | "done" | "error", error?: string) =>
      ctx.runMutation(internal.assistant.writeProgress, {
        messageId: args.messageId,
        content: state.content,
        status,
        error,
        proposals: staged.length > 0 ? staged : undefined,
      });

    try {
      const completed = await streamReply({
        state,
        model: MODEL_IDS.lite,
        messages: [{ role: "system", content: runContext.systemPrompt }, ...runContext.context],
        knowledge: {
          definitions: ASSISTANT_TOOL_DEFINITIONS,
          run: async (name, rawArgs) => {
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
            const proposal = parseAssistantToolCall(name, rawArgs, runContext.activeAgent);
            if (!proposal) return "Could not parse proposal fields. Check required fields and try again.";
            staged.push(proposal);
            return `Staged "${proposal.title}" for user review and approval.`;
          },
        },
        onFlush: () => flush("streaming"),
      });
      if (completed) {
        if (!state.content.trim() && staged.length > 0) {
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
