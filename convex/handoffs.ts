import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAgentAccess, requireEditorRole, requireUser } from "./lib/auth";
import { cleanConfig, pickConfig } from "./lib/agent_config";
import { assertWithinLimit } from "./lib/billing";
import { isChiefOfStaff } from "./lib/chief_of_staff";
import { chunkText } from "./lib/knowledge";
import { cleanText } from "./lib/validation";
import type { AgentConfig } from "./schema/agents";

const MAX_DOCS_PER_BUNDLE = 30;
const MAX_EVALS_PER_BUNDLE = 50;

type BundledDoc = {
  title: string;
  summary?: string;
  visibility?: "internal" | "external";
  text: string;
};

type BundledEval = {
  question: string;
  expectedKeywords: string[];
  shouldAbstain: boolean;
};

type AgentBundlePayload = {
  format: "omni-cowork-bundle-v1" | "growthagents-bundle-v1";
  agentName: string;
  color: string;
  version: number;
  config: AgentConfig;
  agentDocs: BundledDoc[];
  evalCases: BundledEval[];
  exportedAt: string;
};

async function collectBundle(
  ctx: QueryCtx,
  agent: Doc<"agents">,
): Promise<{
  version: number;
  config: AgentConfig;
  agentDocs: BundledDoc[];
  evalCases: BundledEval[];
}> {
  const config = cleanConfig({
    ...pickConfig(agent),
    useWorkspaceDefaults: false,
  });

  const docs = await ctx.db
    .query("agentDocs")
    .withIndex("by_agent", (q) => q.eq("agentId", agent._id))
    .take(MAX_DOCS_PER_BUNDLE);

  const agentDocs: BundledDoc[] = [];
  for (const doc of docs) {
    const chunks = await ctx.db
      .query("agentChunks")
      .withIndex("by_doc", (q) => q.eq("docId", doc._id))
      .take(200);
    const text = chunks.map((c) => c.text).join("\n\n").trim();
    if (!text) continue;
    agentDocs.push({
      title: doc.title,
      summary: doc.summary,
      visibility: doc.visibility,
      text,
    });
  }

  const checks = await ctx.db
    .query("competencyChecks")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", agent.workspaceId))
    .take(200);

  const evalCases: BundledEval[] = checks
    .filter((c) => c.agentId === agent._id)
    .slice(0, MAX_EVALS_PER_BUNDLE)
    .map((c) => ({
      question: c.question,
      expectedKeywords: c.expectedKeywords,
      shouldAbstain: c.shouldAbstain,
    }));

  const version = agent.latestVersion ?? 1;
  return { version, config, agentDocs, evalCases };
}

async function installDocsAndEvals(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  agentId: Id<"agents">,
  docs: BundledDoc[],
  evalCases: BundledEval[],
) {
  for (const doc of docs.slice(0, MAX_DOCS_PER_BUNDLE)) {
    const chunks = chunkText(doc.text);
    const docId = await ctx.db.insert("agentDocs", {
      workspaceId,
      agentId,
      title: cleanText(doc.title, "Document title", { min: 1, max: 120 }),
      summary: doc.summary,
      visibility: doc.visibility ?? "external",
      charCount: doc.text.length,
      chunkCount: chunks.length,
    });
    for (const text of chunks) {
      await ctx.db.insert("agentChunks", {
        workspaceId,
        agentId,
        docId,
        title: doc.title,
        text,
      });
    }
  }

  const existingChecks = await ctx.db
    .query("competencyChecks")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .take(200);
  const existingQuestions = new Set(
    existingChecks.filter((c) => c.agentId === agentId).map((c) => c.question),
  );

  for (const item of evalCases.slice(0, MAX_EVALS_PER_BUNDLE)) {
    if (existingQuestions.has(item.question)) continue;
    await ctx.db.insert("competencyChecks", {
      workspaceId,
      agentId,
      question: item.question,
      expectedKeywords: item.expectedKeywords,
      shouldAbstain: item.shouldAbstain,
    });
  }
}

