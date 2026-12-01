import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

/** Counts one run against the agent's daily limit. Returns false (and counts nothing) once the limit is reached. */
export async function tryConsumeRun(
  ctx: MutationCtx,
  agentId: Id<"agents">,
  limit: number,
): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const counter = await ctx.db
    .query("agentRunCounters")
    .withIndex("by_agent_and_day", (q) => q.eq("agentId", agentId).eq("day", day))
    .unique();
  if (counter && counter.count >= limit) return false;
  if (counter) {
    await ctx.db.patch("agentRunCounters", counter._id, { count: counter.count + 1 });
  } else {
    await ctx.db.insert("agentRunCounters", { agentId, day, count: 1 });
  }
  return true;
}

/** Like tryConsumeRun, but throws a user-facing error when the limit is reached. */
export async function consumeRun(
  ctx: MutationCtx,
  agentId: Id<"agents">,
  limit: number,
): Promise<void> {
  if (!(await tryConsumeRun(ctx, agentId, limit))) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: `Daily run limit reached (${limit}). Raise it under More, or try again tomorrow.`,
    });
  }
}
