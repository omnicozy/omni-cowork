import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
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
    expect(agents.map((a) => a.name)).toEqual(["Chief of Staff", "Researcher"]);
    const cos = agents.find((a) => a.systemRole === "chief_of_staff");
    expect(cos).toBeDefined();
    await expect(alice.mutation(api.agents.remove, { agentId: cos!._id })).rejects.toThrow(
      /cannot be deleted/i,
    );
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

    const [agents, sops, rules, values] = await Promise.all([
      alice.query(api.agents.list, { workspaceId }),
      alice.query(api.sops.list, { workspaceId }),
      alice.query(api.rules.list, { workspaceId }),
      alice.query(api.values.list, { workspaceId }),
    ]);

    expect(agents).toHaveLength(4);
    expect(agents.some((a) => a.systemRole === "chief_of_staff")).toBe(true);
    expect(sops).toHaveLength(2);
    expect(sops.every((s) => s.status === "draft")).toBe(true);
    expect(rules).toHaveLength(2);
    expect(rules.every((r) => r.enabled)).toBe(true);
    expect(values).toHaveLength(3);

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
    expect(again.addedValues).toBe(0);
  });
});