async function deployToTargetWorkspace(
  ctx: MutationCtx,
  args: {
    targetWorkspaceId: Id<"workspaces">;
    actorUserId: Id<"users">;
    actorName: string;
    agentName: string;
    color: string;
    version: number;
    config: AgentConfig;
    agentDocs: BundledDoc[];
    evalCases: BundledEval[];
    sourceAgentId?: Id<"agents">;
  },
): Promise<{ agentId: Id<"agents">; updated: boolean }> {
  const existingInTarget = await ctx.db
    .query("agents")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", args.targetWorkspaceId))
    .take(200);

  const linked = args.sourceAgentId
    ? existingInTarget.find(
        (a) => a.scope !== "project" && a.pushedFromAgentId === args.sourceAgentId,
      )
    : undefined;

  const cleaned = cleanConfig({
    ...args.config,
    useWorkspaceDefaults: false,
  });

  if (linked) {
    const nextVersion = (linked.latestVersion ?? 0) + 1;
    await ctx.db.patch("agents", linked._id, {
      name: args.agentName,
      color: args.color,
      pushedVersion: args.version,
      latestVersion: nextVersion,
      ...cleaned,
    });
    await ctx.db.insert("agentVersions", {
      agentId: linked._id,
      version: nextVersion,
      config: cleaned,
      publishedAt: new Date().toISOString(),
      publishedBy: args.actorUserId,
    });
    await installDocsAndEvals(
      ctx,
      args.targetWorkspaceId,
      linked._id,
      args.agentDocs,
      args.evalCases,
    );
    await ctx.db.insert("decisionLineage", {
      workspaceId: args.targetWorkspaceId,
      userId: args.actorUserId,
      actorName: args.actorName,
      agentId: linked._id,
      agentName: args.agentName,
      action: "agent.handoff.updated",
      summary: `Updated "${args.agentName}" from factory bundle (v${args.version})`,
      outcome: "allowed",
      createdAt: new Date().toISOString(),
    });
    return { agentId: linked._id, updated: true };
  }

  const customCount = existingInTarget.filter(
    (a) => !isChiefOfStaff(a) && a.scope !== "project",
  ).length;
  await assertWithinLimit(ctx, args.targetWorkspaceId, "agents", customCount);

  const agentId = await ctx.db.insert("agents", {
    workspaceId: args.targetWorkspaceId,
    name: args.agentName,
    color: args.color,
    scope: "workspace",
    pushedFromAgentId: args.sourceAgentId,
    pushedVersion: args.version,
    latestVersion: 1,
    ...cleaned,
  });

  await ctx.db.insert("agentVersions", {
    agentId,
    version: 1,
    config: cleaned,
    publishedAt: new Date().toISOString(),
    publishedBy: args.actorUserId,
  });

  await installDocsAndEvals(ctx, args.targetWorkspaceId, agentId, args.agentDocs, args.evalCases);

  await ctx.db.insert("decisionLineage", {
    workspaceId: args.targetWorkspaceId,
    userId: args.actorUserId,
    actorName: args.actorName,
    agentId,
    agentName: args.agentName,
    action: "agent.handoff.installed",
    summary: `Installed "${args.agentName}" from factory bundle (v${args.version})`,
    outcome: "allowed",
    createdAt: new Date().toISOString(),
  });

  return { agentId, updated: false };
}

