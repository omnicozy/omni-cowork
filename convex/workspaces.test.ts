import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function signedIn(t: ReturnType<typeof convexTest>, sub: string) {
  const asUser = t.withIdentity({ subject: sub, tokenIdentifier: `test|${sub}` });
  await asUser.mutation(api.users.updateCurrentUser, {});
  return asUser;
}

describe("workspace isolation", () => {
  it("lets members create and list agents", async () => {
    const t = convexTest(schema, modules);
    const alice = await signedIn(t, "alice");
    const workspaceId = await alice.mutation(api.workspaces.create, {
      name: "Acme",
    });
    await alice.mutation(api.agents.create, {
      workspaceId,
      name: "Researcher",
      description: "",
    });
    const agents = await alice.query(api.agents.list, { workspaceId });
    expect(agents.map((a) => a.name)).toEqual([
      "Chief of Staff",
      "Growth Assistant",
      "Researcher",
    ]);
    const cos = agents.find((a) => a.systemRole === "chief_of_staff");
    const ga = agents.find((a) => a.systemRole === "marketing_strategist");
    expect(cos).toBeDefined();
    expect(ga).toBeDefined();
    await expect(alice.mutation(api.agents.remove, { agentId: cos!._id })).rejects.toThrow(
      /cannot be deleted/i,
    );
    await expect(alice.mutation(api.agents.remove, { agentId: ga!._id })).rejects.toThrow(
      /cannot be deleted/i,
    );

    // Core instructions and enabled state are protected for Growth Assistant.
    const gaFull = await alice.query(api.agents.get, { agentId: ga!._id });
    await alice.mutation(api.agents.saveDraft, {
      agentId: ga!._id,
      config: {
        description: gaFull.description,
        instructions: "Only do social posts.",
        model: gaFull.model,
        tags: gaFull.tags,
        starterPrompts: gaFull.starterPrompts,
        enabled: false,
        maxRunsPerDay: gaFull.maxRunsPerDay,
        maxStepsPerRun: gaFull.maxStepsPerRun,
        useWorkspaceDefaults: gaFull.useWorkspaceDefaults,
        traits: gaFull.traits,
        skills: gaFull.skills,
        integrations: gaFull.integrations,
        guardrails: gaFull.guardrails,
      },
    });
    const gaAfter = await alice.query(api.agents.get, { agentId: ga!._id });
    expect(gaAfter.enabled).toBe(true);
    expect(gaAfter.instructions).toContain("End-to-End Growth Methodology (GRACE Framework)");
    expect(gaAfter.instructions).toContain("Only do social posts.");
  });

  it("blocks non-members from reading or editing agents", async () => {
    const t = convexTest(schema, modules);
    const alice = await signedIn(t, "alice");
    const bob = await signedIn(t, "bob");
    const workspaceId = await alice.mutation(api.workspaces.create, {
      name: "Acme",
    });
    const agentId = await alice.mutation(api.agents.create, {
      workspaceId,
      name: "Researcher",
      description: "",
    });
    await expect(bob.query(api.agents.list, { workspaceId })).rejects.toThrow(
      /access/,
    );
    await expect(bob.query(api.agents.get, { agentId })).rejects.toThrow(
      /access/,
    );
    await expect(
      bob.mutation(api.agents.remove, { agentId }),
    ).rejects.toThrow(/access/);
    expect(await bob.query(api.workspaces.listMine, {})).toEqual([]);
  });

  it("rejects blank agent names", async () => {
    const t = convexTest(schema, modules);
    const alice = await signedIn(t, "alice");
    const workspaceId = await alice.mutation(api.workspaces.create, {
      name: "Acme",
    });
    await expect(
      alice.mutation(api.agents.create, {
        workspaceId,
        name: "   ",
        description: "",
      }),
    ).rejects.toThrow(/required/);
  });

  it("seeds a company template on creation and applies templates idempotently", async () => {
    const t = convexTest(schema, modules);
    const alice = await signedIn(t, "alice");
    const workspaceId = await alice.mutation(api.workspaces.create, {
      name: "SaaS Co",
      templateId: "saas",
    });

    const [agents, sops, rules] = await Promise.all([
      alice.query(api.agents.list, { workspaceId }),
      alice.query(api.sops.list, { workspaceId }),
      alice.query(api.rules.list, { workspaceId }),
    ]);

    expect(agents).toHaveLength(5);
    expect(agents.some((a) => a.systemRole === "chief_of_staff")).toBe(true);
    expect(agents.some((a) => a.systemRole === "marketing_strategist")).toBe(true);
    expect(sops).toHaveLength(2);
    expect(sops.every((s) => s.status === "draft")).toBe(true);
    expect(rules).toHaveLength(2);
    expect(rules.every((r) => r.enabled)).toBe(true);

    const firstAgent = await alice.query(api.agents.get, { agentId: agents[0]!._id });
    expect(firstAgent.useWorkspaceDefaults).toBe(true);

    // Re-applying the same template does not duplicate existing records.
    const again = await alice.mutation(api.workspaces.applyTemplate, {
      workspaceId,
      templateId: "saas",
    });
    expect(again.addedAgents).toBe(0);
    expect(again.addedSops).toBe(0);
    expect(again.addedRules).toBe(0);
  });

  it("allows only the workspace owner with exact confirmation to delete a company and cascade-purge its data", async () => {
    vi.useFakeTimers();
    try {
      const t = convexTest(schema, modules);
      const owner = await signedIn(t, "owner_user");
      const admin = await signedIn(t, "admin_user");
      const workspaceId = await owner.mutation(api.workspaces.create, {
        name: "Doomed Co",
        templateId: "agency",
      });

      // Add an admin user, knowledge doc, room, SaaS subscription, and SaaS order.
      const adminUserId = await t.run(async (ctx) => {
        const users = await ctx.db.query("users").collect();
        const found = users.find((u) => u.tokenIdentifier === "test|admin_user")!;
        await ctx.db.insert("workspaceMembers", {
          workspaceId,
          userId: found._id,
          role: "admin",
        });
        await ctx.db.insert("saasSubscriptions", {
          workspaceId,
          planSlug: "pro",
          interval: "monthly",
          status: "active",
          source: "self",
          currentPeriodStart: "2026-01-01T00:00:00Z",
          currentPeriodEnd: "2026-02-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        });
        await ctx.db.insert("saasOrders", {
          workspaceId,
          userId: found._id,
          kind: "plan",
          planSlug: "pro",
          interval: "monthly",
          amountCents: 2900,
          currency: "USD",
          paymentMethod: "gateway",
          status: "approved",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        });
        return found._id;
      });
      expect(adminUserId).toBeTruthy();

      await owner.mutation(api.knowledge.addDoc, {
        workspaceId,
        title: "Secret Doc",
        body: "Confidential company info",
      });
      const wsAgents = await owner.query(api.agents.list, { workspaceId });
      await owner.mutation(api.rooms.create, {
        workspaceId,
        name: "Doomed Room",
        participantAgentIds: [wsAgents[0]!._id],
      });

      // Non-owner admin cannot delete the company.
      await expect(
        admin.mutation(api.workspaces.remove, {
          workspaceId,
          confirmName: "Doomed Co",
        }),
      ).rejects.toThrow(/owner/i);

      // Mismatched confirmation name is rejected.
      await expect(
        owner.mutation(api.workspaces.remove, {
          workspaceId,
          confirmName: "Wrong Name",
        }),
      ).rejects.toThrow(/does not match/i);

      // Owner with exact name succeeds.
      const res = await owner.mutation(api.workspaces.remove, {
        workspaceId,
        confirmName: "Doomed Co",
      });
      expect(res.deletedName).toBe("Doomed Co");
      expect(await owner.query(api.workspaces.listMine, {})).toEqual([]);

      await t.finishAllScheduledFunctions(vi.runAllTimers);

      const remaining = await t.run(async (ctx) => ({
        ws: await ctx.db.get("workspaces", workspaceId),
        agents: await ctx.db.query("agents").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).collect(),
        docs: await ctx.db.query("knowledgeDocs").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).collect(),
        sops: await ctx.db.query("sops").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).collect(),
        rules: await ctx.db.query("companyRules").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).collect(),
        rooms: await ctx.db.query("rooms").withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", workspaceId)).collect(),
        subs: await ctx.db.query("saasSubscriptions").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).collect(),
        orders: await ctx.db.query("saasOrders").withIndex("by_workspace_and_created", (q) => q.eq("workspaceId", workspaceId)).collect(),
      }));

      expect(remaining.ws).toBeNull();
      expect(remaining.agents).toEqual([]);
      expect(remaining.docs).toEqual([]);
      expect(remaining.sops).toEqual([]);
      expect(remaining.rules).toEqual([]);
      expect(remaining.rooms).toEqual([]);
      expect(remaining.subs[0]?.status).toBe("canceled");
      // Financial order records remain preserved for audit compliance.
      expect(remaining.orders).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
