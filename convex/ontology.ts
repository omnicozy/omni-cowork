import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireEditorRole, requireMember } from "./lib/auth";
import { createResponse, MODEL_IDS, resolveOpenAiKey } from "./lib/gateway";
import { memoryKind } from "./schema/knowledge";

export type GraphNodeType =
  | "company"
  | "project"
  | "agent"
  | "contact"
  | "memory"
  | "sop";

export type GraphNode = {
  id: string;
  type: GraphNodeType;
  label: string;
  subtitle?: string;
  scope: "company" | "project" | "user" | "contact" | "agent";
  memoryKind?: "decision" | "client_fact" | "preference" | "constraint";
  supersededAt?: string;
  projectId?: string;
  rawTable?: "companyMemories" | "projectMemories" | "userMemories" | "agentMemories" | "contactProfiles";
  rawId?: string;
};

export type GraphEdge = {
  id: string;
  from: string;
  to: string;
  relation: string;
};

export const getKnowledgeGraph = query({
  args: {
    workspaceId: v.id("workspaces"),
    projectId: v.optional(v.id("rooms")),
    kind: v.optional(memoryKind),
    includeSuperseded: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);

    const [
      workspace,
      rooms,
      agents,
      sops,
      companyMemories,
      userMemories,
      agentMemories,
      contactProfiles,
    ] = await Promise.all([
      ctx.db.get("workspaces", args.workspaceId),
      ctx.db.query("rooms").withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId)).take(25),
      ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(25),
      ctx.db.query("sops").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(20),
      ctx.db.query("companyMemories").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(40),
      ctx.db
        .query("userMemories")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", args.workspaceId).eq("userId", user._id),
        )
        .take(30),
      ctx.db
        .query("agentMemories")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(40),
      ctx.db.query("contactProfiles").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(30),
    ]);

    const filteredRooms = args.projectId ? rooms.filter((r) => r._id === args.projectId) : rooms;
    const projectMemoriesLists = await Promise.all(
      filteredRooms.map((r) =>
        ctx.db
          .query("projectMemories")
          .withIndex("by_room", (q) => q.eq("roomId", r._id))
          .take(25),
      ),
    );
    const projectMemories = projectMemoriesLists.flat();

    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const companyNodeId = `company:${args.workspaceId}`;
    nodes.push({
      id: companyNodeId,
      type: "company",
      label: workspace?.name ?? "Company",
      subtitle: "Workspace Root",
      scope: "company",
    });

    for (const r of filteredRooms) {
      const pid = `project:${r._id}`;
      nodes.push({
        id: pid,
        type: "project",
        label: r.name,
        subtitle: r.clientName ? `Client · ${r.clientName}` : "Internal Project",
        scope: "project",
        projectId: r._id,
      });
      edges.push({ id: `e:${companyNodeId}:${pid}`, from: companyNodeId, to: pid, relation: "owns" });
    }

    for (const a of agents) {
      const aid = `agent:${a._id}`;
      nodes.push({
        id: aid,
        type: "agent",
        label: a.name,
        subtitle: a.systemRole === "chief_of_staff" ? "Chief of Staff" : "Specialist",
        scope: "agent",
      });
      edges.push({ id: `e:${companyNodeId}:${aid}`, from: companyNodeId, to: aid, relation: "employs" });
    }

    if (!args.projectId && !args.kind) {
      for (const s of sops.slice(0, 10)) {
        const sid = `sop:${s._id}`;
        nodes.push({
          id: sid,
          type: "sop",
          label: s.title,
          subtitle: s.status === "active" ? "Active SOP" : "Draft SOP",
          scope: "company",
        });
        edges.push({ id: `e:${companyNodeId}:${sid}`, from: companyNodeId, to: sid, relation: "governs" });
      }
    }

    for (const c of contactProfiles) {
      if (args.projectId) continue;
      const cid = `contact:${c._id}`;
      nodes.push({
        id: cid,
        type: "contact",
        label: c.displayName || c.remoteJid.split("@")[0],
        subtitle: [c.preferredLanguage, c.communicationStyle].filter(Boolean).join(" · ") || "WhatsApp Contact",
        scope: "contact",
        rawTable: "contactProfiles",
        rawId: c._id,
      });
      edges.push({
        id: `e:${cid}:agent:${c.agentId}`,
        from: cid,
        to: `agent:${c.agentId}`,
        relation: "bonds_with",
      });
    }

    const matchKind = (k?: string) => !args.kind || k === args.kind;
    const matchSup = (s?: string) => Boolean(args.includeSuperseded) || !s;

    if (!args.projectId) {
      for (const m of companyMemories) {
        if (!matchKind(m.kind)) continue;
        const mid = `cmem:${m._id}`;
        nodes.push({
          id: mid,
          type: "memory",
          label: m.text,
          subtitle: m.sourceRoomName ? `From ${m.sourceRoomName}` : "Company Memory",
          scope: "company",
          memoryKind: m.kind,
          rawTable: "companyMemories",
          rawId: m._id,
        });
        edges.push({ id: `e:${companyNodeId}:${mid}`, from: companyNodeId, to: mid, relation: m.kind ?? "fact" });
      }

      for (const m of userMemories) {
        if (!matchKind(m.kind) || !matchSup(m.supersededAt)) continue;
        const mid = `umem:${m._id}`;
        nodes.push({
          id: mid,
          type: "memory",
          label: m.text,
          subtitle: "Personal Preference",
          scope: "user",
          memoryKind: m.kind ?? "preference",
          supersededAt: m.supersededAt,
          rawTable: "userMemories",
          rawId: m._id,
        });
        edges.push({ id: `e:${companyNodeId}:${mid}`, from: companyNodeId, to: mid, relation: "prefers" });
      }

      for (const m of agentMemories) {
        if (!matchKind(m.kind) || !matchSup(m.supersededAt)) continue;
        const mid = `amem:${m._id}`;
        nodes.push({
          id: mid,
          type: "memory",
          label: m.text,
          subtitle: "Agent Note",
          scope: "agent",
          memoryKind: m.kind,
          supersededAt: m.supersededAt,
          rawTable: "agentMemories",
          rawId: m._id,
        });
        edges.push({ id: `e:agent:${m.agentId}:${mid}`, from: `agent:${m.agentId}`, to: mid, relation: "remembers" });
      }
    }

    for (const m of projectMemories) {
      if (args.projectId && m.roomId !== args.projectId) continue;
      if (!matchKind(m.kind) || !matchSup(m.supersededAt)) continue;
      const mid = `pmem:${m._id}`;
      nodes.push({
        id: mid,
        type: "memory",
        label: m.text,
        subtitle: "Project-Isolated Memory",
        scope: "project",
        projectId: m.roomId,
        memoryKind: m.kind,
        supersededAt: m.supersededAt,
        rawTable: "projectMemories",
        rawId: m._id,
      });
      edges.push({
        id: `e:project:${m.roomId}:${mid}`,
        from: `project:${m.roomId}`,
        to: mid,
        relation: m.kind ?? "fact",
      });
    }

    return {
      nodes,
      edges,
      projects: rooms.map((r) => ({ _id: r._id, name: r.name, clientName: r.clientName })),
    };
  },
});

