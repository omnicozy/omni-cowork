import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { ToolDefinition } from "./gateway";

export const SOP_LOOKUP_TOOL = "lookup_sop";
export const USER_REMEMBER_TOOL = "remember_user_preference";

export const COMPANY_CONTEXT_LIMITS = {
  maxSopsShown: 30,
  maxUserMemories: 40,
  memoryText: 300,
  sopBodyMax: 6000,
} as const;

export type ActingUserProfile = {
  name: string;
  companyRole: string;
  title?: string;
  department?: string;
  language?: string;
  timezone?: string;
};

/** Formats the acting user's identity, company role, and preferences for the system prompt. */
export function buildActingUserBlock(profile: ActingUserProfile): string {
  const lines = [
    `- Name: ${profile.name}`,
    `- Company Role: ${profile.companyRole}`,
    profile.title && `- Job Title: ${profile.title}`,
    profile.department && `- Department: ${profile.department}`,
    profile.language && `- Preferred Language: ${profile.language}`,
    profile.timezone && `- Timezone: ${profile.timezone}`,
  ].filter((line): line is string => Boolean(line));

  return `## Acting User\nYou are assisting this team member inside the company:\n${lines.join("\n")}`;
}

/** Lists active SOP titles and instructs the agent how to retrieve full procedures safely. */
export function buildActiveSopsBlock(
  sops: { title: string; department?: string }[],
): string {
  if (sops.length === 0) return "";
  const shown = sops.slice(0, COMPANY_CONTEXT_LIMITS.maxSopsShown);
  const lines = shown.map((s) => `- ${s.title}${s.department ? ` (${s.department})` : ""}`);
  if (sops.length > shown.length) {
    lines.push(`- (...and ${sops.length - shown.length} more active SOPs)`);
  }
  return [
    "## Active Company SOPs",
    "Follow these active Standard Operating Procedures when relevant:",
    lines.join("\n"),
    `Use the ${SOP_LOOKUP_TOOL} tool to read the full steps of an active SOP before answering procedural questions. Cite the SOP title when using it, and if no active SOP covers a question, say so instead of guessing.`,
  ].join("\n");
}

/** Formats per-user personal memory notes inside this company. */
export function buildUserMemoryBlock(memories: string[]): string {
  const notes =
    memories.length > 0
      ? memories.map((m) => `- ${m}`).join("\n")
      : "- (no personal preferences saved yet)";
  return [
    "## Personal User Memory",
    "Private preferences and notes for the current user only (never shared with coworkers or other companies):",
    notes,
    `Use the ${USER_REMEMBER_TOOL} tool when the user shares a lasting personal preference (tone, language, formatting, sign-off). Never save passwords, tokens, or secrets.`,
  ].join("\n");
}

/** Tool definitions for company SOP lookup and personal user memory. */
export function companyToolDefinitions({
  hasActiveSops,
  userMemory,
}: {
  hasActiveSops: boolean;
  userMemory: boolean;
}): ToolDefinition[] {
  const tools: ToolDefinition[] = [];
  if (hasActiveSops) {
    tools.push({
      type: "function",
      function: {
        name: SOP_LOOKUP_TOOL,
        description:
          "Read the full procedure of an active company SOP matching a keyword, department, or title.",
        parameters: {
          type: "object",
          properties: { query: { type: "string" } },
          required: ["query"],
          additionalProperties: false,
        },
      },
    });
  }
  if (userMemory) {
    tools.push({
      type: "function",
      function: {
        name: USER_REMEMBER_TOOL,
        description:
          "Save or update one short, lasting personal preference or instruction specific to the acting user.",
        parameters: {
          type: "object",
          properties: {
            fact: { type: "string", description: "The new or updated personal preference." },
            replaces: {
              type: "string",
              description: "Optional text/keyword of an older preference to replace/supersede.",
            },
          },
          required: ["fact"],
          additionalProperties: false,
        },
      },
    });
  }
  return tools;
}

export type CompanyRunContext = {
  promptBlock: string;
  trace: {
    workspaceId: Id<"workspaces">;
    userId: Id<"users">;
    hasActiveSops: boolean;
    canEditSharedMemory: boolean;
    audience: "internal" | "external";
  };
};

/** Loads acting user identity, active SOPs, and private user memory for an agent run. */
export async function loadCompanyContextForRun(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
  userId: Id<"users">,
  audience: "internal" | "external" = "internal",
): Promise<CompanyRunContext> {
  if (audience === "external") {
    const allSops = await ctx.db
      .query("sops")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .take(200);
    const publicSops: Doc<"sops">[] = allSops.filter(
      (s) => s.status === "active" && s.visibility === "external",
    );
    return {
      promptBlock: buildActiveSopsBlock(publicSops),
      trace: {
        workspaceId,
        userId,
        hasActiveSops: publicSops.length > 0,
        canEditSharedMemory: false,
        audience: "external",
      },
    };
  }

  const [user, membership, settings, allSops, userMemories] = await Promise.all([
    ctx.db.get("users", userId),
    ctx.db
      .query("workspaceMembers")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", workspaceId).eq("userId", userId),
      )
      .unique(),
    ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique(),
    ctx.db
      .query("sops")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .take(200),
    ctx.db
      .query("userMemories")
      .withIndex("by_workspace_and_user", (q) =>
        q.eq("workspaceId", workspaceId).eq("userId", userId),
      )
      .order("desc")
      .take(COMPANY_CONTEXT_LIMITS.maxUserMemories),
  ]);

  const displayName =
    settings?.displayName?.trim() || user?.name?.trim() || user?.email?.trim() || "Team Member";

  const canEditSharedMemory = membership?.role !== "viewer";

  const activeSops: Doc<"sops">[] = allSops.filter((s) => s.status === "active");

  const blocks = [
    buildActingUserBlock({
      name: displayName,
      companyRole: membership?.role ?? "member",
      language: settings?.language,
      timezone: settings?.timezone,
    }),
    buildActiveSopsBlock(activeSops),
    settings?.adaptToPersonalStyle !== false
      ? buildUserMemoryBlock([...userMemories].filter((m) => !m.supersededAt).reverse().map((m) => m.text))
      : "",
  ].filter(Boolean);

  return {
    promptBlock: blocks.join("\n\n"),
    trace: {
      workspaceId,
      userId,
      hasActiveSops: activeSops.length > 0,
      canEditSharedMemory,
      audience: "internal",
    },
  };
}
