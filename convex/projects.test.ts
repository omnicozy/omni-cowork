import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { buildProjectContextBlock } from "./lib/project_context";

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
  const outsider = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
  await owner.mutation(api.users.updateCurrentUser, {});
  await outsider.mutation(api.users.updateCurrentUser, {});
  const workspaceId = await owner.mutation(api.workspaces.create, { name: "Agency" });
  await t.run(async (ctx) => {
    await ctx.db.insert("workspaceBilling", {
      workspaceId,
      plan: "team",
      interval: "monthly",
      cancelAtPeriodEnd: false,
      source: "admin",
      updatedAt: new Date().toISOString(),
    });
  });
  const agentId = await owner.mutation(api.agents.create, {
    workspaceId,
    name: "Strategist",
    description: "Client strategist",
  });
  const projectA = await owner.mutation(api.rooms.create, {
    workspaceId,
    name: "Client Alpha",
    description: "Launch Q4 campaign",
    participantAgentIds: [agentId],
  });
  const projectB = await owner.mutation(api.rooms.create, {
    workspaceId,
    name: "Client Beta",
    participantAgentIds: [agentId],
  });
  return { t, owner, outsider, workspaceId, agentId, projectA, projectB };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("project isolation, docs, memory, and lifecycle", () => {
  it("isolates source documents and search results per project", async () => {
    const { t, owner, projectA, projectB } = await setup();
    const docId = await owner.mutation(api.projects.addDoc, {
      roomId: projectA,
      title: "Alpha Brand Guide",
      body: "Client Alpha prefers cobalt blue typography and concise executive briefs.",
      sourceUrl: "https://alpha.example.com/brief",
    });

    const docsA = await owner.query(api.projects.listDocs, { roomId: projectA });
    const docsB = await owner.query(api.projects.listDocs, { roomId: projectB });
    expect(docsA).toHaveLength(1);
    expect(docsA[0]?.sourceUrl).toBe("https://alpha.example.com/brief");
    expect(docsB).toHaveLength(0);

    const hitA = await t.query(internal.projects.runSearch, { roomId: projectA, query: "cobalt" });
    const hitB = await t.query(internal.projects.runSearch, { roomId: projectB, query: "cobalt" });
    expect(hitA).toContain("Alpha Brand Guide");
    expect(hitB).toBe("No matching documents found.");

    await owner.mutation(api.projects.removeDoc, { docId });
    expect(await owner.query(api.projects.listDocs, { roomId: projectA })).toHaveLength(0);
    expect(await t.query(internal.projects.runSearch, { roomId: projectA, query: "cobalt" })).toBe(
      "No matching documents found.",
    );
  });

  it("isolates project memories and deduplicates both manual and agent entries", async () => {
    const { t, owner, workspaceId, projectA, projectB } = await setup();
    await owner.mutation(api.projects.addMemory, {
      roomId: projectA,
      text: "Client deadline is Friday 5pm",
    });
    expect(
      await t.mutation(internal.projects.runRemember, {
        roomId: projectA,
        workspaceId,
        agentName: "Strategist",
        fact: "client deadline is Friday 5pm",
      }),
    ).toBe("Already saved in project memory.");
    expect(
      await t.mutation(internal.projects.runRemember, {
        roomId: projectA,
        workspaceId,
        agentName: "Strategist",
        fact: "Weekly sync is on Tuesdays",
      }),
    ).toBe("Saved to project memory.");

    const memsA = await owner.query(api.projects.listMemories, { roomId: projectA });
    const memsB = await owner.query(api.projects.listMemories, { roomId: projectB });
    expect(memsA).toHaveLength(2);
    expect(memsA.some((m) => m.source === "agent" && m.agentName === "Strategist")).toBe(true);
    expect(memsB).toHaveLength(0);
  });

  it("blocks edits and new chats when archived, and restores cleanly", async () => {
    const { owner, projectA, agentId } = await setup();
    await owner.mutation(api.rooms.setArchived, { roomId: projectA, archived: true });

    const room = await owner.query(api.rooms.get, { roomId: projectA });
    expect(room.status).toBe("archived");

    await expect(
      owner.mutation(api.rooms.send, { roomId: projectA, content: "Hello" }),
    ).rejects.toThrow(/archived/);
    await expect(
      owner.mutation(api.projects.addDoc, { roomId: projectA, title: "T", body: "B" }),
    ).rejects.toThrow(/archived/);
    await expect(
      owner.mutation(api.projects.addMemory, { roomId: projectA, text: "Fact" }),
    ).rejects.toThrow(/archived/);
    await expect(
      owner.mutation(api.rooms.update, {
        roomId: projectA,
        name: "Renamed",
        participantAgentIds: [agentId],
      }),
    ).rejects.toThrow(/archived/);

    await owner.mutation(api.rooms.setArchived, { roomId: projectA, archived: false });
    const restored = await owner.query(api.rooms.get, { roomId: projectA });
    expect(restored.status).toBe("active");
    await owner.mutation(api.projects.addMemory, { roomId: projectA, text: "Restored fact" });
    expect(await owner.query(api.projects.listMemories, { roomId: projectA })).toHaveLength(1);
  });

  it("purges docs, chunks, memories, and messages when a project is deleted", async () => {
    const { t, owner, projectA } = await setup();
    await owner.mutation(api.projects.addDoc, {
      roomId: projectA,
      title: "Brief",
      body: "Project details",
    });
    await owner.mutation(api.projects.addMemory, {
      roomId: projectA,
      text: "Important decision",
    });

    await owner.mutation(api.rooms.remove, { roomId: projectA });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const remaining = await t.run(async (ctx) => ({
      docs: await ctx.db.query("projectDocs").collect(),
      chunks: await ctx.db.query("projectDocChunks").collect(),
      memories: await ctx.db.query("projectMemories").collect(),
      messages: await ctx.db.query("roomMessages").collect(),
    }));
    expect(remaining.docs).toHaveLength(0);
    expect(remaining.chunks).toHaveLength(0);
    expect(remaining.memories).toHaveLength(0);
    expect(remaining.messages).toHaveLength(0);
  });

  it("clears project chat messages while keeping docs and memories intact", async () => {
    const { owner, projectA } = await setup();
    await owner.mutation(api.projects.addDoc, {
      roomId: projectA,
      title: "Keep Me",
      body: "Important doc",
    });
    await owner.mutation(api.projects.addMemory, {
      roomId: projectA,
      text: "Keep this memory",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("data: [DONE]\n\n", { status: 200 })),
    );
    await owner.mutation(api.rooms.send, { roomId: projectA, content: "Hello team" });
    expect((await owner.query(api.rooms.listMessages, { roomId: projectA })).length).toBeGreaterThan(0);

    await owner.mutation(api.rooms.clearMessages, { roomId: projectA });
    expect(await owner.query(api.rooms.listMessages, { roomId: projectA })).toHaveLength(0);
    expect(await owner.query(api.projects.listDocs, { roomId: projectA })).toHaveLength(1);
    expect(await owner.query(api.projects.listMemories, { roomId: projectA })).toHaveLength(1);
  });

  it("supports multiple isolated chat threads per project with archive and delete", async () => {
    const { owner, projectA } = await setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("data: [DONE]\n\n", { status: 200 })),
    );
    const starterThreads = await owner.query(api.projects.listThreads, { roomId: projectA });
    const thread1 = await owner.mutation(api.projects.createThread, { roomId: projectA });
    const thread2 = await owner.mutation(api.projects.createThread, {
      roomId: projectA,
      title: "Design review",
    });

    await owner.mutation(api.rooms.send, {
      roomId: projectA,
      threadId: thread1,
      content: "Kickoff thread one",
    });
    await owner.mutation(api.rooms.send, {
      roomId: projectA,
      threadId: thread2,
      content: "Reviewing mockups",
    });

    const msgs1 = await owner.query(api.rooms.listMessages, { roomId: projectA, threadId: thread1 });
    const msgs2 = await owner.query(api.rooms.listMessages, { roomId: projectA, threadId: thread2 });
    expect(msgs1.some((m) => m.content === "Kickoff thread one")).toBe(true);
    expect(msgs1.some((m) => m.content === "Reviewing mockups")).toBe(false);
    expect(msgs2.some((m) => m.content === "Reviewing mockups")).toBe(true);

    // Archiving a thread blocks new messages until restored.
    await owner.mutation(api.projects.setThreadArchived, { threadId: thread1, archived: true });
    await expect(
      owner.mutation(api.rooms.send, { roomId: projectA, threadId: thread1, content: "More" }),
    ).rejects.toThrow(/archived/);

    await owner.mutation(api.projects.setThreadArchived, { threadId: thread1, archived: false });

    // Pinning floats thread1 above thread2, and renaming updates its title.
    await owner.mutation(api.projects.setThreadPinned, { threadId: thread1, pinned: true });
    await owner.mutation(api.projects.renameThread, { threadId: thread1, title: "Pinned Kickoff" });
    const ordered = await owner.query(api.projects.listThreads, { roomId: projectA });
    expect(ordered[0]?._id).toBe(thread1);
    expect(ordered[0]?.title).toBe("Pinned Kickoff");
    expect(ordered[0]?.pinned).toBe(true);
    await expect(
      owner.mutation(api.projects.renameThread, { threadId: thread1, title: "   " }),
    ).rejects.toThrow();

    await owner.mutation(api.projects.deleteThread, { threadId: thread2 });
    const threads = await owner.query(api.projects.listThreads, { roomId: projectA });
    expect(threads.map((t) => t._id)).toEqual([thread1, ...starterThreads.map((t) => t._id)]);
    for (const starter of starterThreads) {
      await owner.mutation(api.projects.deleteThread, { threadId: starter._id });
    }
    expect((await owner.query(api.projects.listThreads, { roomId: projectA })).map((t) => t._id)).toEqual([
      thread1,
    ]);
  });

  it("tags project memories by kind and retires outdated conflicting facts", async () => {
    const { t, owner, workspaceId, projectA } = await setup();
    const initialId = await owner.mutation(api.projects.addMemory, {
      roomId: projectA,
      text: "Initial price quoted at Rp7.8 million per participant",
      kind: "client_fact",
    });

    const msg = await t.mutation(internal.projects.runRemember, {
      roomId: projectA,
      workspaceId,
      agentName: "Strategist",
      fact: "Management approved final price of Rp7.2 million per participant",
      kind: "decision",
      replaces: "Rp7.8 million",
    });
    expect(msg).toMatch(/Updated project memory/);

    const all = await owner.query(api.projects.listMemories, { roomId: projectA });
    const oldRow = all.find((m) => m._id === initialId);
    const newRow = all.find((m) => m.kind === "decision");
    expect(oldRow?.supersededAt).toBeTruthy();
    expect(newRow?.supersededAt).toBeUndefined();

    // Restore then manually mark outdated cleanly
    await owner.mutation(api.projects.setMemorySuperseded, { memoryId: initialId, superseded: false });
    const afterRestore = await owner.query(api.projects.listMemories, { roomId: projectA });
    expect(afterRestore.find((m) => m._id === initialId)?.supersededAt).toBeUndefined();
  });

  it("links client, contact, stage, and active SOPs cleanly onto projects", async () => {
    const { owner, workspaceId, agentId, projectA } = await setup();
    const activeSopId = await owner.mutation(api.sops.create, {
      workspaceId,
      title: "Discount Approval",
      department: "Sales",
      status: "active",
      body: "Below Rp7.3M requires director sign-off.",
    });
    const draftSopId = await owner.mutation(api.sops.create, {
      workspaceId,
      title: "Draft Pricing",
      status: "draft",
      body: "Hidden draft SOP.",
    });

    await owner.mutation(api.rooms.update, {
      roomId: projectA,
      name: "PT Trimegah Training",
      description: "PPPA online batch",
      clientName: "PT Trimegah Bangun Persada",
      primaryContact: "Rosiana Handojo",
      stage: "negotiation",
      linkedSopIds: [activeSopId, draftSopId],
      participantAgentIds: [agentId],
    });

    const room = await owner.query(api.rooms.get, { roomId: projectA });
    expect(room.clientName).toBe("PT Trimegah Bangun Persada");
    expect(room.primaryContact).toBe("Rosiana Handojo");
    expect(room.stage).toBe("negotiation");
    expect(room.linkedSops).toHaveLength(2);

    const block = buildProjectContextBlock({
      brief: room.description,
      entities: {
        clientName: room.clientName,
        primaryContact: room.primaryContact,
        stage: room.stage,
        linkedSops: [{ title: "Discount Approval", department: "Sales", body: "Below Rp7.3M requires director sign-off." }],
      },
      docTitles: [],
      memories: [{ text: "Approved Rp7.2M", kind: "decision" }],
      hasDocs: false,
      memory: true,
    });
    expect(block).toContain("PT Trimegah Bangun Persada");
    expect(block).toContain("Negotiation");
    expect(block).toContain("Governing SOP: Discount Approval");
    expect(block).toContain("[Decision] Approved Rp7.2M");
  });

  it("creates, updates, validates URLs, and deletes canvas items, blocking archived edits", async () => {
    const { owner, projectA } = await setup();

    const docId = await owner.mutation(api.projects.createCanvasItem, {
      roomId: projectA,
      kind: "doc",
      title: "Proposal Draft",
      content: "# Hello",
    });
    const webId = await owner.mutation(api.projects.createCanvasItem, {
      roomId: projectA,
      kind: "web",
      title: "Docs",
      url: "https://example.com",
    });

    await expect(
      owner.mutation(api.projects.createCanvasItem, {
        roomId: projectA,
        kind: "web",
        title: "Bad URL",
        url: "javascript:alert(1)",
      }),
    ).rejects.toThrow(/http/);

    const items = await owner.query(api.projects.listCanvasItems, { roomId: projectA });
    expect(items.map((i) => i._id)).toEqual([docId, webId]);

    await owner.mutation(api.projects.updateCanvasItem, {
      itemId: docId,
      title: "Proposal v2",
      content: "# Updated",
    });
    const updated = await owner.query(api.projects.listCanvasItems, { roomId: projectA });
    expect(updated.find((i) => i._id === docId)?.title).toBe("Proposal v2");

    await owner.mutation(api.rooms.setArchived, { roomId: projectA, archived: true });
    await expect(
      owner.mutation(api.projects.updateCanvasItem, { itemId: docId, content: "nope" }),
    ).rejects.toThrow(/archived/);

    await owner.mutation(api.rooms.setArchived, { roomId: projectA, archived: false });
    await owner.mutation(api.projects.removeCanvasItem, { itemId: webId });
    expect(await owner.query(api.projects.listCanvasItems, { roomId: projectA })).toHaveLength(1);
  });

  it("exposes active canvas tab in context and supports agent canvas edits with one-click undo", async () => {
    const { t, owner, workspaceId, projectA } = await setup();

    const docId = await owner.mutation(api.projects.createCanvasItem, {
      roomId: projectA,
      kind: "doc",
      title: "Untitled Document",
      content: "Initial draft",
    });

    const promptBlock = buildProjectContextBlock({
      docTitles: [],
      memories: [],
      hasDocs: false,
      memory: true,
      canvas: {
        items: [{ id: docId, kind: "doc", title: "Untitled Document" }],
        activeItem: {
          id: docId,
          kind: "doc",
          title: "Untitled Document",
          content: "Initial draft",
        },
        canEdit: true,
      },
    });
    expect(promptBlock).toContain("Project Canvas (Center Pane)");
    expect(promptBlock).toContain("Initial draft");
    expect(promptBlock).toContain("update_canvas_tab");

    await t.mutation(internal.projects.runUpdateCanvasItem, {
      roomId: projectA,
      workspaceId,
      agentName: "Research Analyst",
      activeCanvasItemId: docId,
      title: "Analyst Intro",
      content: "Hi, I am Research Analyst.",
      mode: "replace",
    });

    const afterAgent = await owner.query(api.projects.listCanvasItems, { roomId: projectA });
    expect(afterAgent[0]?.content).toBe("Hi, I am Research Analyst.");
    expect(afterAgent[0]?.previousContent).toBe("Initial draft");
    expect(afterAgent[0]?.updatedBy).toBe("agent");
    expect(afterAgent[0]?.agentName).toBe("Research Analyst");

    await owner.mutation(api.projects.undoCanvasUpdate, { itemId: docId });
    const afterUndo = await owner.query(api.projects.listCanvasItems, { roomId: projectA });
    expect(afterUndo[0]?.content).toBe("Initial draft");
    expect(afterUndo[0]?.previousContent).toBeUndefined();
  });

  it("supports Internal project categorization, approval-gated promotion to Company Memory/Docs, and blocks Client leakage", async () => {
    const { t, owner, workspaceId, agentId, projectA } = await setup();

    // Client project (projectA) cannot promote docs or memories into Company Knowledge/Memory.
    const clientMemId = await owner.mutation(api.projects.addMemory, {
      roomId: projectA,
      text: "Client confidential margin info",
      kind: "client_fact",
    });
    await expect(
      owner.mutation(api.projects.requestPromotionToCompany, {
        roomId: projectA,
        kind: "memory",
        sourceId: clientMemId,
      }),
    ).rejects.toThrow(/Internal/i);

    // Internal / Department project allows requesting promotion, requiring approval before landing in Company Knowledge/Memory.
    const internalRoomId = await owner.mutation(api.rooms.create, {
      workspaceId,
      name: "Ops Playbook",
      ownerType: "internal",
      department: "Operations",
      participantAgentIds: [agentId],
    });
    const internalDocId = await owner.mutation(api.projects.addDoc, {
      roomId: internalRoomId,
      title: "Q4 Ops Checklist",
      body: "Verify weekly metrics and review SLA targets every Friday.",
    });
    const internalMemId = await owner.mutation(api.projects.addMemory, {
      roomId: internalRoomId,
      text: "Standard kickoff turnaround is 48 hours",
      kind: "decision",
    });

    const docReqId = await owner.mutation(api.projects.requestPromotionToCompany, {
      roomId: internalRoomId,
      kind: "doc",
      sourceId: internalDocId,
    });
    const memReqId = await owner.mutation(api.projects.requestPromotionToCompany, {
      roomId: internalRoomId,
      kind: "memory",
      sourceId: internalMemId,
    });

    // Nothing lands in main Company Knowledge/Memory until approved.
    expect(await owner.query(api.knowledge.listDocs, { workspaceId })).toHaveLength(0);
    expect(await owner.query(api.knowledge.listCompanyMemories, { workspaceId })).toHaveLength(0);
    expect(await owner.query(api.projects.listPendingPromotions, { workspaceId })).toHaveLength(2);

    // Non-admin/outsider cannot approve; owner approves doc and rejects/or approves memory.
    const outsider = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
    await outsider.mutation(api.users.updateCurrentUser, {});
    await expect(
      outsider.mutation(api.projects.reviewPromotion, { requestId: docReqId, decision: "approved" }),
    ).rejects.toThrow();

    await owner.mutation(api.projects.reviewPromotion, {
      requestId: docReqId,
      decision: "approved",
    });
    await owner.mutation(api.projects.reviewPromotion, {
      requestId: memReqId,
      decision: "approved",
    });

    const companyDocs = await owner.query(api.knowledge.listDocs, { workspaceId });
    const companyMems = await owner.query(api.knowledge.listCompanyMemories, { workspaceId });
    expect(companyDocs).toHaveLength(1);
    expect(companyDocs[0].title).toBe("Q4 Ops Checklist");
    expect(companyMems).toHaveLength(1);
    expect(companyMems[0].text).toBe("Standard kickoff turnaround is 48 hours");
    expect(companyMems[0].sourceRoomName).toBe("Ops Playbook");
    expect(await owner.query(api.projects.listPendingPromotions, { workspaceId })).toHaveLength(0);
  });

  it("opens a persistent Living Project Brief tab and dedicated Project Brief chat thread, and preserves brief content on revisit", async () => {
    const { owner, projectA } = await setup();

    const first = await owner.mutation(api.projects.startOrRevisitBrief, { roomId: projectA });
    expect(first.isRevisit).toBe(false);
    expect(first.briefCanvasItemId).toBeTruthy();
    expect(first.briefThreadId).toBeTruthy();

    const [roomAfterFirst, itemsAfterFirst, threadsAfterFirst, msgsAfterFirst] = await Promise.all([
      owner.query(api.rooms.get, { roomId: projectA }),
      owner.query(api.projects.listCanvasItems, { roomId: projectA }),
      owner.query(api.projects.listThreads, { roomId: projectA }),
      owner.query(api.rooms.listMessages, { roomId: projectA, threadId: first.briefThreadId }),
    ]);

    expect(roomAfterFirst?.hasBrief).toBe(true);
    expect(itemsAfterFirst[0]?.title).toBe("Project Brief");
    expect(threadsAfterFirst[0]?.title).toBe("Project Brief");
    expect(msgsAfterFirst.some((m) => m.senderType === "user")).toBe(true);

    // Edit Living Brief content, close the tab, then Revisit — content persists and no duplicate kickoff message is sent.
    await owner.mutation(api.projects.updateCanvasItem, {
      itemId: first.briefCanvasItemId!,
      content: "# Project Brief\n\nUpdated living goal: launch Q4 brand.",
    });
    await owner.mutation(api.projects.removeCanvasItem, { itemId: first.briefCanvasItemId! });

    const second = await owner.mutation(api.projects.startOrRevisitBrief, { roomId: projectA });
    expect(second.isRevisit).toBe(true);
    expect(second.briefThreadId).toBe(first.briefThreadId);

    const itemsAfterRevisit = await owner.query(api.projects.listCanvasItems, { roomId: projectA });
    expect(itemsAfterRevisit).toHaveLength(1);
    expect(itemsAfterRevisit[0]?.content).toContain("Updated living goal: launch Q4 brand.");
  });

  it("routes doc canvas tool calls with messageId into roomMessages.directPush instead of canvasProposals", async () => {
    const { t, owner, workspaceId, projectA } = await setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("data: [DONE]\n\n", { status: 200 })),
    );
    await owner.mutation(api.rooms.send, { roomId: projectA, content: "Write a brief" });
    const msgs = await owner.query(api.rooms.listMessages, { roomId: projectA });
    const msgId = msgs[0]!._id;

    const createRes = await t.mutation(internal.projects.runCreateCanvasItem, {
      roomId: projectA,
      workspaceId,
      agentName: "Strategist",
      messageId: msgId,
      kind: "doc",
      title: "Launch Plan",
      content: "## Phase 1\nKickoff",
    });
    expect(createRes).toContain("center pane");

    const afterCreate = await owner.query(api.rooms.listMessages, { roomId: projectA });
    expect(afterCreate[0]?.directPush).toMatchObject({
      title: "Launch Plan",
      content: "## Phase 1\nKickoff",
      status: "pending",
    });
    expect(await owner.query(api.projects.listCanvasProposals, { roomId: projectA })).toHaveLength(0);

    const updateRes = await t.mutation(internal.projects.runUpdateCanvasItem, {
      roomId: projectA,
      workspaceId,
      agentName: "Strategist",
      messageId: msgId,
      title: "Launch Plan v2",
      content: "## Phase 1\nUpdated Kickoff",
      mode: "replace",
    });
    expect(updateRes).toContain("center pane");

    const afterUpdate = await owner.query(api.rooms.listMessages, { roomId: projectA });
    expect(afterUpdate[0]?.directPush).toMatchObject({
      title: "Launch Plan v2",
      content: "## Phase 1\nUpdated Kickoff",
      status: "pending",
    });
    expect(await owner.query(api.projects.listCanvasProposals, { roomId: projectA })).toHaveLength(0);
  });
});