export const supersedeOrDeleteNode = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    rawTable: v.union(
      v.literal("companyMemories"),
      v.literal("projectMemories"),
      v.literal("userMemories"),
      v.literal("agentMemories"),
      v.literal("contactProfiles"),
    ),
    rawId: v.string(),
    mode: v.union(v.literal("supersede"), v.literal("delete")),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const now = new Date().toISOString();

    if (args.rawTable === "userMemories") {
      const doc = await ctx.db.get("userMemories", args.rawId as Id<"userMemories">);
      if (!doc || doc.workspaceId !== args.workspaceId) throw new ConvexError({ code: "NOT_FOUND", message: "Memory not found" });
      if (doc.userId !== user._id) {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "You can only modify your own personal memories.",
        });
      }
      if (args.mode === "supersede") {
        await ctx.db.patch("userMemories", doc._id, { supersededAt: now, updatedAt: now });
      } else {
        await ctx.db.delete("userMemories", doc._id);
      }
      return null;
    }

    await requireEditorRole(ctx, args.workspaceId);

    if (args.rawTable === "companyMemories") {
      const doc = await ctx.db.get("companyMemories", args.rawId as Id<"companyMemories">);
      if (!doc || doc.workspaceId !== args.workspaceId) throw new ConvexError({ code: "NOT_FOUND", message: "Memory not found" });
      await ctx.db.delete("companyMemories", doc._id);
    } else if (args.rawTable === "projectMemories") {
      const doc = await ctx.db.get("projectMemories", args.rawId as Id<"projectMemories">);
      if (!doc || doc.workspaceId !== args.workspaceId) throw new ConvexError({ code: "NOT_FOUND", message: "Memory not found" });
      if (args.mode === "supersede") {
        await ctx.db.patch("projectMemories", doc._id, { supersededAt: now, updatedAt: now });
      } else {
        await ctx.db.delete("projectMemories", doc._id);
      }
    } else if (args.rawTable === "agentMemories") {
      const doc = await ctx.db.get("agentMemories", args.rawId as Id<"agentMemories">);
      if (!doc || doc.workspaceId !== args.workspaceId) throw new ConvexError({ code: "NOT_FOUND", message: "Memory not found" });
      if (args.mode === "supersede") {
        await ctx.db.patch("agentMemories", doc._id, { supersededAt: now, updatedAt: now });
      } else {
        await ctx.db.delete("agentMemories", doc._id);
      }
    } else if (args.rawTable === "contactProfiles") {
      const doc = await ctx.db.get("contactProfiles", args.rawId as Id<"contactProfiles">);
      if (!doc || doc.workspaceId !== args.workspaceId) throw new ConvexError({ code: "NOT_FOUND", message: "Profile not found" });
      await ctx.db.delete("contactProfiles", doc._id);
    }
    return null;
  },
});

