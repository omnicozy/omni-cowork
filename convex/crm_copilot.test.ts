import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("CRM Co-Pilot (Follow-Me Tools & HITL Approvals)", () => {
  it("inspects scoped CRM records safely, executes internal notes/tasks immediately, and enforces RBAC on proposal approvals", async () => {
    const t = convexTest(schema, modules);

    const owner = t.withIdentity({
      subject: "copilot-owner",
      tokenIdentifier: "test|copilot-owner",
      name: "Owner",
      email: "owner-cp@example.com",
    });
    const viewer = t.withIdentity({
      subject: "copilot-viewer",
      tokenIdentifier: "test|copilot-viewer",
      name: "Viewer",
      email: "viewer-cp@example.com",
    });
    const outsider = t.withIdentity({
      subject: "copilot-outsider",
      tokenIdentifier: "test|copilot-outsider",
      name: "Outsider",
      email: "outsider-cp@example.com",
    });

    await owner.mutation(api.users.updateCurrentUser, {});
    await viewer.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});

    const wsA = await owner.mutation(api.workspaces.create, {
      name: "CoPilot Workspace A",
    });
    const wsB = await outsider.mutation(api.workspaces.create, {
      name: "Isolated Workspace B",
    });

    await owner.mutation(api.members.addByEmail, {
      workspaceId: wsA,
      email: "viewer-cp@example.com",
      role: "viewer",
    });

    await owner.mutation(api.crm.ensureDefaults, { workspaceId: wsA });
    await owner.mutation(api.crm.seedDemoData, { workspaceId: wsA });

    const pipelinesA = await owner.query(api.crm.listPipelines, { workspaceId: wsA });
    const contactsA = await owner.query(api.crm.listContacts, { workspaceId: wsA });
    const targetContact = contactsA[0]!;
    const targetStage = pipelinesA[0]!.stages.find(
      (s) => s.id !== targetContact.stageId,
    )!;

    // 1. Inspect CRM strictly scoped to wsA (should never leak to wsB)
    const wsAOverview = await t.query(internal.crm_copilot.inspectCrmInternal, {
      workspaceId: wsA,
      scope: "overview",
    });
    expect(wsAOverview.summary?.totalContactsListed).toBeGreaterThan(0);

    const wsBOverview = await t.query(internal.crm_copilot.inspectCrmInternal, {
      workspaceId: wsB,
      scope: "overview",
    });
    expect(wsBOverview.summary?.totalContactsListed).toBe(0);

    // 2. Provision app room & create a simulated agent message
    const appRoomId = await owner.mutation(api.rooms.ensureAppRoom, {
      workspaceId: wsA,
      appSlug: "omni-growth",
      name: "Omni-Growth CRM",
    });
    const agents = await owner.query(api.agents.list, { workspaceId: wsA });
    const cos = agents[0]!;
    const ownerUser = await owner.query(api.users.getCurrentUser, {});

    const msgId = await t.run(async (ctx) => {
      return await ctx.db.insert("roomMessages", {
        roomId: appRoomId,
        sender: { type: "agent", agentId: cos._id },
        content: "Checked Budi and staged a pipeline move.",
        mentionedAgentIds: [],
        status: "done",
        depth: 1,
      });
    });

    // 3. Immediate internal task execution & Decision Lineage log
    const taskRes = await t.mutation(internal.crm_copilot.executeInternalNoteInternal, {
      messageId: msgId,
      workspaceId: wsA,
      roomId: appRoomId,
      agentId: cos._id,
      agentName: cos.name,
      userId: ownerUser!._id,
      kind: "task",
      contactId: targetContact._id,
      title: "Call back after lunch",
      body: "Follow up on quotation",
    });
    expect(taskRes.ok).toBe(true);

    const tasksAfter = await owner.query(api.crm.listTasks, {
      workspaceId: wsA,
      contactId: targetContact._id,
    });
    expect(tasksAfter.some((tk) => tk.title === "Call back after lunch")).toBe(true);

    // 4. Stage a 1-click Approval proposal for move_stage
    const propRes = await t.mutation(internal.crm_copilot.addCrmProposalInternal, {
      messageId: msgId,
      actionType: "move_stage",
      title: `Move ${targetContact.name} to ${targetStage.name}`,
      summary: `Move deal stage to ${targetStage.name}`,
      payloadJson: JSON.stringify({
        contactId: targetContact._id,
        stageId: targetStage.id,
        pipelineId: pipelinesA[0]!._id,
      }),
    });
    expect(propRes.ok).toBe(true);

    // Viewer must NOT be able to approve or dismiss proposals
    await expect(
      viewer.mutation(api.crm_copilot.resolveCrmProposal, {
        messageId: msgId,
        proposalId: propRes.proposalId!,
        decision: "approve",
      }),
    ).rejects.toThrow();

    // Owner approves the proposal -> contact updates + Decision Lineage recorded
    const resolved = await owner.mutation(api.crm_copilot.resolveCrmProposal, {
      messageId: msgId,
      proposalId: propRes.proposalId!,
      decision: "approve",
    });
    expect(resolved.status).toBe("approved");
    expect(resolved.followDirective?.tab).toBe("pipeline");

    const updatedContact = await owner.query(api.crm.getContact, {
      contactId: targetContact._id,
      workspaceId: wsA,
    });
    expect(updatedContact.contact.stageId).toBe(targetStage.id);

    const lineage = await owner.query(api.governance.listLineage, {
      workspaceId: wsA,
    });
    expect(lineage.some((l) => l.action === "crm_create_task")).toBe(true);
    expect(lineage.some((l) => l.action === "crm_move_stage")).toBe(true);
  });
});
