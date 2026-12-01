import type { ActionCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { RunTrace } from "../schema/test_chat";
import type { ToolDefinition } from "./gateway";
import {
  SOP_LOOKUP_TOOL,
  USER_REMEMBER_TOOL,
  companyToolDefinitions,
} from "./company_context";
import { REMEMBER_TOOL, SEARCH_TOOL, knowledgeToolDefinitions } from "./knowledge";
import {
  CANVAS_CREATE_TOOL,
  CANVAS_UPDATE_TOOL,
  PROJECT_REMEMBER_TOOL,
  PROJECT_SEARCH_TOOL,
  normalizeMemoryKind,
  projectToolDefinitions,
} from "./project_context";
import { readStringArg } from "./web_tools";

function readOptionalStringArg(raw: string, key: string): string | undefined {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const value = parsed[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  } catch {
    return undefined;
  }
  return undefined;
}

type KnowledgeTools = { definitions: ToolDefinition[]; run: (name: string, rawArguments: string) => Promise<string> };

/** Tool runner for an agent run. Ids come from the trace written by the server, never from the model. */
export function knowledgeTools(
  ctx: ActionCtx,
  trace: RunTrace,
  messageId?: Id<"roomMessages">,
): KnowledgeTools | undefined {
  const k = trace.knowledge;
  const p = trace.project;
  const c = trace.company;
  const canEditShared = c?.canEditSharedMemory ?? true;
  const workspaceId = c?.workspaceId ?? k?.workspaceId ?? p?.workspaceId;
  const record = async (
    action: string,
    summary: string,
    outcome: "allowed" | "blocked" | "error",
    resultNote?: string,
  ) => {
    if (!workspaceId) return;
    try {
      await ctx.runMutation(internal.governance.recordLineage, {
        workspaceId,
        userId: c?.userId,
        agentId: k?.agentId,
        agentName: p?.agentName,
        roomId: p?.roomId,
        action,
        summary,
        outcome,
        resultNote,
      });
    } catch {
      // Governance logging never breaks an active run.
    }
  };
  const definitions: ToolDefinition[] = [
    ...(k ? knowledgeToolDefinitions({ search: k.search, memory: k.memory && canEditShared }) : []),
    ...(p
      ? projectToolDefinitions({
          hasDocs: p.hasDocs,
          memory: p.memory && canEditShared,
          canvas: Boolean(p.canvas) && canEditShared,
        })
      : []),
    ...(c
      ? companyToolDefinitions({
          hasActiveSops: c.hasActiveSops,
          userMemory: c.audience !== "external",
        })
      : []),
  ];
  if (definitions.length === 0) return undefined;
  return {
    definitions,
    run: async (name, rawArguments): Promise<string> => {
      if (name === SEARCH_TOOL && k?.search) {
        const query = readStringArg(rawArguments, "query");
        const out = await ctx.runQuery(internal.knowledge.runSearch, {
          workspaceId: k.workspaceId,
          query,
          agentId: k.agentId,
          audience: k.audience ?? trace.audience ?? "internal",
        });
        await record("knowledge_search", query, "allowed");
        return out;
      }
      if (name === REMEMBER_TOOL && k?.memory) {
        const fact = readStringArg(rawArguments, "fact");
        if (!canEditShared) {
          await record("agent_memory", fact, "blocked", "Viewer permission cannot edit shared memory");
          return "Tool is unavailable for your current permissions.";
        }
        const out = await ctx.runMutation(internal.knowledge.runRemember, {
          workspaceId: k.workspaceId,
          agentId: k.agentId,
          fact,
        });
        await record("agent_memory", fact, "allowed", out);
        return out;
      }
      if (name === PROJECT_SEARCH_TOOL && p?.hasDocs) {
        const query = readStringArg(rawArguments, "query");
        const out = await ctx.runQuery(internal.projects.runSearch, {
          roomId: p.roomId,
          query,
        });
        await record("project_doc_search", query, "allowed");
        return out;
      }
      if (name === PROJECT_REMEMBER_TOOL && p?.memory) {
        const fact = readStringArg(rawArguments, "fact");
        if (!canEditShared) {
          await record("project_memory", fact, "blocked", "Viewer permission cannot edit project memory");
          return "Tool is unavailable for your current permissions.";
        }
        const out = await ctx.runMutation(internal.projects.runRemember, {
          roomId: p.roomId,
          workspaceId: p.workspaceId,
          agentName: p.agentName,
          fact,
          kind: normalizeMemoryKind(readOptionalStringArg(rawArguments, "kind")),
          replaces: readOptionalStringArg(rawArguments, "replaces"),
        });
        await record("project_memory", fact, "allowed", out);
        return out;
      }
      if (name === CANVAS_CREATE_TOOL && p?.canvas) {
        if (!canEditShared) {
          await record("canvas_create", rawArguments.slice(0, 120), "blocked", "Viewer permission cannot edit canvas");
          return "Tool is unavailable for your current permissions.";
        }
        try {
          JSON.parse(rawArguments || "{}");
        } catch {
          return "Tool arguments were truncated or invalid JSON. Retry with slightly shorter content.";
        }
        const rawKind = readOptionalStringArg(rawArguments, "kind");
        const kind = rawKind === "code" || rawKind === "web" ? rawKind : "doc";
        const title = readOptionalStringArg(rawArguments, "title") ?? "Agent Draft";
        const content = readOptionalStringArg(rawArguments, "content");
        const url = readOptionalStringArg(rawArguments, "url");
        if (kind !== "web" && !content) {
          return "Error: content cannot be empty when creating a doc or code tab. Include the full content.";
        }
        const out = await ctx.runMutation(internal.projects.runCreateCanvasItem, {
          roomId: p.roomId,
          workspaceId: p.workspaceId,
          agentName: p.agentName,
          messageId,
          kind,
          title,
          content,
          url,
        });
        await record("canvas_create", title, "allowed", out);
        return out;
      }
      if (name === CANVAS_UPDATE_TOOL && p?.canvas) {
        if (!canEditShared) {
          await record("canvas_update", rawArguments.slice(0, 120), "blocked", "Viewer permission cannot edit canvas");
          return "Tool is unavailable for your current permissions.";
        }
        try {
          JSON.parse(rawArguments || "{}");
        } catch {
          return "Tool arguments were truncated or invalid JSON. Retry with slightly shorter content.";
        }
        const itemId = readOptionalStringArg(rawArguments, "itemId");
        const title = readOptionalStringArg(rawArguments, "title");
        const content = readStringArg(rawArguments, "content");
        if (!content.trim()) {
          return "Error: content cannot be empty. Pass the full document or HTML/CSS code in `content`.";
        }
        const rawMode = readOptionalStringArg(rawArguments, "mode");
        const mode = rawMode === "append" ? "append" : "replace";
        const out = await ctx.runMutation(internal.projects.runUpdateCanvasItem, {
          roomId: p.roomId,
          workspaceId: p.workspaceId,
          agentName: p.agentName,
          messageId,
          itemId,
          activeCanvasItemId: p.activeCanvasItemId,
          title,
          content,
          mode,
        });
        await record("canvas_update", title ?? itemId ?? "Active tab", "allowed", out);
        return out;
      }
      if (name === SOP_LOOKUP_TOOL && c?.hasActiveSops) {
        const query = readStringArg(rawArguments, "query");
        const out = await ctx.runQuery(internal.sops.runLookup, {
          workspaceId: c.workspaceId,
          query,
          audience: c.audience ?? trace.audience ?? "internal",
        });
        await record("sop_lookup", query, "allowed");
        return out;
      }
      if (name === USER_REMEMBER_TOOL && c && c.audience !== "external") {
        const fact = readStringArg(rawArguments, "fact");
        const replaces = readOptionalStringArg(rawArguments, "replaces");
        const out = await ctx.runMutation(internal.knowledge.runRememberUser, {
          workspaceId: c.workspaceId,
          userId: c.userId,
          fact,
          replaces,
        });
        await record("user_memory", fact, "allowed", out);
        return out;
      }
      await record(name, rawArguments.slice(0, 120), "blocked", "Unavailable for current permissions");
      return "Tool is unavailable for your current permissions.";
    },
  };
}
