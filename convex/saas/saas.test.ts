import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("Lean AI-SaaS Core", () => {
  it("isolates Super Admin controls and enforces business-bound orders & credit wallet", async () => {
    const t = convexTest(schema, modules);

    const adminId = await t.run(async (ctx) => {
      return await ctx.db.insert("users", {
        name: "Platform Owner",
        email: "founder@example.com",
      });
    });
    const customerId = await t.run(async (ctx) => {
      return await ctx.db.insert("users", {
        name: "Customer Owner",
        email: "customer@example.com",
      });
    });

    const adminClient = t.withIdentity({ subject: adminId });
    const customerClient = t.withIdentity({ subject: customerId });

    // Bootstrap initial Platform Super Admin (only allowed once when empty)
    await adminClient.mutation(api.saas.admin.claimInitialAdmin, {});
    await expect(customerClient.mutation(api.saas.admin.claimInitialAdmin, {})).rejects.toThrow();

    // Non-admin cannot access /admin queries or mutations
    await expect(customerClient.query(api.saas.admin.getDashboard, {})).rejects.toThrow();

    // Customer creates a Business (Workspace)
    const workspaceId = await customerClient.mutation(api.workspaces.create, {
      name: "Acme Clinic",
    });

    // Customer sees seeded catalog & creates a manual bank transfer order for Pro plan
    const beforeOverview = await customerClient.query(api.saas.orders.getCustomerOverview, {
      workspaceId,
    });
    expect(beforeOverview.planSlug).toBe("free");
    expect(beforeOverview.plans.some((p) => p.slug === "pro")).toBe(true);

    const orderId = await customerClient.mutation(api.saas.orders.createOrder, {
      workspaceId,
      kind: "plan",
      planSlug: "pro",
      interval: "monthly",
      paymentMethod: "manual_transfer",
    });

    // Upload mock proof storage ID & submit transfer proof
    const proofStorageId = await t.run(async (ctx) => {
      return await ctx.storage.store(new Blob(["receipt"], { type: "image/png" }));
    });
    await customerClient.mutation(api.saas.orders.submitTransferProof, {
      orderId,
      proofStorageId,
      proofNote: "BCA transfer ref 9921",
    });

    // Admin sees pending order in dashboard & approves it
    const dashBefore = await adminClient.query(api.saas.admin.getDashboard, {});
    expect(dashBefore.pendingOrders).toHaveLength(1);

    await adminClient.mutation(api.saas.admin.reviewOrder, {
      orderId,
      decision: "approved",
      reviewNote: "Verified in BCA",
    });

    // Business is now on Pro, legacy billing synced, and wallet credited
    const afterOverview = await customerClient.query(api.saas.orders.getCustomerOverview, {
      workspaceId,
    });
    expect(afterOverview.planSlug).toBe("pro");
    expect(afterOverview.wallet.balance).toBeGreaterThanOrEqual(2000);

    const legacyBilling = await customerClient.query(api.billing.get, { workspaceId });
    expect(legacyBilling.plan).toBe("pro");

    // Credit pack top-up order + approval
    const pack = afterOverview.creditPacks[0]!;
    const topupOrderId = await customerClient.mutation(api.saas.orders.createOrder, {
      workspaceId,
      kind: "credit_pack",
      creditPackId: pack._id as never,
      paymentMethod: "manual_transfer",
    });
    await customerClient.mutation(api.saas.orders.submitTransferProof, {
      orderId: topupOrderId,
      proofStorageId,
    });
    await adminClient.mutation(api.saas.admin.reviewOrder, {
      orderId: topupOrderId,
      decision: "approved",
    });

    const finalOverview = await customerClient.query(api.saas.orders.getCustomerOverview, {
      workspaceId,
    });
    expect(finalOverview.wallet.balance).toBe(afterOverview.wallet.balance + pack.credits);

    // Audit log recorded the approvals
    const dashAfter = await adminClient.query(api.saas.admin.getDashboard, {});
    expect(dashAfter.kpis.activePaidBusinesses).toBe(1);
    expect(dashAfter.recentAuditLogs.length).toBeGreaterThanOrEqual(2);

    // Write-only Platform Secret Vault: non-admin blocked, admin saves masked hint only
    await expect(customerClient.query(api.saas.secrets.getSecretStatuses, {})).rejects.toThrow();
    await adminClient.mutation(api.saas.secrets.setPlatformSecret, {
      key: "PAYMENT_SECRET_KEY",
      value: "vault_secret_value_9876",
    });
    const statuses = await adminClient.query(api.saas.secrets.getSecretStatuses, {});
    const paymentStatus = statuses.find((s) => s.key === "PAYMENT_SECRET_KEY");
    expect(paymentStatus?.configured).toBe(true);
    expect(paymentStatus?.maskedHint).toBe("••••9876");
    expect(JSON.stringify(statuses)).not.toContain("vault_secret_value");
    await adminClient.mutation(api.saas.secrets.removePlatformSecret, {
      key: "PAYMENT_SECRET_KEY",
    });

    // Sandbox Simulator checkout: blocked when no key or stripe key, succeeds when sandbox key is set
    const simOrderId = await customerClient.mutation(api.saas.orders.createOrder, {
      workspaceId,
      kind: "credit_pack",
      creditPackId: pack._id as never,
      paymentMethod: "gateway",
    });
    await expect(
      customerClient.mutation(api.saas.orders.completeSandboxOrder, {
        orderId: simOrderId,
        outcome: "approved",
      }),
    ).rejects.toThrow();

    await adminClient.mutation(api.saas.secrets.setPlatformSecret, {
      key: "PAYMENT_SECRET_KEY",
      value: "sandbox_test_1234",
    });
    const simOverviewBefore = await customerClient.query(api.saas.orders.getCustomerOverview, {
      workspaceId,
    });
    expect(simOverviewBefore.gatewayMode).toBe("sandbox");

    await customerClient.mutation(api.saas.orders.completeSandboxOrder, {
      orderId: simOrderId,
      outcome: "approved",
      simulatedMethod: "QRIS",
    });
    const simOverviewAfter = await customerClient.query(api.saas.orders.getCustomerOverview, {
      workspaceId,
    });
    expect(simOverviewAfter.wallet.balance).toBe(simOverviewBefore.wallet.balance + pack.credits);
  });
});
