import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { cleanConfig, DEFAULT_CONFIG, resolveEffectiveSettings } from "./lib/agent_config";

async function setup() {
  const t = convexTest(schema, modules);
  const asUser = t.withIdentity({ subject: "a", tokenIdentifier: "test|a" });
  await asUser.mutation(api.users.updateCurrentUser, {});
  const workspaceId = await asUser.mutation(api.workspaces.create, { name: "Acme" });
  const agentId = await asUser.mutation(api.agents.create, {
    workspaceId,
    name: "Researcher",
    description: "",
  });
  return { asUser, workspaceId, agentId };
}

describe("cleanConfig", () => {
  it("normalizes tags, drops blank prompts and clamps limits", () => {
    const result = cleanConfig({
      ...DEFAULT_CONFIG,
      tags: [" Support ", "support", "", "Internal"],
      starterPrompts: ["  Hi  ", "   "],
      maxRunsPerDay: 5000,
      maxStepsPerRun: 0,
    });
    expect(result.tags).toEqual(["support", "internal"]);
    expect(result.starterPrompts).toEqual(["Hi"]);
    expect(result.maxRunsPerDay).toBe(1000);
    expect(result.maxStepsPerRun).toBe(1);
  });

  it("rejects too many tags", () => {
    const tags = Array.from({ length: 11 }, (_, i) => `t${i}`);
    expect(() => cleanConfig({ ...DEFAULT_CONFIG, tags })).toThrow(/at most/);
  });
});

