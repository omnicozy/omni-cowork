import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { DEFAULT_CONFIG } from "./agent_config";

export const WORKSPACE_DEFAULTS = {
  defaultModel: DEFAULT_CONFIG.model,
  defaultMaxRunsPerDay: DEFAULT_CONFIG.maxRunsPerDay,
  defaultMaxStepsPerRun: DEFAULT_CONFIG.maxStepsPerRun,
} as const;

export type WorkspaceDefaults = {
  defaultModel: "lite" | "pro";
  defaultMaxRunsPerDay: number;
  defaultMaxStepsPerRun: number;
};

/** Defaults applied to new agents. Falls back to the built-in values when nothing was saved. */
export async function loadWorkspaceSettings(
  ctx: QueryCtx,
  workspaceId: Id<"workspaces">,
): Promise<WorkspaceDefaults> {
  const row = await ctx.db
    .query("workspaceSettings")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .unique();
  if (!row) return { ...WORKSPACE_DEFAULTS };
  return {
    defaultModel: row.defaultModel,
    defaultMaxRunsPerDay: row.defaultMaxRunsPerDay,
    defaultMaxStepsPerRun: row.defaultMaxStepsPerRun,
  };
}
