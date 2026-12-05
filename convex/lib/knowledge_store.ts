import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import {
  DEFAULT_KNOWLEDGE_SETTINGS,
  KNOWLEDGE_LIMITS,
  formatPassages,
  type KnowledgeSettings,
  type PromptKnowledge,
} from "./knowledge";

export async function loadKnowledgeSettings(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
): Promise<KnowledgeSettings> {
  const row = await ctx.db
    .query("knowledgeSettings")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .unique();
  if (!row) return DEFAULT_KNOWLEDGE_SETTINGS;
  return {
    ragEnabled: row.ragEnabled,
    topK: row.topK,
    memoryEnabled: row.memoryEnabled,
    maxMemories: row.maxMemories,
  };
}

export type Audience = "internal" | "external";

export type KnowledgeRun = {
  /** Goes into the system prompt. */
  prompt: PromptKnowledge | undefined;
  /** Stored on the run trace so the action knows which tools to offer. Set server-side only. */
  trace:
    | { workspaceId: Id<"workspaces">; agentId: Id<"agents">; search: boolean; memory: boolean; audience: Audience }
    | undefined;
};

/** Decides which knowledge tools an agent gets and loads its memory notes. */
export async function loadKnowledgeForRun(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  agentId: Id<"agents">,
  audience: Audience = "internal",
): Promise<KnowledgeRun> {
  const settings = await loadKnowledgeSettings(ctx, workspaceId);
  const agent = await ctx.db.get("agents", agentId);
  const isProjectAgent = agent?.scope === "project";
  let search = false;
  if (settings.ragEnabled) {
    if (audience === "external") {
      // External contacts may only search documents explicitly marked "external" (Client-Safe).
      const [companyDocs, agentDocs] = await Promise.all([
        isProjectAgent
          ? Promise.resolve([])
          : ctx.db
              .query("knowledgeDocs")
              .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
              .take(100),
        ctx.db
          .query("agentDocs")
          .withIndex("by_agent", (q) => q.eq("agentId", agentId))
          .take(25),
      ]);
      search =
        companyDocs.some((d) => d.visibility === "external") ||
        agentDocs.some((d) => d.visibility === "external");
    } else {
      // Offer search when there is company knowledge (for workspace agents) OR agent-specific reference files.
      const anyCompanyDoc = isProjectAgent
        ? null
        : await ctx.db
            .query("knowledgeDocs")
            .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
            .first();
      if (anyCompanyDoc !== null) {
        search = true;
      } else {
        const anyAgentDoc = await ctx.db
          .query("agentDocs")
          .withIndex("by_agent", (q) => q.eq("agentId", agentId))
          .first();
        if (anyAgentDoc !== null) {
          search = true;
        } else if (!isProjectAgent) {
          const [anyMarketingDoc, anyMarketingRoom] = await Promise.all([
            ctx.db
              .query("marketingDocs")
              .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
              .first(),
            ctx.db
              .query("rooms")
              .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", workspaceId))
              .take(50),
          ]);
          search =
            anyMarketingDoc !== null ||
            anyMarketingRoom.some((r) => Boolean(r.marketingKind));
        }
      }
    }
  }
  // External contacts never read or write internal agent persistent memories.
  const memory = audience === "internal" && settings.memoryEnabled;
  if (!search && !memory) return { prompt: undefined, trace: undefined };
  const notes = memory
    ? await ctx.db
        .query("agentMemories")
        .withIndex("by_agent", (q) => q.eq("agentId", agentId))
        .order("desc")
        .take(Math.min(settings.maxMemories, KNOWLEDGE_LIMITS.memoryHardCap))
    : [];
  return {
    prompt: { search, memory, memories: notes.reverse().map((m) => m.text) },
    trace: { workspaceId, agentId, search, memory, audience },
  };
}

