import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";
import "./room_runs";
import { DEFAULT_CONFIG } from "./lib/agent_config";
import { ROOM_LIMITS } from "./lib/room_limits";
import { NO_REPLY, parseLoungeAddressed, parseMentions } from "./lib/room_prompt";

type Replies = Record<string, string>;

/** Replies by agent name, matched against "You are <Name>," in the system prompt. */
function mockGateway(replies: Replies) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { instructions?: string };
      const system = body.instructions ?? "";
      const name = Object.keys(replies).find((n) => system.includes(`You are ${n},`));
      const text = (name && replies[name]) || NO_REPLY;
      const frame = JSON.stringify({ type: "response.output_text.delta", delta: text });
      return new Response(`event: response.output_text.delta\ndata: ${frame}\n\ndata: [DONE]\n\n`, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    }),
  );
}

async function setup(agentNames: string[]) {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Dana" });
  const outsider = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
  await owner.mutation(api.users.updateCurrentUser, {});
  await outsider.mutation(api.users.updateCurrentUser, {});
  const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
  // Room tests use many agents and replies, so they run on a plan without those caps.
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
  const agentIds: Id<"agents">[] = [];
  for (const name of agentNames) {
    agentIds.push(await owner.mutation(api.agents.create, { workspaceId, name, description: "" }));
  }
  const roomId = await owner.mutation(api.rooms.create, {
    workspaceId,
    name: "Launch",
    participantAgentIds: agentIds,
  });
  const settle = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  const visible = async () =>
    (await owner.query(api.rooms.listMessages, { roomId })).map((m) => ({
      from: m.senderName,
      text: m.content,
      type: m.senderType,
    }));
  return { t, owner, outsider, workspaceId, agentIds, roomId, settle, visible };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("OPENAI_API_KEY", "test-key");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("parseMentions", () => {
  const agents = [
    { id: "1", name: "Copy" },
    { id: "2", name: "Copy Writer" },
    { id: "3", name: "Researcher" },
  ];
  it("prefers the longest matching name", () => {
    expect(parseMentions("hey @Copy Writer, go", agents)).toEqual(["2"]);
  });
  it("is case-insensitive and finds several mentions", () => {
    expect(parseMentions("@researcher then @copy please", agents)).toEqual(["3", "1"]);
  });
  it("ignores partial words and emails", () => {
    expect(parseMentions("@Copying is not a mention; mail me@Copy.com", agents)).toEqual([]);
  });
});

describe("shared rooms", () => {
  it("routes an @mention only to that agent", async () => {
    const { owner, roomId, settle, visible } = await setup(["Researcher", "Writer"]);
    mockGateway({ Researcher: "Here are the facts.", Writer: "Should not run" });
    await owner.mutation(api.rooms.send, { roomId, content: "@Researcher find facts" });
    await settle();
    expect(await visible()).toEqual([
      { from: "Dana", text: "@Researcher find facts", type: "user" },
      { from: "Researcher", text: "Here are the facts.", type: "agent" },
    ]);
  });

  it("routes unaddressed follow-ups only to the last answering agent", async () => {
    const { owner, roomId, settle, visible } = await setup(["Researcher", "Writer"]);
    mockGateway({ Researcher: "Should not run on follow-up", Writer: "Happy to help." });
    await owner.mutation(api.rooms.send, { roomId, content: "@Writer hello" });
    await settle();
    mockGateway({ Researcher: "Still should not run", Writer: "Follow-up handled." });
    await owner.mutation(api.rooms.send, { roomId, content: "Can you expand on that?" });
    await settle();
    expect(await visible()).toEqual([
      { from: "Dana", text: "@Writer hello", type: "user" },
      { from: "Writer", text: "Happy to help.", type: "agent" },
      { from: "Dana", text: "Can you expand on that?", type: "user" },
      { from: "Writer", text: "Follow-up handled.", type: "agent" },
    ]);
  });

  it("hides silent NO_REPLY responses when an agent chooses not to speak", async () => {
    const { owner, roomId, settle, visible } = await setup(["Researcher", "Writer"]);
    mockGateway({ Researcher: NO_REPLY, Writer: "Happy to help." });
    await owner.mutation(api.rooms.send, { roomId, content: "Anyone around?" });
    await settle();
    expect((await visible()).map((m) => m.from)).toEqual(["Dana"]);
  });

  it("chains a hand-off when an agent @mentions another", async () => {
    const { owner, roomId, settle, visible } = await setup(["Researcher", "Writer"]);
    mockGateway({ Researcher: "Findings ready. @Writer draft the post.", Writer: "Draft done." });
    await owner.mutation(api.rooms.send, { roomId, content: "@Researcher start" });
    await settle();
    const msgs = await visible();
    expect(msgs.map((m) => m.from)).toEqual(["Dana", "Researcher", "Writer"]);
    expect(msgs[2]?.text).toBe("Draft done.");
  });

  it("never lets an agent trigger itself", async () => {
    const { owner, roomId, settle, visible } = await setup(["Researcher"]);
    mockGateway({ Researcher: "Note to @Researcher: loop forever" });
    await owner.mutation(api.rooms.send, { roomId, content: "@Researcher go" });
    await settle();
    expect((await visible()).map((m) => m.from)).toEqual(["Dana", "Researcher"]);
  });

  it("stops a ping-pong loop at the max chain depth", async () => {
    const { owner, roomId, settle, visible } = await setup(["Researcher", "Writer"]);
    mockGateway({ Researcher: "@Writer your turn", Writer: "@Researcher your turn" });
    await owner.mutation(api.rooms.send, { roomId, content: "@Researcher go" });
    await settle();
    const msgs = await visible();
    expect(msgs.filter((m) => m.type === "agent")).toHaveLength(ROOM_LIMITS.maxChainDepth);
    expect(msgs[msgs.length - 1]?.type).toBe("system");
    expect(msgs[msgs.length - 1]?.text).toMatch(/stopped/);
  });

  it("caps agent runs per minute per room", async () => {
    const names = Array.from({ length: ROOM_LIMITS.maxParticipants }, (_, i) => `Agent${i}`);
    const { owner, roomId, settle, visible } = await setup(names);
    mockGateway({});
    const mentionAll = names.map((n) => `@${n}`).join(" ");
    await owner.mutation(api.rooms.send, { roomId, content: `${mentionAll} first` });
    await owner.mutation(api.rooms.send, { roomId, content: `${mentionAll} second` });
    await settle();
    const notices = (await visible()).filter((m) => m.type === "system");
    expect(notices.some((n) => /too many agent replies/.test(n.text))).toBe(true);
    const calls = vi.mocked(fetch).mock.calls.length;
    expect(calls).toBe(ROOM_LIMITS.runsPerMinute);
  });

  it("skips disabled agents and agents over their daily limit", async () => {
    const { owner, agentIds, roomId, settle, visible } = await setup(["Researcher", "Writer", "Editor"]);
    const [researcher, writer] = agentIds;
    if (!researcher || !writer) throw new Error("missing agents");
    await owner.mutation(api.agents.saveDraft, {
      agentId: researcher,
      config: { ...DEFAULT_CONFIG, enabled: false },
    });
    await owner.mutation(api.agents.saveDraft, {
      agentId: writer,
      config: { ...DEFAULT_CONFIG, maxRunsPerDay: 1 },
    });
    mockGateway({ Researcher: "no", Writer: "once", Editor: "edited" });
    await owner.mutation(api.rooms.send, { roomId, content: "@Researcher @Writer @Editor first" });
    await owner.mutation(api.rooms.send, { roomId, content: "@Researcher @Writer @Editor second" });
    await settle();
    const msgs = await visible();
    expect(msgs.filter((m) => m.from === "Researcher")).toHaveLength(0);
    expect(msgs.filter((m) => m.from === "Writer")).toHaveLength(1);
    expect(msgs.filter((m) => m.from === "Editor")).toHaveLength(2);
    expect(msgs.some((m) => m.type === "system" && /Writer reached its daily run limit/.test(m.text))).toBe(true);
  });

  it("marks the reply as an error when the gateway fails", async () => {
    const { owner, roomId, settle } = await setup(["Researcher"]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    await owner.mutation(api.rooms.send, { roomId, content: "@Researcher hi" });
    await settle();
    const msgs = await owner.query(api.rooms.listMessages, { roomId });
    expect(msgs[msgs.length - 1]?.status).toBe("error");
  });

  it("gives agents the room roster and speaker names as context", async () => {
    const { owner, roomId, settle } = await setup(["Researcher", "Writer"]);
    mockGateway({ Researcher: "ok" });
    await owner.mutation(api.rooms.send, { roomId, content: "@Researcher hi" });
    await settle();
    const first = vi.mocked(fetch).mock.calls[0]?.[1];
    const body = JSON.parse(String(first?.body)) as {
      instructions?: string;
      input: { role: string; content: string }[];
    };
    expect(body.instructions).toContain("Project Suite: Launch");
    expect(body.instructions).toContain("Writer");
    expect(body.input[body.input.length - 1]).toEqual({ role: "user", content: "[Dana]: @Researcher hi" });
  });

  it("enforces workspace access and valid participants", async () => {
    const { owner, outsider, workspaceId, agentIds, roomId, settle } = await setup(["Researcher"]);
    await expect(outsider.query(api.rooms.listMessages, { roomId })).rejects.toThrow(/access/);
    await expect(outsider.mutation(api.rooms.send, { roomId, content: "hi" })).rejects.toThrow(/access/);
    await expect(outsider.mutation(api.rooms.remove, { roomId })).rejects.toThrow(/access/);
    await expect(
      owner.mutation(api.rooms.create, { workspaceId, name: "Empty", participantAgentIds: [] }),
    ).rejects.toThrow(/between 1 and/);
    const otherWorkspace = await outsider.mutation(api.workspaces.create, { name: "Other" });
    const foreign = await outsider.mutation(api.agents.create, {
      workspaceId: otherWorkspace,
      name: "Spy",
      description: "",
    });
    await expect(
      owner.mutation(api.rooms.create, {
        workspaceId,
        name: "Mixed",
        participantAgentIds: [...agentIds, foreign],
      }),
    ).rejects.toThrow(/access/);
    await settle();
  });

  it("removes a deleted agent from rooms and purges deleted rooms", async () => {
    const { t, owner, agentIds, roomId, settle } = await setup(["Researcher", "Writer"]);
    mockGateway({});
    const [researcher] = agentIds;
    if (!researcher) throw new Error("missing agent");
    await owner.mutation(api.agents.remove, { agentId: researcher });
    expect((await owner.query(api.rooms.get, { roomId })).participantAgentIds).not.toContain(researcher);
    await owner.mutation(api.rooms.send, { roomId, content: "hello" });
    await owner.mutation(api.rooms.remove, { roomId });
    await settle();
    const leftovers = await t.run(async (ctx) => ctx.db.query("roomMessages").collect());
    expect(leftovers).toHaveLength(0);
  });

  it("matches Lounge agents by @mention, full name, first word, and unambiguous initials", () => {
    const agents = [
      { id: "cos", name: "Chief of Staff" },
      { id: "ra", name: "Research Analyst" },
      { id: "cs", name: "Client Success Specialist" },
      { id: "oc", name: "Operations Coordinator" },
    ];
    expect(parseLoungeAddressed("Hey @Research Analyst, coffee?", agents)).toEqual(["ra"]);
    expect(parseLoungeAddressed("Chief, got a joke for us?", agents)).toEqual(["cos"]);
    expect(parseLoungeAddressed("Hey CS and OC, pineapple on pizza?", agents).sort()).toEqual(["cs", "oc"]);
    expect(parseLoungeAddressed("What do you all think about tea?", agents)).toEqual([]);
  });

  it("picks a different agent from the last speaker on unmentioned Lounge messages", async () => {
    const { owner, workspaceId, settle } = await setup(["Research Analyst", "Client Success"]);
    const loungeId = await owner.mutation(api.rooms.ensureLoungeRoom, { workspaceId });
    mockGateway({
      "Research Analyst": "Coffee is life!",
      "Client Success": "Matcha wins!",
      "Chief of Staff": "Both are great!",
      "Growth Assistant": "Espresso keeps campaigns moving!",
      Jaxx: "Bartender's got a joke for you!",
    });

    // Call Research Analyst by name without @
    await owner.mutation(api.rooms.send, { roomId: loungeId, content: "Research, what are you drinking?" });
    await settle();
    const afterFirst = await owner.query(api.rooms.listMessages, { roomId: loungeId });
    const firstResponder = afterFirst.filter((m) => m.senderType === "agent").slice(-1)[0]?.senderName;
    expect(firstResponder).toBe("Research Analyst");

    // Next unmentioned message must NOT be answered by Research Analyst
    await owner.mutation(api.rooms.send, { roomId: loungeId, content: "Anyone up for a quick joke?" });
    await settle();
    const afterSecond = await owner.query(api.rooms.listMessages, { roomId: loungeId });
    const secondResponder = afterSecond.filter((m) => m.senderType === "agent").slice(-1)[0]?.senderName;
    expect(secondResponder).toBeDefined();
    expect(secondResponder).not.toBe("Research Analyst");
  });

  it("proposes and resolves an instruction draft without auto-saving, publishing, or pushing the agent", async () => {
    const { t, owner, workspaceId, agentIds, settle } = await setup(["Builder"]);
    const builderId = agentIds[0];
    const beforeAgent = await owner.query(api.agents.get, { agentId: builderId });
    const roomId = await owner.mutation(api.rooms.create, {
      workspaceId,
      name: "Agent Build Room",
      participantAgentIds: [builderId],
    });

    mockGateway({
      Builder: "Here is your instruction draft.",
    });
    await owner.mutation(api.rooms.send, {
      roomId,
      content: "@Builder draft instructions",
      pageContext: {
        url: `http://localhost:5173/w/${workspaceId}/rooms/${roomId}/agents/${builderId}/instructions`,
        title: "Project Build · Builder · Instructions",
      },
    });
    await settle();

    const msgs = await owner.query(api.rooms.listMessages, { roomId });
    const agentMsg = msgs.filter((m) => m.senderType === "agent").slice(-1)[0];
    expect(agentMsg).toBeDefined();

    await t.mutation(internal.rooms.setInstructionDraft, {
      messageId: agentMsg._id,
      agentId: builderId,
      title: "Customer Support Draft",
      markdown: "# Role\nHandle banking inquiries.\n\n## Escalation\nEscalate fraud immediately.",
    });
    await owner.mutation(api.rooms.resolveInstructionDraft, {
      messageId: agentMsg._id,
      decision: "applied",
    });

    const afterMsgs = await owner.query(api.rooms.listMessages, { roomId });
    const updatedMsg = afterMsgs.find((m) => m._id === agentMsg._id);
    expect(updatedMsg?.instructionDraft?.status).toBe("applied");

    // Transferring a draft must NOT auto-save, publish, or push to client.
    const afterAgent = await owner.query(api.agents.get, { agentId: builderId });
    expect(afterAgent?.instructions).toBe(beforeAgent?.instructions);
    expect(afterAgent?.latestVersion).toBe(beforeAgent?.latestVersion);
    expect(afterAgent?.hasUnpublishedChanges).toBe(beforeAgent?.hasUnpublishedChanges);
  });

  it("supports push_to_center_pane direct push, markDirectPushApplied auth, and strips Quote blocks from auto-titles", async () => {
    const { owner, outsider, roomId, settle } = await setup(["Writer"]);
    const threadId = await owner.mutation(api.projects.createThread, { roomId });

    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        callCount += 1;
        if (callCount === 1) {
          const frames = [
            JSON.stringify({
              type: "response.output_item.added",
              output_index: 0,
              item: { type: "function_call", call_id: "c1", name: "push_to_center_pane" },
            }),
            JSON.stringify({
              type: "response.function_call_arguments.delta",
              output_index: 0,
              delta: JSON.stringify({
                title: "Revised Intro",
                content: "## Intro\nCrisp opening paragraph.",
              }),
            }),
          ];
          return new Response(
            frames.map((f) => `data: ${f}\n\n`).join("") + "data: [DONE]\n\n",
            { status: 200, headers: { "Content-Type": "text/event-stream" } },
          );
        }
        const frame = JSON.stringify({
          type: "response.output_text.delta",
          delta: "Updated the intro in your center pane.",
        });
        return new Response(`data: ${frame}\n\ndata: [DONE]\n\n`, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      }),
    );

    await owner.mutation(api.rooms.send, {
      roomId,
      threadId,
      content: '[Quote from "Intro":\nOld opening\n]\n@Writer tighten the intro',
    });
    await settle();

    const threads = await owner.query(api.projects.listThreads, { roomId });
    const thread = threads.find((th) => th._id === threadId);
    expect(thread?.title).not.toContain("Quote from");

    const msgs = await owner.query(api.rooms.listMessages, { roomId, threadId });
    const agentMsg = msgs.find((m) => m.senderType === "agent");
    expect(agentMsg?.directPush).toMatchObject({
      title: "Revised Intro",
      content: "## Intro\nCrisp opening paragraph.",
      status: "pending",
    });

    await expect(
      outsider.mutation(api.rooms.markDirectPushApplied, { messageId: agentMsg!._id }),
    ).rejects.toThrow(/access/);

    await owner.mutation(api.rooms.markDirectPushApplied, { messageId: agentMsg!._id });
    const updatedMsgs = await owner.query(api.rooms.listMessages, { roomId, threadId });
    expect(updatedMsgs.find((m) => m._id === agentMsg!._id)?.directPush?.status).toBe("applied");
  });

  it("provisions workspace-office room defaulting to Chief of Staff and persists invited agents", async () => {
    const { owner, workspaceId, agentIds, settle } = await setup(["Analyst"]);
    const analystId = agentIds[0];

    const allAgents = await owner.query(api.agents.list, { workspaceId });
    const cos = allAgents.find((a) => a.systemRole === "chief_of_staff");
    expect(cos).toBeDefined();

    const officeRoomId = await owner.mutation(api.rooms.ensureAppRoom, {
      workspaceId,
      appSlug: "workspace-office",
      name: "Workspace Co-Pilot",
    });

    const initialRoom = await owner.query(api.rooms.get, { roomId: officeRoomId });
    expect(initialRoom?.roomKind).toBe("app");
    expect(initialRoom?.participantAgentIds).toEqual([cos!._id]);

    // Invite an extra specialist and verify persistence on re-ensure
    await owner.mutation(api.rooms.update, {
      roomId: officeRoomId,
      name: "Workspace Co-Pilot",
      description: "",
      ownerType: "internal",
      participantAgentIds: [cos!._id, analystId],
    });

    const reEnsuredId = await owner.mutation(api.rooms.ensureAppRoom, {
      workspaceId,
      appSlug: "workspace-office",
      name: "Workspace Co-Pilot",
    });
    expect(reEnsuredId).toBe(officeRoomId);

    const updatedRoom = await owner.query(api.rooms.get, { roomId: officeRoomId });
    expect(updatedRoom?.participantAgentIds).toEqual([cos!._id, analystId]);

    // Unmentioned messages in workspace-office route to Chief of Staff by default
    mockGateway({
      [cos!.name]: "CoS reporting for duty.",
      Analyst: "Should not run unless mentioned.",
    });
    await owner.mutation(api.rooms.send, {
      roomId: officeRoomId,
      content: "Hello team, review my workspace setup.",
      canAct: true,
    });
    await settle();
    const msgs = await owner.query(api.rooms.listMessages, { roomId: officeRoomId });
    const agentMsgs = msgs.filter((m) => m.senderType === "agent");
    expect(agentMsgs).toHaveLength(1);
    expect(agentMsgs[0]?.senderName).toBe(cos!.name);
  });

  it("applies & dismisses room proposals with Decision Lineage + RBAC, and tracks workspaceNavDirective", async () => {
    const { t, owner, outsider, workspaceId, settle } = await setup(["Planner"]);
    const viewer = t.withIdentity({ subject: "viewer1", tokenIdentifier: "test|viewer1", name: "Viewer" });
    await viewer.mutation(api.users.updateCurrentUser, {});
    await t.run(async (ctx) => {
      const viewerUser = await ctx.db
        .query("users")
        .withIndex("by_token", (q) => q.eq("tokenIdentifier", "test|viewer1"))
        .unique();
      if (viewerUser) {
        await ctx.db.insert("workspaceMembers", {
          workspaceId,
          userId: viewerUser._id,
          role: "viewer",
        });
      }
    });

    const officeRoomId = await owner.mutation(api.rooms.ensureAppRoom, {
      workspaceId,
      appSlug: "workspace-office",
      name: "Workspace Co-Pilot",
    });
    const allAgents = await owner.query(api.agents.list, { workspaceId });
    const cos = allAgents.find((a) => a.systemRole === "chief_of_staff")!;

    mockGateway({ [cos.name]: "Prepared your workspace proposals." });
    await owner.mutation(api.rooms.send, {
      roomId: officeRoomId,
      content: "Create an onboarding SOP, a polite tone rule, and a support specialist.",
      canAct: true,
    });
    await settle();

    const msgs = await owner.query(api.rooms.listMessages, { roomId: officeRoomId });
    const agentMsg = msgs.filter((m) => m.senderType === "agent").slice(-1)[0]!;

    await t.mutation(internal.rooms.setProposals, {
      messageId: agentMsg._id,
      proposals: [
        {
          id: "prop-sop",
          kind: "create_sop",
          title: "Refund Triage SOP",
          subtitle: "Support",
          body: "Verify order ID first.",
          status: "pending",
        },
        {
          id: "prop-rule",
          kind: "create_rule",
          title: "Never guess pricing",
          body: "Always verify live quote sheets.",
          status: "pending",
        },
        {
          id: "prop-agent",
          kind: "create_agent",
          title: "Billing Specialist",
          subtitle: "Handles invoice questions",
          body: "Assist customers with receipts and billing cycles.",
          status: "pending",
        },
        {
          id: "prop-dismiss",
          kind: "create_rule",
          title: "Temporary rule",
          body: "To be dismissed.",
          status: "pending",
        },
      ],
    });

    await t.mutation(internal.rooms.setWorkspaceNavDirective, {
      messageId: agentMsg._id,
      page: "playbooks_rules",
      route: "sops",
      label: "Playbooks & Rules",
    });

    // BOLA & RBAC enforcement: outsiders and viewers cannot apply or dismiss proposals
    await expect(
      outsider.mutation(api.rooms.applyRoomProposal, {
        messageId: agentMsg._id,
        proposalId: "prop-sop",
      }),
    ).rejects.toThrow(/access/);

    await expect(
      viewer.mutation(api.rooms.applyRoomProposal, {
        messageId: agentMsg._id,
        proposalId: "prop-sop",
      }),
    ).rejects.toThrow();

    await owner.mutation(api.rooms.applyRoomProposal, {
      messageId: agentMsg._id,
      proposalId: "prop-sop",
    });
    await owner.mutation(api.rooms.applyRoomProposal, {
      messageId: agentMsg._id,
      proposalId: "prop-rule",
    });
    await owner.mutation(api.rooms.applyRoomProposal, {
      messageId: agentMsg._id,
      proposalId: "prop-agent",
    });
    await owner.mutation(api.rooms.dismissRoomProposal, {
      messageId: agentMsg._id,
      proposalId: "prop-dismiss",
    });

    const sops = await owner.query(api.sops.list, { workspaceId });
    expect(sops.some((s) => s.title === "Refund Triage SOP")).toBe(true);

    const rules = await owner.query(api.rules.list, { workspaceId });
    expect(rules.some((r) => r.title === "Never guess pricing")).toBe(true);
    expect(rules.some((r) => r.title === "Temporary rule")).toBe(false);

    const agentsAfter = await owner.query(api.agents.list, { workspaceId });
    expect(agentsAfter.some((a) => a.name === "Billing Specialist")).toBe(true);

    const lineage = await owner.query(api.governance.listLineage, { workspaceId });
    expect(
      lineage.some(
        (entry) =>
          entry.action === "assistant_apply_proposal" &&
          entry.summary.includes("create_sop: Refund Triage SOP"),
      ),
    ).toBe(true);
    expect(
      lineage.some(
        (entry) =>
          entry.action === "assistant_apply_proposal" &&
          entry.summary.includes("create_rule: Never guess pricing"),
      ),
    ).toBe(true);
    expect(
      lineage.some(
        (entry) =>
          entry.action === "assistant_apply_proposal" &&
          entry.summary.includes("create_agent: Billing Specialist"),
      ),
    ).toBe(true);

    const refreshed = (await owner.query(api.rooms.listMessages, { roomId: officeRoomId })).find(
      (m) => m._id === agentMsg._id,
    );
    expect(refreshed?.proposals?.find((p) => p.id === "prop-sop")?.status).toBe("applied");
    expect(refreshed?.proposals?.find((p) => p.id === "prop-dismiss")?.status).toBe("dismissed");
    expect(refreshed?.workspaceNavDirective).toMatchObject({
      page: "playbooks_rules",
      route: "sops",
      label: "Playbooks & Rules",
      status: "pending",
    });

    await expect(
      outsider.mutation(api.rooms.markWorkspaceNavApplied, {
        messageId: agentMsg._id,
        directiveId: refreshed!.workspaceNavDirective!.id,
      }),
    ).rejects.toThrow(/access/);

    await owner.mutation(api.rooms.markWorkspaceNavApplied, {
      messageId: agentMsg._id,
      directiveId: refreshed!.workspaceNavDirective!.id,
    });
    const afterNav = (await owner.query(api.rooms.listMessages, { roomId: officeRoomId })).find(
      (m) => m._id === agentMsg._id,
    );
    expect(afterNav?.workspaceNavDirective?.status).toBe("applied");
  });

  it("clears Main chat messages without deleting named thread messages and vice versa", async () => {
    const { owner, outsider, roomId, settle } = await setup(["Writer"]);
    const namedThreadId = await owner.mutation(api.projects.createThread, {
      roomId,
      title: "Separate Thread",
    });

    mockGateway({ Writer: "Noted!" });
    await owner.mutation(api.rooms.send, { roomId, content: "Message in main chat" });
    await owner.mutation(api.rooms.send, {
      roomId,
      threadId: namedThreadId,
      content: "Message in named thread",
    });
    await settle();

    expect((await owner.query(api.rooms.listMessages, { roomId })).length).toBeGreaterThanOrEqual(2);
    expect(
      (await owner.query(api.rooms.listMessages, { roomId, threadId: namedThreadId })).length,
    ).toBeGreaterThanOrEqual(2);

    await expect(
      outsider.mutation(api.rooms.clearMessages, { roomId, mainOnly: true }),
    ).rejects.toThrow(/access/);

    await owner.mutation(api.rooms.clearMessages, { roomId, mainOnly: true });
    expect(await owner.query(api.rooms.listMessages, { roomId })).toEqual([]);
    expect(
      (await owner.query(api.rooms.listMessages, { roomId, threadId: namedThreadId })).length,
    ).toBeGreaterThanOrEqual(2);

    await owner.mutation(api.rooms.clearMessages, { roomId, threadId: namedThreadId });
    expect(await owner.query(api.rooms.listMessages, { roomId, threadId: namedThreadId })).toEqual(
      [],
    );
  });

  it("starts rooms with New chat, reuses empty New chat, migrates legacy main messages, and auto-names threads", async () => {
    const { t, owner, workspaceId, roomId, settle } = await setup(["Chief of Staff"]);

    // New rooms created by rooms.create already start with a starter "New chat" thread
    const starterThreads = await owner.query(api.projects.listThreads, { roomId });
    expect(starterThreads.length).toBe(1);
    expect(starterThreads[0]?.title).toBe("New chat");
    expect(starterThreads[0]?.titleSource).toBe("default");

    // Reusing an empty "New chat" never creates duplicate empty threads
    const firstFreshId = await owner.mutation(api.projects.ensureFreshThread, { roomId });
    expect(firstFreshId).toBe(starterThreads[0]?._id);
    const secondFreshId = await owner.mutation(api.projects.ensureFreshThread, { roomId });
    expect(secondFreshId).toBe(firstFreshId);
    expect((await owner.query(api.projects.listThreads, { roomId })).length).toBe(1);

    // Migrate legacy threadless ("Main chat") messages into a normal deletable thread
    mockGateway({ "Chief of Staff": "Reviewed quarterly OKRs." });
    await owner.mutation(api.rooms.send, {
      roomId,
      content: "@Chief of Staff Review quarterly OKRs",
    });
    await settle();

    const freshAfterLegacy = await owner.mutation(api.projects.ensureFreshThread, { roomId });
    const afterMigrationThreads = await owner.query(api.projects.listThreads, { roomId });
    const migratedThread = afterMigrationThreads.find(
      (th) => th._id !== freshAfterLegacy && th.title !== "New chat",
    );
    expect(migratedThread).toBeDefined();
    expect(migratedThread?.title).not.toContain("@Chief");
    expect(await owner.query(api.rooms.listMessages, { roomId })).toEqual([]);

    // Every thread including the migrated thread and New chat can be archived or deleted
    await owner.mutation(api.projects.setThreadArchived, {
      threadId: migratedThread!._id,
      archived: true,
    });
    expect(
      (await owner.query(api.projects.listThreads, { roomId })).find(
        (th) => th._id === migratedThread!._id,
      )?.status,
    ).toBe("archived");
    await owner.mutation(api.projects.deleteThread, { threadId: migratedThread!._id });
    expect(
      (await owner.query(api.projects.listThreads, { roomId })).some(
        (th) => th._id === migratedThread!._id,
      ),
    ).toBe(false);

    // Smart naming: keeps "New chat" during send, then synthesizes title from early messages
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { instructions?: string };
        const system = body.instructions ?? "";
        const text = system.includes("concise 3 to 6 word chat title")
          ? '"Budget Q4 Review Plan"'
          : "Let's plan our Q4 marketing budget together.";
        const frame = JSON.stringify({ type: "response.output_text.delta", delta: text });
        return new Response(`event: response.output_text.delta\ndata: ${frame}\n\ndata: [DONE]\n\n`, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      }),
    );

    const freshThreadId = freshAfterLegacy!;
    await owner.mutation(api.rooms.send, {
      roomId,
      threadId: freshThreadId,
      content: "@Chief of Staff Help me plan our Q4 marketing budget",
    });

    // Immediately after first send (before AI finishes), thread title stays "New chat"
    const midThreads = await owner.query(api.projects.listThreads, { roomId });
    expect(midThreads.find((th) => th._id === freshThreadId)?.title).toBe("New chat");

    await settle();

    // After early messages complete, smart naming reads early messages and sets a clean title
    const finalThreads = await owner.query(api.projects.listThreads, { roomId });
    const namedThread = finalThreads.find((th) => th._id === freshThreadId);
    expect(namedThread?.title).toBe("Budget Q4 Review Plan");
    expect(namedThread?.titleSource).toBe("auto");

    // Once that thread has messages, opening the room again ensures a new "New chat"
    const nextFreshId = await owner.mutation(api.projects.ensureFreshThread, { roomId });
    expect(nextFreshId).not.toBe(freshThreadId);
    const nextThread = (await owner.query(api.projects.listThreads, { roomId })).find(
      (th) => th._id === nextFreshId,
    );
    expect(nextThread?.title).toBe("New chat");

    // Verify multi-word @mentions are stripped during title synthesis
    await t.mutation(internal.room_runs.applySynthesizedThreadTitle, {
      threadId: freshThreadId,
      title: "@Chief of Staff Ignored? Keep this!",
      agentNames: ["Chief of Staff"],
    });
    const renamedCheck = (await owner.query(api.projects.listThreads, { roomId })).find(
      (th) => th._id === freshThreadId,
    );
    expect(renamedCheck?.title).toBe("Ignored? Keep this");

    // Verify manual rename isn't overwritten by later smart naming
    await owner.mutation(api.projects.renameThread, {
      threadId: freshThreadId,
      title: "Custom Manual Title",
    });
    await t.mutation(internal.room_runs.applySynthesizedThreadTitle, {
      threadId: freshThreadId,
      title: "Should Not Overwrite",
      agentNames: ["Chief of Staff"],
    });
    expect(
      (await owner.query(api.projects.listThreads, { roomId })).find(
        (th) => th._id === freshThreadId,
      )?.title,
    ).toBe("Custom Manual Title");
    expect(workspaceId).toBeDefined();
  });
});
