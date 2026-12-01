import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireAgentAccess } from "./lib/auth";
import { pickConfig, resolveEffectiveSettings } from "./lib/agent_config";
import { loadWorkspaceSettings } from "./lib/workspace_settings";

function lastNDays(n: number): { day: string; label: string }[] {
  const out: { day: string; label: string }[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const day = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
    out.push({ day, label });
  }
  return out;
}

export const getAnalytics = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    const agent = await requireAgentAccess(ctx, args.agentId);
    const wsSettings = await loadWorkspaceSettings(ctx, agent.workspaceId);
    const effective = resolveEffectiveSettings(pickConfig(agent), wsSettings);

    const days = lastNDays(14);
    const today = days[days.length - 1]!.day;
    const earliestDay = days[0]!.day;

    const [
      runCounters,
      testSessions,
      rooms,
      whatsappChannel,
      checks,
      lineage,
    ] = await Promise.all([
      ctx.db
        .query("agentRunCounters")
        .withIndex("by_agent_and_day", (q) => q.eq("agentId", args.agentId))
        .order("desc")
        .take(90),
      ctx.db
        .query("testSessions")
        .withIndex("by_agent_and_user_and_last_message", (q) => q.eq("agentId", args.agentId))
        .take(40),
      ctx.db
        .query("rooms")
        .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", agent.workspaceId))
        .order("desc")
        .take(30),
      ctx.db
        .query("whatsappChannels")
        .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
        .unique(),
      ctx.db
        .query("competencyChecks")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", agent.workspaceId))
        .take(100),
      ctx.db
        .query("decisionLineage")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", agent.workspaceId))
        .order("desc")
        .take(250),
    ]);

    // 1. Daily series & run totals
    const countByDay = new Map<string, number>();
    let totalRunsAllTime = 0;
    for (const row of runCounters) {
      totalRunsAllTime += row.count;
      countByDay.set(row.day, (countByDay.get(row.day) ?? 0) + row.count);
    }

    const dailySeries = days.map(({ day, label }) => ({
      day,
      label,
      runs: countByDay.get(day) ?? 0,
    }));
    const runsToday = countByDay.get(today) ?? 0;
    const totalRuns14d = dailySeries.reduce((sum, d) => sum + d.runs, 0);

    // 2. Channel breakdown & token estimation
    let testChatRuns = 0;
    let testChatErrors = 0;
    let totalChars = 0;

    const testMessageBatches = await Promise.all(
      testSessions.slice(0, 20).map((s) =>
        ctx.db
          .query("testMessages")
          .withIndex("by_session", (q) => q.eq("sessionId", s._id))
          .take(80),
      ),
    );
    for (const msgs of testMessageBatches) {
      for (const m of msgs) {
        totalChars += m.content.length;
        if (m.role === "assistant") {
          if (m.status === "error") testChatErrors += 1;
          else if (m.status === "done") testChatRuns += 1;
        }
      }
    }

    const agentRooms = rooms.filter((r) => r.participantAgentIds.includes(args.agentId));
    let suiteRuns = 0;
    let suiteErrors = 0;

    const roomMsgBatches = await Promise.all(
      agentRooms.slice(0, 15).map((r) =>
        ctx.db
          .query("roomMessages")
          .withIndex("by_room", (q) => q.eq("roomId", r._id))
          .order("desc")
          .take(80),
      ),
    );
    for (const msgs of roomMsgBatches) {
      for (const m of msgs) {
        if (m.sender.type === "agent" && m.sender.agentId === args.agentId) {
          totalChars += m.content.length;
          if (m.status === "error") suiteErrors += 1;
          else if (m.status === "done") suiteRuns += 1;
        } else if (m.sender.type === "user") {
          totalChars += m.content.length;
        }
      }
    }

    let whatsappRuns = 0;
    if (whatsappChannel) {
      const waMsgs = await ctx.db
        .query("whatsappMessages")
        .withIndex("by_channel", (q) => q.eq("channelId", whatsappChannel._id))
        .order("desc")
        .take(200);
      for (const m of waMsgs) {
        totalChars += m.content.length;
        if (m.role === "assistant") whatsappRuns += 1;
      }
    }

    // Add system prompt overhead estimate per recorded reply
    const totalReplies = testChatRuns + suiteRuns + whatsappRuns;
    const estimatedInputTokens = Math.round(totalChars * 0.15) + totalReplies * 650;
    const estimatedOutputTokens = Math.round(totalChars * 0.15);
    const estimatedTotalTokens = estimatedInputTokens + estimatedOutputTokens;
    // Blended estimate: Lite ~$0.0004 / 1K tokens, Pro ~$0.004 / 1K tokens
    const ratePerThousand = effective.model === "pro" ? 0.004 : 0.0004;
    const estimatedCostUsd = Number(((estimatedTotalTokens / 1000) * ratePerThousand).toFixed(4));

    const totalErrors = testChatErrors + suiteErrors;
    const successRate =
      totalReplies + totalErrors > 0
        ? Math.round((totalReplies / (totalReplies + totalErrors)) * 100)
        : null;

    // 3. Accuracy checks
    const agentChecks = checks.filter((c) => c.agentId === args.agentId);
    const passedChecks = agentChecks.filter((c) => c.lastStatus === "pass").length;
    const failedChecks = agentChecks.filter((c) => c.lastStatus === "fail").length;
    const evaluatedChecks = passedChecks + failedChecks;
    const accuracyRate =
      evaluatedChecks > 0 ? Math.round((passedChecks / evaluatedChecks) * 100) : null;

    // 4. Governance & Tool breakdown
    const agentLineage = lineage.filter((l) => l.agentId === args.agentId);
    let allowedActions = 0;
    let blockedActions = 0;
    const actionCounts = new Map<string, number>();

    for (const entry of agentLineage) {
      if (entry.outcome === "allowed") allowedActions += 1;
      else if (entry.outcome === "blocked") blockedActions += 1;
      actionCounts.set(entry.action, (actionCounts.get(entry.action) ?? 0) + 1);
    }

    const toolBreakdown = Array.from(actionCounts.entries())
      .map(([action, count]) => ({ action, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    return {
      agentName: agent.name,
      model: effective.model,
      maxRunsPerDay: effective.maxRunsPerDay,
      runsToday,
      totalRuns14d,
      totalRunsAllTime,
      earliestDay,
      dailySeries,
      channels: {
        testChat: testChatRuns,
        suites: suiteRuns,
        whatsapp: whatsappRuns,
      },
      estimatedTotalTokens,
      estimatedCostUsd,
      successRate,
      totalReplies,
      totalErrors,
      checks: {
        total: agentChecks.length,
        passed: passedChecks,
        failed: failedChecks,
        accuracyRate,
      },
      governance: {
        total: agentLineage.length,
        allowed: allowedActions,
        blocked: blockedActions,
        toolBreakdown,
      },
    };
  },
});
