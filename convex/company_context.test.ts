import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { loadCompanyContextForRun } from "./lib/company_context";

describe("company context & SOPs", () => {
  it("returns active SOPs via runLookup and strictly ignores draft SOPs", async () => {
    const t = convexTest(schema, modules);
    const asUser = t.withIdentity({ subject: "owner", tokenIdentifier: "test|owner" });
    await asUser.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await asUser.mutation(api.workspaces.create, { name: "Polaris" });

    await asUser.mutation(api.sops.create, {
      workspaceId,
      title: "Corporate Discount Approval",
      department: "Sales",
      status: "active",
      body: "Discounts below Rp7.3M require Sales Director sign-off.",
    });
    await asUser.mutation(api.sops.create, {
      workspaceId,
      title: "Secret Draft Refund Policy",
      department: "Finance",
      status: "draft",
      body: "Confidential draft procedure that must stay hidden.",
    });

    const activeHit = await t.query(internal.sops.runLookup, {
      workspaceId,
      query: "discount sales",
    });
    expect(activeHit).toContain("Corporate Discount Approval");
    expect(activeHit).toContain("Sales Director sign-off");

    const draftMiss = await t.query(internal.sops.runLookup, {
      workspaceId,
      query: "Secret Draft Refund",
    });
    expect(draftMiss).toBe("No matching active SOP found.");
  });

  it("wires acting user, active SOPs, and private user memory into run context", async () => {
    const t = convexTest(schema, modules);
    const asUser = t.withIdentity({
      subject: "nico",
      tokenIdentifier: "test|nico",
      name: "Nico",
      email: "nico@polaris.id",
    });
    const userId = await asUser.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await asUser.mutation(api.workspaces.create, { name: "Polaris" });

    await asUser.mutation(api.sops.create, {
      workspaceId,
      title: "Partner Quote Escalation",
      department: "Sales",
      status: "active",
      body: "Escalate quotes under Rp7.3M.",
    });
    await asUser.mutation(api.sops.create, {
      workspaceId,
      title: "Unpublished Draft SOP",
      department: "Ops",
      status: "draft",
      body: "Hidden draft.",
    });
    await asUser.mutation(api.knowledge.addUserMemory, {
      workspaceId,
      text: "Always summarize pricing in a clean markdown table.",
    });

    const ctxResult = await t.run(async (ctx) => {
      return await loadCompanyContextForRun(ctx, workspaceId, userId);
    });

    expect(ctxResult.trace.hasActiveSops).toBe(true);
    expect(ctxResult.trace.canEditSharedMemory).toBe(true);
    expect(ctxResult.promptBlock).toContain("## Acting User");
    expect(ctxResult.promptBlock).toContain("- Name: Nico");
    expect(ctxResult.promptBlock).toContain("- Company Role: owner");
    expect(ctxResult.promptBlock).toContain("Partner Quote Escalation");
    expect(ctxResult.promptBlock).not.toContain("Unpublished Draft SOP");
    expect(ctxResult.promptBlock).toContain("Always summarize pricing in a clean markdown table.");
  });

  it("restricts shared memory mutation for viewer workspace role while allowing admins", async () => {
    const t = convexTest(schema, modules);
    const asOwner = t.withIdentity({ subject: "owner", tokenIdentifier: "test|owner" });
    await asOwner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await asOwner.mutation(api.workspaces.create, { name: "Acme" });

    const token = await asOwner.mutation(api.members.createInvite, {
      workspaceId,
      role: "viewer",
    });

    const asViewer = t.withIdentity({
      subject: "viewer",
      tokenIdentifier: "test|viewer",
      name: "Budi",
      email: "budi@acme.com",
    });
    const viewerUserId = await asViewer.mutation(api.users.updateCurrentUser, {});
    await asViewer.mutation(api.members.acceptInvite, { token });

    const viewerCtx = await t.run(async (ctx) => {
      return await loadCompanyContextForRun(ctx, workspaceId, viewerUserId);
    });
    expect(viewerCtx.trace.canEditSharedMemory).toBe(false);
  });
});