export const applyLearnedInsights = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    remoteJid: v.optional(v.string()),
    senderName: v.optional(v.string()),
    roomId: v.optional(v.id("rooms")),
    userId: v.optional(v.id("users")),
    preferredLanguage: v.optional(v.string()),
    communicationStyle: v.optional(v.string()),
    contactSummary: v.optional(v.string()),
    projectFact: v.optional(v.string()),
    projectFactKind: v.optional(memoryKind),
    userPreference: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = new Date().toISOString();

    if (args.remoteJid && (args.preferredLanguage || args.communicationStyle || args.contactSummary)) {
      const existing = await ctx.db
        .query("contactProfiles")
        .withIndex("by_agent_and_jid", (q) =>
          q.eq("agentId", args.agentId).eq("remoteJid", args.remoteJid!),
        )
        .unique();
      if (existing) {
        await ctx.db.patch("contactProfiles", existing._id, {
          displayName: args.senderName || existing.displayName,
          preferredLanguage: args.preferredLanguage || existing.preferredLanguage,
          communicationStyle: args.communicationStyle || existing.communicationStyle,
          summary: args.contactSummary || existing.summary,
          interactionCount: existing.interactionCount + 1,
          lastInteractionAt: now,
        });
      } else {
        await ctx.db.insert("contactProfiles", {
          workspaceId: args.workspaceId,
          agentId: args.agentId,
          remoteJid: args.remoteJid,
          displayName: args.senderName,
          preferredLanguage: args.preferredLanguage,
          communicationStyle: args.communicationStyle,
          summary: args.contactSummary || "New WhatsApp contact",
          interactionCount: 1,
          lastInteractionAt: now,
        });
      }
    }

    if (args.roomId && args.projectFact) {
      await ctx.db.insert("projectMemories", {
        workspaceId: args.workspaceId,
        roomId: args.roomId,
        text: args.projectFact.slice(0, 400),
        kind: args.projectFactKind ?? "client_fact",
        updatedAt: now,
      });
    }

    if (args.userId && args.userPreference) {
      await ctx.db.insert("userMemories", {
        workspaceId: args.workspaceId,
        userId: args.userId,
        text: args.userPreference.slice(0, 400),
        kind: "preference",
        updatedAt: now,
      });
    }

    return null;
  },
});

