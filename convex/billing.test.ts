import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { tryConsumeMessage } from "./lib/billing";
import { PLANS, priceFor, yearlySavingsPercent } from "./lib/plans";

async function signedIn(t: ReturnType<typeof convexTest>, sub: string) {
  const asUser = t.withIdentity({ subject: sub, tokenIdentifier: `test|${sub}` });
  await asUser.mutation(api.users.updateCurrentUser, {});
  return asUser;
}

describe("plan catalog", () => {
  it("computes yearly savings and prices", () => {
    expect(priceFor(PLANS.pro, "monthly")).toBe(2900);
    expect(priceFor(PLANS.pro, "yearly")).toBe(2300);
    expect(yearlySavingsPercent(PLANS.pro)).toBe(21);
    expect(yearlySavingsPercent(PLANS.free)).toBe(0);
    expect(priceFor(PLANS.enterprise, "monthly")).toBeNull();
  });
});

describe("plan enforcement", () => {
  it("blocks creating agents past the Free limit and unlocks them on Pro", async () => {
    const t = convexTest(schema, modules);
    const owner = await signedIn(t, "owner");
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
    const limit = PLANS.free.limits.agents ?? 0;
    for (let i = 0; i < limit; i++) {
      await owner.mutation(api.agents.create, { workspaceId, name: `A${i}`, description: "" });
    }
    await expect(
      owner.mutation(api.agents.create, { workspaceId, name: "Extra", description: "" }),
    ).rejects.toThrow(/Free plan includes up to/);
    // Self-serve free upgrades are blocked; paid upgrades require verified SaaS orders.
    await expect(
      owner.mutation(api.billing.changePlan, { workspaceId, plan: "pro", interval: "monthly" }),
    ).rejects.toThrow(/verified payment order/);
    await t.run(async (ctx) => {
      await ctx.db.insert("workspaceBilling", {
        workspaceId,
        plan: "pro",
        interval: "monthly",
        cancelAtPeriodEnd: false,
        source: "admin",
        updatedAt: new Date().toISOString(),
      });
    });
    await owner.mutation(api.agents.create, { workspaceId, name: "Extra", description: "" });
    const billing = await owner.query(api.billing.get, { workspaceId });
    expect(billing.plan).toBe("pro");
    expect(billing.usage.agents).toBe(limit + 1);
  });

  it("refuses a downgrade while the workspace is over the new limits", async () => {
    const t = convexTest(schema, modules);
    const owner = await signedIn(t, "owner");
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
    await t.run(async (ctx) => {
      await ctx.db.insert("workspaceBilling", {
        workspaceId,
        plan: "pro",
        interval: "yearly",
        cancelAtPeriodEnd: false,
        source: "admin",
        updatedAt: new Date().toISOString(),
      });
    });
    const overFreeLimit = (PLANS.free.limits.agents ?? 0) + 1;
    for (let i = 0; i < overFreeLimit; i++) {
      await owner.mutation(api.agents.create, { workspaceId, name: `A${i}`, description: "" });
    }
    await expect(
      owner.mutation(api.billing.changePlan, { workspaceId, plan: "free", interval: "monthly" }),
    ).rejects.toThrow(/Remove some first/);
  });

  it("only lets the owner change the plan", async () => {
    const t = convexTest(schema, modules);
    const owner = await signedIn(t, "owner");
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
    const outsider = await signedIn(t, "outsider");
    await expect(
      outsider.mutation(api.billing.changePlan, { workspaceId, plan: "free", interval: "monthly" }),
    ).rejects.toThrow(/access/);
  });

  it("falls back to saasCreditWallets when monthly message quota is exhausted", async () => {
    const t = convexTest(schema, modules);
    const owner = await signedIn(t, "owner-credits");
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Credits Co" });
    const freeMsgLimit = PLANS.free.limits.messagesPerMonth ?? 0;

    await t.run(async (ctx) => {
      const month = new Date().toISOString().slice(0, 7);
      await ctx.db.insert("usageCounters", {
        workspaceId,
        month,
        messages: freeMsgLimit,
      });
      // Without credits, consumption is blocked
      expect(await tryConsumeMessage(ctx, workspaceId)).toBe(false);

      // With SaaS credit wallet balance, consumption succeeds and deducts 1 credit
      await ctx.db.insert("saasCreditWallets", {
        workspaceId,
        balance: 5,
        monthlyAllowance: 100,
        lifetimePurchased: 0,
        lifetimeSpent: 0,
        updatedAt: new Date().toISOString(),
      });
      expect(await tryConsumeMessage(ctx, workspaceId)).toBe(true);
      const wallet = await ctx.db
        .query("saasCreditWallets")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
        .unique();
      expect(wallet?.balance).toBe(4);
      expect(wallet?.lifetimeSpent).toBe(1);
    });
  });
});
