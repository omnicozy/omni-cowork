import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("Project Agent Factory & Push-to-Client handoffs", () => {
  it("isolates project-built agents from workspace workforce and deploys via direct push and handoff link", async () => {
    const t = convexTest(schema, modules);
    const builder = t.withIdentity({ name: "Builder", subject: "builder_user", tokenIdentifier: "test|builder" });
    const client = t.withIdentity({ name: "Client", subject: "client_user", tokenIdentifier: "test|client" });
    await builder.mutation(api.users.updateCurrentUser, {});
    await client.mutation(api.users.updateCurrentUser, {});

    const agencyWsId = await builder.mutation(api.workspaces.create, { name: "Agency" });
    const clientWsId = await client.mutation(api.workspaces.create, { name: "Bank Client" });

    const agencyAgents = await builder.query(api.agents.list, { workspaceId: agencyWsId });
    const helperAgentId = agencyAgents[0]!._id;

    // Create a client project room in the agency workspace
    const roomId = await builder.mutation(api.rooms.create, {
      workspaceId: agencyWsId,
      name: "Bank CS Project",
      ownerType: "client",
      clientName: "Acme Bank",
      participantAgentIds: [helperAgentId],
    });

    // Create a project-built agent inside the room
    const factoryAgentId = await builder.mutation(api.agents.createInProjectRoom, {
      roomId,
      name: "Bank CS Specialist",
      description: "Handles banking customer inquiries",
      instructions: "Always verify identity before sharing account details.",
    });

    // 1. Must NOT appear in workspace workforce list
    const workforce = await builder.query(api.agents.list, { workspaceId: agencyWsId });
    expect(workforce.some((a) => a._id === factoryAgentId)).toBe(false);

    // 2. Must appear in project room list and workspace project-agents list
    const roomAgents = await builder.query(api.agents.listByProjectRoom, { roomId });
    expect(roomAgents).toHaveLength(1);
    expect(roomAgents[0]!.name).toBe("Bank CS Specialist");

    const allProjectAgents = await builder.query(api.agents.listProjectAgentsInWorkspace, {
      workspaceId: agencyWsId,
    });
    expect(allProjectAgents.some((a) => a._id === factoryAgentId)).toBe(true);

    // 3. Sandbox mode: live WhatsApp channel binding must be blocked
    await expect(
      builder.mutation(api.channels.ensureWhatsAppChannel, { agentId: factoryAgentId }),
    ).rejects.toThrow(/sandbox mode/i);

    // 4. Handoff link + claim installs into client workspace
    const handoff = await builder.mutation(api.handoffs.createHandoffLink, {
      sourceAgentId: factoryAgentId,
    });
    expect(handoff.token.length).toBeGreaterThan(10);

    const preview = await client.query(api.handoffs.getHandoffByToken, {
      token: handoff.token,
    });
    expect(preview?.agentName).toBe("Bank CS Specialist");
    expect(preview?.claimedAt).toBeNull();

    const claimed = await client.mutation(api.handoffs.claimHandoff, {
      token: handoff.token,
      targetWorkspaceId: clientWsId,
    });
    expect(claimed.updated).toBe(false);

    // Claimed agent now appears in client's workforce!
    const clientWorkforce = await client.query(api.agents.list, { workspaceId: clientWsId });
    expect(clientWorkforce.some((a) => a._id === claimed.agentId)).toBe(true);

    // Double-claim must fail
    await expect(
      client.mutation(api.handoffs.claimHandoff, {
        token: handoff.token,
        targetWorkspaceId: clientWsId,
      }),
    ).rejects.toThrow(/already been claimed/i);

    // 5. Direct push when builder is also a member of a target workspace (v1 + v2 update)
    const targetWs2 = await builder.mutation(api.workspaces.create, { name: "Client Sandbox" });
    const push1 = await builder.mutation(api.handoffs.pushToWorkspace, {
      sourceAgentId: factoryAgentId,
      targetWorkspaceId: targetWs2,
    });
    expect(push1.updated).toBe(false);

    const push2 = await builder.mutation(api.handoffs.pushToWorkspace, {
      sourceAgentId: factoryAgentId,
      targetWorkspaceId: targetWs2,
    });
    expect(push2.updated).toBe(true);
    expect(push2.agentId).toBe(push1.agentId);
  });
});