export const extractAndLearnFromChat = internalAction({
  args: {
    workspaceId: v.id("workspaces"),
    agentId: v.id("agents"),
    userMessage: v.string(),
    assistantReply: v.string(),
    remoteJid: v.optional(v.string()),
    senderName: v.optional(v.string()),
    roomId: v.optional(v.id("rooms")),
    userId: v.optional(v.id("users")),
  },
  handler: async (ctx, args): Promise<null> => {
    try {
      const apiKey = await resolveOpenAiKey(ctx);
      const raw = await createResponse({
        modelSpec: MODEL_IDS.lite,
        apiKey,
        instructions: [
          "Extract ONLY concrete, durable bonding preferences or facts from this single exchange.",
          "Return empty strings when nothing worth remembering was shared (e.g. generic greetings).",
          "Never invent facts.",
        ].join(" "),
        input: `User (${args.senderName || "User"}): ${args.userMessage}\nAgent: ${args.assistantReply}`,
        maxOutputTokens: 400,
        jsonSchema: {
          name: "memory_extraction",
          schema: {
            type: "object",
            properties: {
              preferredLanguage: { type: "string", description: "e.g. Bahasa Indonesia, English, or empty" },
              communicationStyle: { type: "string", description: "e.g. Casual & concise, Formal, or empty" },
              contactSummary: { type: "string", description: "Short 1-line summary of what this contact cares about, or empty" },
              projectFact: { type: "string", description: "Durable client/project decision or fact, or empty" },
              projectFactKind: { type: "string", enum: ["decision", "client_fact", "preference", "constraint"] },
              userPreference: { type: "string", description: "Durable user preference, or empty" },
            },
            required: [
              "preferredLanguage",
              "communicationStyle",
              "contactSummary",
              "projectFact",
              "projectFactKind",
              "userPreference",
            ],
            additionalProperties: false,
          },
        },
      });
      const parsed = JSON.parse(raw) as {
        preferredLanguage?: string;
        communicationStyle?: string;
        contactSummary?: string;
        projectFact?: string;
        projectFactKind?: "decision" | "client_fact" | "preference" | "constraint";
        userPreference?: string;
      };
      const hasAny =
        parsed.preferredLanguage?.trim() ||
        parsed.communicationStyle?.trim() ||
        parsed.contactSummary?.trim() ||
        parsed.projectFact?.trim() ||
        parsed.userPreference?.trim();
      if (!hasAny) return null;

      await ctx.runMutation(internal.ontology.applyLearnedInsights, {
        workspaceId: args.workspaceId,
        agentId: args.agentId,
        remoteJid: args.remoteJid,
        senderName: args.senderName,
        roomId: args.roomId,
        userId: args.userId,
        preferredLanguage: parsed.preferredLanguage?.trim() || undefined,
        communicationStyle: parsed.communicationStyle?.trim() || undefined,
        contactSummary: parsed.contactSummary?.trim() || undefined,
        projectFact: parsed.projectFact?.trim() || undefined,
        projectFactKind: parsed.projectFactKind,
        userPreference: parsed.userPreference?.trim() || undefined,
      });
    } catch {
      // Best-effort background learning; never fail the main chat flow.
    }
    return null;
  },
});
