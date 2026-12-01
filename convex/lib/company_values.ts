import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

export const VALUE_LIMITS = { maxValues: 12, name: 60, description: 500 } as const;

export type PromptValue = { name: string; description: string };

/** Company values, injected into every agent's system prompt at run time. */
export async function loadCompanyValues(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
): Promise<PromptValue[]> {
  const values = await ctx.db
    .query("companyValues")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .take(VALUE_LIMITS.maxValues);
  return values.map((x) => ({ name: x.name, description: x.description }));
}

export function buildValuesBlock(values: PromptValue[] | undefined): string {
  if (!values || values.length === 0) return "";
  const lines = values.map((x) => `- ${x.name}: ${x.description}`).join("\n");
  return `## Company values (let these guide your tone and judgment)\n${lines}`;
}