/** Best matching passages for a query, as text for the model. */
export async function searchPassages(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  query: string,
  agentId?: Id<"agents">,
  audience: Audience = "internal",
): Promise<string> {
  const text = query.trim().slice(0, 300);
  if (!text) return "Provide a search query.";
  const settings = await loadKnowledgeSettings(ctx, workspaceId);
  const agent = agentId ? await ctx.db.get("agents", agentId) : null;
  const isProjectAgent = agent?.scope === "project";
  const takeCount = audience === "external" ? settings.topK * 4 : settings.topK;

  const companyHits: Doc<"knowledgeChunks">[] = isProjectAgent
    ? []
    : await ctx.db
        .query("knowledgeChunks")
        .withSearchIndex("search_text", (q) => q.search("text", text).eq("workspaceId", workspaceId))
        .take(takeCount);
  const agentHits: Doc<"agentChunks">[] = agentId
    ? await ctx.db
        .query("agentChunks")
        .withSearchIndex("search_text", (q) => q.search("text", text).eq("agentId", agentId))
        .take(takeCount)
    : [];

  let filteredCompanyHits = companyHits;
  let filteredAgentHits = agentHits;

  if (audience === "external") {
    const companyDocIds = Array.from(new Set(companyHits.map((h) => h.docId)));
    const agentDocIds = Array.from(new Set(agentHits.map((h) => h.docId)));
    const [companyDocs, agentDocs] = await Promise.all([
      Promise.all(companyDocIds.map((id) => ctx.db.get("knowledgeDocs", id))),
      Promise.all(agentDocIds.map((id) => ctx.db.get("agentDocs", id))),
    ]);
    const allowedCompany = new Set(
      companyDocs.filter((d) => d && d.visibility === "external").map((d) => d!._id),
    );
    const allowedAgent = new Set(
      agentDocs.filter((d) => d && d.visibility === "external").map((d) => d!._id),
    );
    filteredCompanyHits = companyHits.filter((h) => allowedCompany.has(h.docId));
    filteredAgentHits = agentHits.filter((h) => allowedAgent.has(h.docId));
  }

  let marketingPassages: Array<{ title: string; text: string }> = [];
  if (audience === "internal" && !isProjectAgent) {
    const terms = text.toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
    const [mDocs, wsRooms] = await Promise.all([
      ctx.db
        .query("marketingDocs")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
        .take(40),
      ctx.db
        .query("rooms")
        .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", workspaceId))
        .take(50),
    ]);
    const marketingRooms = wsRooms.filter((r) => Boolean(r.marketingKind) && r.status !== "archived");

    const projectPassages: Array<{ title: string; text: string }> = [];
    for (const mr of marketingRooms.slice(0, 10)) {
      const [canvasItems, memories, srcChunks] = await Promise.all([
        ctx.db
          .query("projectCanvasItems")
          .withIndex("by_room", (q) => q.eq("roomId", mr._id))
          .take(15),
        ctx.db
          .query("projectMemories")
          .withIndex("by_room", (q) => q.eq("roomId", mr._id))
          .take(20),
        ctx.db
          .query("projectDocChunks")
          .withSearchIndex("search_text", (q) => q.search("text", text).eq("roomId", mr._id))
          .take(2),
      ]);
      for (const ch of srcChunks) {
        projectPassages.push({
          title: `${ch.title} (${mr.name})`,
          text: ch.text.slice(0, 900),
        });
      }
      for (const item of canvasItems) {
        const hay = `${item.title}\n${item.content}`.toLowerCase();
        if (terms.length === 0 || terms.some((t) => hay.includes(t))) {
          projectPassages.push({
            title: `${item.title} (${mr.name})`,
            text: item.content.slice(0, 900),
          });
        }
      }
      const matchingMem = memories
        .filter((m) => !m.supersededAt)
        .filter((m) => {
          const hay = m.text.toLowerCase();
          return terms.length === 0 || terms.some((t) => hay.includes(t));
        })
        .slice(0, 2);
      if (matchingMem.length > 0) {
        projectPassages.push({
          title: `Memory (${mr.name})`,
          text: matchingMem.map((m) => `- ${m.text}`).join("\n"),
        });
      }
    }

    const legacyPassages = mDocs
      .filter((d) => {
        if (d.status === "archived") return false;
        const hay = `${d.title}\n${d.content}`.toLowerCase();
        return terms.length === 0 || terms.some((t) => hay.includes(t));
      })
      .slice(0, 2)
      .map((d) => ({
        title: `${d.title} (Marketing)`,
        text: d.content.slice(0, 900),
      }));

    marketingPassages = [...projectPassages, ...legacyPassages].slice(0, 4);
  }

  const combined = [
    ...filteredAgentHits.map((h) => ({ title: `${h.title} (Agent file)`, text: h.text })),
    ...filteredCompanyHits.map((h) => ({ title: h.title, text: h.text })),
    ...marketingPassages,
  ].slice(0, settings.topK);
  return formatPassages(combined);
}

/** Saves one note, skipping duplicates and dropping the oldest notes past the limit. */
export async function saveMemory(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  agentId: Id<"agents">,
  fact: string,
): Promise<string> {
  const text = fact.trim().replace(/\s+/g, " ").slice(0, KNOWLEDGE_LIMITS.memoryText);
  if (!text) return "Nothing to save.";
  const agent = await ctx.db.get("agents", agentId);
  if (!agent || agent.workspaceId !== workspaceId) return "Memory is not available.";
  const settings = await loadKnowledgeSettings(ctx, workspaceId);
  if (!settings.memoryEnabled) return "Memory is turned off for this workspace.";
  const limit = Math.min(settings.maxMemories, KNOWLEDGE_LIMITS.memoryHardCap);
  const existing = await ctx.db
    .query("agentMemories")
    .withIndex("by_agent", (q) => q.eq("agentId", agentId))
    .order("desc")
    .take(limit + 1);
  if (existing.some((m) => m.text.toLowerCase() === text.toLowerCase())) return "Already remembered.";
  await ctx.db.insert("agentMemories", { workspaceId, agentId, text });
  // existing is newest first; after this insert the oldest overflow entries go.
  for (const old of existing.slice(limit - 1)) await ctx.db.delete("agentMemories", old._id);
  return "Saved to memory.";
}