describe("draft and publish", () => {
  it("tracks unpublished changes and restores a version", async () => {
    const { asUser, agentId } = await setup();
    expect((await asUser.query(api.agents.get, { agentId })).hasUnpublishedChanges).toBe(true);

    await asUser.mutation(api.agents.saveDraft, {
      agentId,
      config: { ...DEFAULT_CONFIG, description: "v1 copy" },
    });
    expect(await asUser.mutation(api.agents.publish, { agentId })).toBe(1);
    expect((await asUser.query(api.agents.get, { agentId })).hasUnpublishedChanges).toBe(false);

    await asUser.mutation(api.agents.saveDraft, {
      agentId,
      config: { ...DEFAULT_CONFIG, description: "edited" },
    });
    expect((await asUser.query(api.agents.get, { agentId })).hasUnpublishedChanges).toBe(true);

    await asUser.mutation(api.agents.restoreVersion, { agentId, version: 1 });
    const agent = await asUser.query(api.agents.get, { agentId });
    expect(agent.description).toBe("v1 copy");
    expect(agent.hasUnpublishedChanges).toBe(false);
  });

  it("normalizes guardrails and inherits workspace defaults when enabled", async () => {
    const { asUser, workspaceId, agentId } = await setup();
    const initial = await asUser.query(api.agents.get, { agentId });
    expect(initial.useWorkspaceDefaults).toBe(true);

    await asUser.mutation(api.workspaces.saveDefaults, {
      workspaceId,
      defaultModel: "pro",
      defaultMaxRunsPerDay: 250,
      defaultMaxStepsPerRun: 15,
    });
    const defaults = await asUser.query(api.workspaces.getDefaults, { workspaceId });
    expect(defaults).toEqual({
      defaultModel: "pro",
      defaultMaxRunsPerDay: 250,
      defaultMaxStepsPerRun: 15,
    });

    expect(
      resolveEffectiveSettings(
        { model: "lite", maxRunsPerDay: 50, maxStepsPerRun: 5, useWorkspaceDefaults: true },
        defaults,
      ),
    ).toEqual({ model: "pro", maxRunsPerDay: 250, maxStepsPerRun: 15 });

    expect(
      resolveEffectiveSettings(
        { model: "lite", maxRunsPerDay: 50, maxStepsPerRun: 5, useWorkspaceDefaults: false },
        defaults,
      ),
    ).toEqual({ model: "lite", maxRunsPerDay: 50, maxStepsPerRun: 5 });

    const cleaned = cleanConfig({
      ...DEFAULT_CONFIG,
      guardrails: [{ id: "g1", name: "  No promises  ", rule: "  Stay factual.  ", enabled: true }],
    });
    expect(cleaned.guardrails).toEqual([
      { id: "g1", name: "No promises", rule: "Stay factual.", enabled: true },
    ]);
  });

  it("blocks viewers from removing agents and cascades channel & memory cleanup on delete", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "own", tokenIdentifier: "test|own" });
    const viewer = t.withIdentity({ subject: "vw", tokenIdentifier: "test|vw" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const viewerId = await viewer.mutation(api.users.updateCurrentUser, {});

    const workspaceId = await owner.mutation(api.workspaces.create, { name: "CascadeCo" });
    const agentId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "Temp Specialist",
      description: "",
    });

    const { dedicatedChannelId, workspaceChannelId } = await t.run(async (ctx) => {
      await ctx.db.insert("workspaceMembers", { workspaceId, userId: viewerId, role: "viewer" });
      await ctx.db.insert("agentMemories", {
        workspaceId,
        agentId,
        text: "Agent-specific fact",
      });
      const dedId = await ctx.db.insert("whatsappChannels", {
        workspaceId,
        agentId,
        scope: "agent",
        label: "Temp Direct",
        status: "disconnected",
        autoReplyEnabled: true,
        ignoreGroups: true,
        dailyLimitEnabled: false,
        dailyLimitCount: 100,
        dailySentCount: 0,
        scheduleEnabled: false,
        activeDays: [1, 2, 3, 4, 5],
        startHour: 9,
        endHour: 18,
        timezoneOffsetMinutes: 0,
        updatedAt: new Date().toISOString(),
      });
      const wsChId = await ctx.db.insert("whatsappChannels", {
        workspaceId,
        scope: "workspace",
        label: "Company Main",
        routingMode: "team",
        defaultAgentId: agentId,
        allowedAgentIds: [agentId],
        status: "disconnected",
        autoReplyEnabled: true,
        ignoreGroups: true,
        dailyLimitEnabled: false,
        dailyLimitCount: 100,
        dailySentCount: 0,
        scheduleEnabled: false,
        activeDays: [1, 2, 3, 4, 5],
        startHour: 9,
        endHour: 18,
        timezoneOffsetMinutes: 0,
        updatedAt: new Date().toISOString(),
      });
      await ctx.db.insert("agentChannelOverrides", {
        workspaceId,
        channelId: wsChId,
        agentId,
        scheduleEnabled: false,
        activeDays: [1, 2, 3, 4, 5],
        startHour: 9,
        endHour: 18,
        dailyLimitEnabled: false,
        dailyLimitCount: 50,
        dailySentCount: 0,
        updatedAt: new Date().toISOString(),
      });
      return { dedicatedChannelId: dedId, workspaceChannelId: wsChId };
    });

    await expect(viewer.mutation(api.agents.remove, { agentId })).rejects.toThrow();

    await owner.mutation(api.agents.remove, { agentId });

    await t.run(async (ctx) => {
      const mems = await ctx.db
        .query("agentMemories")
        .withIndex("by_agent", (q) => q.eq("agentId", agentId))
        .collect();
      const overrides = await ctx.db
        .query("agentChannelOverrides")
        .withIndex("by_agent", (q) => q.eq("agentId", agentId))
        .collect();
      const dedicated = await ctx.db.get("whatsappChannels", dedicatedChannelId);
      const wsChannel = await ctx.db.get("whatsappChannels", workspaceChannelId);
      expect(mems).toHaveLength(0);
      expect(overrides).toHaveLength(0);
      expect(dedicated).toBeNull();
      expect(wsChannel?.defaultAgentId).toBeUndefined();
      expect(wsChannel?.allowedAgentIds).toEqual([]);
    });
  });
});