/** Lists workspaces where the current user can deploy/import an agent. */
export const listTargetWorkspaces = query({
  args: { excludeWorkspaceId: v.optional(v.id("workspaces")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const memberships = await ctx.db
      .query("workspaceMembers")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(100);
    const results: Array<{ _id: Id<"workspaces">; name: string; role: string }> = [];
    for (const m of memberships) {
      if (m.role === "viewer") continue;
      if (args.excludeWorkspaceId && m.workspaceId === args.excludeWorkspaceId) continue;
      const ws = await ctx.db.get("workspaces", m.workspaceId);
      if (ws) results.push({ _id: ws._id, name: ws.name, role: m.role });
    }
    return results;
  },
});

/** Direct Push-to-Client: deploys a project-built agent straight into a target workspace. */
export const pushToWorkspace = mutation({
  args: {
    sourceAgentId: v.id("agents"),
    targetWorkspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args) => {
    const sourceAgent = await requireAgentAccess(ctx, args.sourceAgentId);
    const { user } = await requireEditorRole(ctx, sourceAgent.workspaceId);
    await requireEditorRole(ctx, args.targetWorkspaceId);

    const bundle = await collectBundle(ctx, sourceAgent);
    const result = await deployToTargetWorkspace(ctx, {
      targetWorkspaceId: args.targetWorkspaceId,
      actorUserId: user._id,
      actorName: user.name ?? user.email ?? "Builder",
      agentName: sourceAgent.name,
      color: sourceAgent.color,
      version: bundle.version,
      config: bundle.config,
      agentDocs: bundle.agentDocs,
      evalCases: bundle.evalCases,
      sourceAgentId: sourceAgent._id,
    });

    await ctx.db.insert("decisionLineage", {
      workspaceId: sourceAgent.workspaceId,
      userId: user._id,
      actorName: user.name ?? user.email ?? "Builder",
      agentId: sourceAgent._id,
      agentName: sourceAgent.name,
      roomId: sourceAgent.projectRoomId,
      action: "agent.handoff.pushed",
      summary: `Pushed "${sourceAgent.name}" (v${bundle.version}) to client workspace`,
      outcome: "allowed",
      createdAt: new Date().toISOString(),
    });

    return result;
  },
});

/** Creates a one-time handoff link AND returns the portable JSON bundle for download. */
export const createHandoffLink = mutation({
  args: { sourceAgentId: v.id("agents") },
  handler: async (ctx, args) => {
    const sourceAgent = await requireAgentAccess(ctx, args.sourceAgentId);
    const { user } = await requireEditorRole(ctx, sourceAgent.workspaceId);
    const bundle = await collectBundle(ctx, sourceAgent);
    const token = crypto.randomUUID().replace(/-/g, "");
    const now = new Date().toISOString();

    await ctx.db.insert("agentHandoffs", {
      sourceWorkspaceId: sourceAgent.workspaceId,
      sourceRoomId: sourceAgent.projectRoomId,
      sourceAgentId: sourceAgent._id,
      token,
      agentName: sourceAgent.name,
      color: sourceAgent.color,
      config: bundle.config,
      agentDocs: bundle.agentDocs,
      evalCases: bundle.evalCases,
      version: bundle.version,
      createdBy: user._id,
      createdAt: now,
    });

    const payload: AgentBundlePayload = {
      format: "omni-cowork-bundle-v1",
      agentName: sourceAgent.name,
      color: sourceAgent.color,
      version: bundle.version,
      config: bundle.config,
      agentDocs: bundle.agentDocs,
      evalCases: bundle.evalCases,
      exportedAt: now,
    };

    return {
      token,
      version: bundle.version,
      bundleJson: JSON.stringify(payload, null, 2),
    };
  },
});

export const getHandoffByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const handoff = await ctx.db
      .query("agentHandoffs")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();
    if (!handoff) return null;
    return {
      agentName: handoff.agentName,
      description: handoff.config.description,
      version: handoff.version,
      docCount: handoff.agentDocs.length,
      evalCount: handoff.evalCases.length,
      skillsCount: (handoff.config.skills ?? []).length,
      guardrailsCount: (handoff.config.guardrails ?? []).length,
      createdAt: handoff.createdAt,
      claimedAt: handoff.claimedAt ?? null,
    };
  },
});

export const claimHandoff = mutation({
  args: {
    token: v.string(),
    targetWorkspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.targetWorkspaceId);
    const handoff = await ctx.db
      .query("agentHandoffs")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .unique();
    if (!handoff) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Handoff link not found" });
    }
    if (handoff.claimedAt) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "This handoff link has already been claimed" });
    }

    const result = await deployToTargetWorkspace(ctx, {
      targetWorkspaceId: args.targetWorkspaceId,
      actorUserId: user._id,
      actorName: user.name ?? user.email ?? "Client",
      agentName: handoff.agentName,
      color: handoff.color,
      version: handoff.version,
      config: handoff.config,
      agentDocs: handoff.agentDocs,
      evalCases: handoff.evalCases,
      sourceAgentId: handoff.sourceAgentId,
    });

    await ctx.db.patch("agentHandoffs", handoff._id, {
      claimedAt: new Date().toISOString(),
      claimedWorkspaceId: args.targetWorkspaceId,
      claimedAgentId: result.agentId,
    });

    return result;
  },
});

export const importBundleJson = mutation({
  args: {
    targetWorkspaceId: v.id("workspaces"),
    bundleJson: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireEditorRole(ctx, args.targetWorkspaceId);
    let parsed: AgentBundlePayload;
    try {
      parsed = JSON.parse(args.bundleJson) as AgentBundlePayload;
    } catch {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Invalid bundle JSON file" });
    }
    if (
      (parsed.format !== "omni-cowork-bundle-v1" && parsed.format !== "growthagents-bundle-v1") ||
      !parsed.agentName ||
      !parsed.config
    ) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Unrecognized OMNI-COWORK bundle format" });
    }
    const agentName = cleanText(parsed.agentName, "Agent name", { min: 1, max: 60 });
    const color = typeof parsed.color === "string" && parsed.color ? parsed.color : "indigo";
    const version = typeof parsed.version === "number" && parsed.version >= 1 ? parsed.version : 1;

    return await deployToTargetWorkspace(ctx, {
      targetWorkspaceId: args.targetWorkspaceId,
      actorUserId: user._id,
      actorName: user.name ?? user.email ?? "Importer",
      agentName,
      color,
      version,
      config: parsed.config,
      agentDocs: Array.isArray(parsed.agentDocs) ? parsed.agentDocs : [],
      evalCases: Array.isArray(parsed.evalCases) ? parsed.evalCases : [],
    });
  },
});
