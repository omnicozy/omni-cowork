import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

describe("ontology & auto-improve", () => {
  it("isolates knowledge graph nodes by workspace and project, and supports superseding", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
    const other = t.withIdentity({ subject: "b", tokenIdentifier: "test|b", name: "Other" });
    await owner.mutation(api.users.updateCurrentUser, {});
    await other.mutation(api.users.updateCurrentUser, {});

    const wsA = await owner.mutation(api.workspaces.create, { name: "Acme" });
    const wsB = await other.mutation(api.workspaces.create, { name: "Rival" });

    const agentA = await owner.mutation(api.agents.create, {
      workspaceId: wsA,
      name: "COZ",
      description: "Chief of Staff",
      instructions: "Help.",
    });
    const roomA = await owner.mutation(api.rooms.create, {
      workspaceId: wsA,
      name: "DAIMARU",
      clientName: "LSP DAIMARU",
      participantAgentIds: [agentA],
    });

    await t.mutation(internal.ontology.applyLearnedInsights, {
      workspaceId: wsA,
      agentId: agentA,
      remoteJid: "628118800927@s.whatsapp.net",
      senderName: "Nico",
      preferredLanguage: "Bahasa Indonesia",
      communicationStyle: "Casual & concise",
      contactSummary: "Prefers quick WhatsApp replies.",
      roomId: roomA,
      projectFact: "Client prefers weekly Friday updates.",
      projectFactKind: "preference",
    });

    // Rival workspace cannot see Acme's graph
    await expect(other.query(api.ontology.getKnowledgeGraph, { workspaceId: wsB })).resolves.toMatchObject({
      projects: [],
    });
    await expect(other.query(api.ontology.getKnowledgeGraph, { workspaceId: wsA })).rejects.toThrow();

    const graphAll = await owner.query(api.ontology.getKnowledgeGraph, { workspaceId: wsA });
    expect(graphAll.nodes.some((n) => n.type === "contact" && n.label === "Nico")).toBe(true);
    const memNode = graphAll.nodes.find((n) => n.type === "memory" && n.scope === "project");
    expect(memNode?.label).toBe("Client prefers weekly Friday updates.");

    // Supersede memory hides it by default unless includeSuperseded is true
    await owner.mutation(api.ontology.supersedeOrDeleteNode, {
      workspaceId: wsA,
      rawTable: "projectMemories",
      rawId: memNode!.rawId!,
      mode: "supersede",
    });
    const graphAfter = await owner.query(api.ontology.getKnowledgeGraph, { workspaceId: wsA });
    expect(graphAfter.nodes.some((n) => n.id === memNode!.id)).toBe(false);

    const graphWithSup = await owner.query(api.ontology.getKnowledgeGraph, {
      workspaceId: wsA,
      includeSuperseded: true,
    });
    expect(graphWithSup.nodes.find((n) => n.id === memNode!.id)?.supersededAt).toBeTruthy();
  });

  it("applies approved auto-improve skill suggestions to the agent", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const ws = await owner.mutation(api.workspaces.create, { name: "Acme" });
    const agentId = await owner.mutation(api.agents.create, {
      workspaceId: ws,
      name: "COZ",
      description: "Chief of Staff",
      instructions: "Help.",
    });

    await t.mutation(internal.auto_improve.saveSuggestions, {
      workspaceId: ws,
      agentId,
      suggestions: [
        {
          title: "Warm WhatsApp Greeting",
          rationale: "Improves bonding with new contacts.",
          targetField: "skill",
          proposedContent: "1. Greet warmly by name\n2. Ask how you can help today",
          skillDescription: "Use when greeting new WhatsApp contacts.",
        },
      ],
    });

    const list = await owner.query(api.auto_improve.listImprovements, { agentId });
    expect(list).toHaveLength(1);
    expect(list[0]?.status).toBe("pending");

    await owner.mutation(api.auto_improve.resolveImprovement, {
      improvementId: list[0]!._id,
      decision: "approve",
    });

    const agent = await owner.query(api.agents.get, { agentId });
    expect(agent.skills?.some((s) => s.name === "Warm WhatsApp Greeting")).toBe(true);
  });

  it("blocks cross-user personal memory tampering, viewer mutations, and unauthenticated analyzeNow", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "o1", tokenIdentifier: "test|o1", name: "Owner" });
    const member2 = t.withIdentity({ subject: "m2", tokenIdentifier: "test|m2", name: "Member" });
    const viewer = t.withIdentity({ subject: "v1", tokenIdentifier: "test|v1", name: "Viewer" });
    const ownerId = await owner.mutation(api.users.updateCurrentUser, {});
    const member2Id = await member2.mutation(api.users.updateCurrentUser, {});
    const viewerId = await viewer.mutation(api.users.updateCurrentUser, {});

    const ws = await owner.mutation(api.workspaces.create, { name: "SecCo" });
    const agentId = await owner.mutation(api.agents.create, {
      workspaceId: ws,
      name: "Analyst",
      description: "Data",
    });

    const { userMemId, companyMemId } = await t.run(async (ctx) => {
      await ctx.db.insert("workspaceMembers", { workspaceId: ws, userId: member2Id, role: "member" });
      await ctx.db.insert("workspaceMembers", { workspaceId: ws, userId: viewerId, role: "viewer" });
      const uId = await ctx.db.insert("userMemories", {
        workspaceId: ws,
        userId: ownerId,
        text: "Owner private preference",
      });
      const cId = await ctx.db.insert("companyMemories", {
        workspaceId: ws,
        text: "Company policy",
        createdAt: new Date().toISOString(),
      });
      return { userMemId: uId, companyMemId: cId };
    });

    // Member cannot delete/supersede another user's private memory
    await expect(
      member2.mutation(api.ontology.supersedeOrDeleteNode, {
        workspaceId: ws,
        rawTable: "userMemories",
        rawId: userMemId,
        mode: "delete",
      }),
    ).rejects.toThrow();

    // Viewer cannot delete shared company memories
    await expect(
      viewer.mutation(api.ontology.supersedeOrDeleteNode, {
        workspaceId: ws,
        rawTable: "companyMemories",
        rawId: companyMemId,
        mode: "delete",
      }),
    ).rejects.toThrow();

    // Unauthenticated & viewer callers cannot trigger auto_improve.analyzeNow
    await expect(t.action(api.auto_improve.analyzeNow, { agentId })).rejects.toThrow();
    await expect(viewer.action(api.auto_improve.analyzeNow, { agentId })).rejects.toThrow();
  });
});
