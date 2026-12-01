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

  it("wires acting user, team/org chart, active SOPs, and private user memory into run context", async () => {
    const t = convexTest(schema, modules);
    const asUser = t.withIdentity({
      subject: "nico",
      tokenIdentifier: "test|nico",
      name: "Nico",
      email: "nico@polaris.id",
    });
    const userId = await asUser.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await asUser.mutation(api.workspaces.create, { name: "Polaris" });
    const agentId = await asUser.mutation(api.agents.create, {
      workspaceId,
      name: "Sales Ops",
      description: "Handles quotes",
    });

    const directorId = await asUser.mutation(api.team.create, {
      workspaceId,
      name: "Raditya",
      title: "Sales Director",
      department: "Sales",
      email: "raditya@polaris.id",
    });
    const repId = await asUser.mutation(api.team.create, {
      workspaceId,
      name: "Nico",
      title: "Managing Partner",
      department: "Executive",
      email: "nico@polaris.id",
    });
    const directorNode = await asUser.mutation(api.org.place, {
      workspaceId,
      teamMemberId: directorId,
    });
    const repNode = await asUser.mutation(api.org.place, {
      workspaceId,
      teamMemberId: repId,
    });
    await asUser.mutation(api.org.place, {
      workspaceId,
      agentId,
      parentId: directorNode,
    });
    await asUser.mutation(api.org.setPermission, { id: repNode, permission: "admin" });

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
    expect(ctxResult.promptBlock).toContain("Managing Partner");
    expect(ctxResult.promptBlock).toContain("## Company Team & Org Structure");
    expect(ctxResult.promptBlock).toContain("Sales Ops -> reports to Raditya");
    expect(ctxResult.promptBlock).toContain("Partner Quote Escalation");
    expect(ctxResult.promptBlock).not.toContain("Unpublished Draft SOP");
    expect(ctxResult.promptBlock).toContain("Always summarize pricing in a clean markdown table.");
  });

  it("restricts shared memory mutation for viewer org permission while allowing admins", async () => {
    const t = convexTest(schema, modules);
    const asOwner = t.withIdentity({ subject: "owner", tokenIdentifier: "test|owner" });
    await asOwner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await asOwner.mutation(api.workspaces.create, { name: "Acme" });

    const token = await asOwner.mutation(api.members.createInvite, {
      workspaceId,
      role: "member",
    });

    const asViewer = t.withIdentity({
      subject: "viewer",
      tokenIdentifier: "test|viewer",
      name: "Budi",
      email: "budi@acme.com",
    });
    const viewerUserId = await asViewer.mutation(api.users.updateCurrentUser, {});
    await asViewer.mutation(api.members.acceptInvite, { token });

    const budiTeamId = await asOwner.mutation(api.team.create, {
      workspaceId,
      name: "Budi",
      title: "Intern",
      department: "Ops",
      email: "budi@acme.com",
    });
    const budiNode = await asOwner.mutation(api.org.place, {
      workspaceId,
      teamMemberId: budiTeamId,
    });
    await asOwner.mutation(api.org.setPermission, { id: budiNode, permission: "viewer" });

    const viewerCtx = await t.run(async (ctx) => {
      return await loadCompanyContextForRun(ctx, workspaceId, viewerUserId);
    });
    expect(viewerCtx.trace.canEditSharedMemory).toBe(false);
  });
});
