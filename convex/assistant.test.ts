import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { parseAssistantToolCall } from "./lib/assistant_prompt";
import schema from "./schema";
import { modules } from "./test.setup";

function sseResponse(frames: string[]): Response {
  const body = frames.map((f) => `data: ${f}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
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

describe("setup assistant", () => {
  it("tracks onboarding setup status across company entities", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });

    const before = await owner.query(api.assistant.getSetupStatus, { workspaceId });
    expect(before.counts).toEqual({ sops: 0, rules: 0, agents: 0 });
    expect(before.steps.every((s) => !s.done)).toBe(true);

    await owner.mutation(api.sops.create, {
      workspaceId,
      title: "Support Escalation",
      status: "draft",
      body: "1. Triage\n2. Escalate",
    });

    const after = await owner.query(api.assistant.getSetupStatus, { workspaceId });
    expect(after.counts.sops).toBe(1);
    expect(after.steps.find((s) => s.key === "sops")?.done).toBe(true);
    expect(after.steps.find((s) => s.key === "rules")?.done).toBe(false);
  });

  it("stages tool proposals without writing until approved, and isolates workspaces", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
    const outsider = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
    await owner.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          JSON.stringify({
            type: "response.output_text.delta",
            delta: "I drafted a Refund Handling SOP for your review.",
          }),
        ]),
      ),
    );

    const assistantId = await owner.mutation(api.assistant.send, {
      workspaceId,
      content: "Draft a refund SOP",
      pageContext: "Company SOPs",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const parsedProposal = parseAssistantToolCall(
      "propose_sop",
      JSON.stringify({
        title: "Refund Handling",
        department: "Support",
        body: "Purpose: Handle refund requests clearly.",
      }),
    );
    expect(parsedProposal).toBeTruthy();
    await t.mutation(internal.assistant.writeProgress, {
      messageId: assistantId,
      content: "I drafted a Refund Handling SOP for your review.",
      status: "done",
      proposals: [parsedProposal!],
    });

    // Nothing written to sops until user explicitly approves.
    expect(await owner.query(api.sops.list, { workspaceId })).toHaveLength(0);

    const messages = await owner.query(api.assistant.listMessages, { workspaceId });
    expect(messages).toHaveLength(2);
    const assistantMsg = messages[1];
    expect(assistantMsg?._id).toBe(assistantId);
    expect(assistantMsg?.status).toBe("done");
    expect(assistantMsg?.proposals).toHaveLength(1);
    const proposal = assistantMsg?.proposals?.[0];
    expect(proposal?.status).toBe("pending");
    expect(proposal?.title).toBe("Refund Handling");

    // Outsider cannot read or approve.
    await expect(outsider.query(api.assistant.listMessages, { workspaceId })).rejects.toThrow();
    await expect(
      outsider.mutation(api.assistant.applyProposal, {
        messageId: assistantId,
        proposalId: proposal!.id,
      }),
    ).rejects.toThrow();

    // Approve & Save creates the SOP draft and records lineage.
    const applied = await owner.mutation(api.assistant.applyProposal, {
      messageId: assistantId,
      proposalId: proposal!.id,
    });
    expect(applied.kind).toBe("create_sop");

    const sops = await owner.query(api.sops.list, { workspaceId });
    expect(sops).toHaveLength(1);
    expect(sops[0]?.title).toBe("Refund Handling");
    expect(sops[0]?.status).toBe("draft");

    const lineage = await owner.query(api.governance.listLineage, { workspaceId });
    expect(lineage.some((l) => l.action === "assistant_apply_proposal")).toBe(true);
  });

  it("allows dismissing a pending proposal", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          JSON.stringify({ type: "response.output_text.delta", delta: "Here is a rule." }),
        ]),
      ),
    );

    const assistantId = await owner.mutation(api.assistant.send, {
      workspaceId,
      content: "Suggest a rule",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const parsedProposal = parseAssistantToolCall(
      "propose_rule",
      JSON.stringify({ title: "No PII", rule: "Never output personal data." }),
    );
    expect(parsedProposal).toBeTruthy();
    await t.mutation(internal.assistant.writeProgress, {
      messageId: assistantId,
      content: "Here is a rule.",
      status: "done",
      proposals: [parsedProposal!],
    });

    const messages = await owner.query(api.assistant.listMessages, { workspaceId });
    const proposalId = messages[1]?.proposals?.[0]?.id;
    expect(proposalId).toBeTruthy();

    await owner.mutation(api.assistant.dismissProposal, {
      messageId: assistantId,
      proposalId: proposalId!,
    });

    const updated = await owner.query(api.assistant.listMessages, { workspaceId });
    expect(updated[1]?.proposals?.[0]?.status).toBe("dismissed");
    expect(await owner.query(api.rules.list, { workspaceId })).toHaveLength(0);
  });

  it("reads active open agent context and applies approved agent updates", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
    const agentId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "Research Analyst",
      description: "Researches markets.",
      instructions: "Old instructions.",
    });

    let seenSystemPrompt = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        if (typeof init?.body === "string") {
          const parsed = JSON.parse(init.body) as { instructions?: string };
          seenSystemPrompt = parsed.instructions ?? "";
        }
        return sseResponse([
          JSON.stringify({ type: "response.output_text.delta", delta: "Ready to update." }),
        ]);
      }),
    );

    const assistantId = await owner.mutation(api.assistant.send, {
      workspaceId,
      content: "Improve this agent's instructions to cite URLs.",
      pageContext: "Agent builder (Research Analyst)",
      agentId,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(seenSystemPrompt).toContain("Currently Open Agent (Center Pane): Research Analyst");
    expect(seenSystemPrompt).toContain("Old instructions.");

    const parsedProposal = parseAssistantToolCall(
      "propose_agent_update",
      JSON.stringify({ instructions: "## Role\nVerify every source and cite URLs." }),
      { id: agentId, name: "Research Analyst" },
    );
    expect(parsedProposal).toBeTruthy();
    await t.mutation(internal.assistant.writeProgress, {
      messageId: assistantId,
      content: "Ready to update.",
      status: "done",
      proposals: [parsedProposal!],
    });

    const messages = await owner.query(api.assistant.listMessages, { workspaceId });
    const proposal = messages[1]?.proposals?.[0];
    expect(proposal?.kind).toBe("update_agent");
    expect(proposal?.targetField).toBe("instructions");

    await owner.mutation(api.assistant.applyProposal, {
      messageId: assistantId,
      proposalId: proposal!.id,
    });

    const updatedAgent = await owner.query(api.agents.get, { agentId });
    expect(updatedAgent.instructions).toBe("## Role\nVerify every source and cite URLs.");
  });

  it("tracks the 6-step progressive onboarding journey with skip and reset per user", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a" });
    const other = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
    await owner.mutation(api.users.updateCurrentUser, {});
    await other.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
    await other.mutation(api.workspaces.create, { name: "Other" });

    const initial = await owner.query(api.assistant.getSetupStatus, { workspaceId });
    expect(initial.cosName).toBe("Chief of Staff");
    expect(initial.journey.map((s) => s.key)).toEqual([
      "hire_first_agent",
      "learn_cos",
      "company_info",
      "try_projects",
      "advanced_setup",
    ]);
    expect(initial.journey.every((s) => !s.done && !s.skipped)).toBe(true);

    await owner.mutation(api.assistant.setOnboardingStepState, {
      workspaceId,
      stepKey: "learn_cos",
      state: "done",
    });
    await owner.mutation(api.assistant.setOnboardingStepState, {
      workspaceId,
      stepKey: "advanced_setup",
      state: "skipped",
    });

    const updated = await owner.query(api.assistant.getSetupStatus, { workspaceId });
    expect(updated.journey.find((s) => s.key === "learn_cos")?.done).toBe(true);
    expect(updated.journey.find((s) => s.key === "advanced_setup")?.skipped).toBe(true);

    await owner.mutation(api.assistant.setOnboardingStepState, {
      workspaceId,
      stepKey: "advanced_setup",
      state: "reset",
    });
    const resumed = await owner.query(api.assistant.getSetupStatus, { workspaceId });
    expect(resumed.journey.find((s) => s.key === "advanced_setup")?.skipped).toBe(false);
    expect(resumed.journey.find((s) => s.key === "advanced_setup")?.done).toBe(false);

    await expect(
      other.query(api.assistant.getSetupStatus, { workspaceId }),
    ).rejects.toThrow();
  });

  it("sees active agentTab + live draftSnapshot and stages skills with before/after diff", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
    const agentId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "COZ",
      description: "Chief of Staff",
      instructions: "Help the founder.",
    });

    let seenSystemPrompt = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        if (typeof init?.body === "string") {
          const parsed = JSON.parse(init.body) as { instructions?: string };
          seenSystemPrompt = parsed.instructions ?? "";
        }
        return sseResponse([
          JSON.stringify({
            type: "response.output_text.delta",
            delta: "I staged the Action Plan Builder skill for your Skills tab.",
          }),
        ]);
      }),
    );

    const assistantId = await owner.mutation(api.assistant.send, {
      workspaceId,
      content: "Add a skill on the open tab",
      pageContext: "COZ · Skills",
      agentId,
      agentTab: "skills",
      draftSnapshot: JSON.stringify({
        description: "Unsaved draft description",
      }),
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(seenSystemPrompt).toContain("**Currently Open Tab**: Skills (`skills`)");
    expect(seenSystemPrompt).toContain("Description: Unsaved draft description");

    const parsedProposal = parseAssistantToolCall(
      "propose_agent_skill",
      JSON.stringify({
        action: "add",
        name: "Action Plan Builder",
        description: "Turn any goal into a practical step-by-step plan.",
        instructions: "1. Restate goal\n2. List steps\n3. Suggest next action",
        enabled: true,
      }),
      { id: agentId, name: "COZ" },
    );
    expect(parsedProposal).toBeTruthy();
    await t.mutation(internal.assistant.writeProgress, {
      messageId: assistantId,
      content: "I staged the Action Plan Builder skill for your Skills tab.",
      status: "done",
      proposals: [parsedProposal!],
    });

    const messages = await owner.query(api.assistant.listMessages, { workspaceId });
    const proposal = messages[1]?.proposals?.[0];
    expect(proposal?.kind).toBe("update_agent");
    expect(proposal?.targetField).toBe("skill");
    expect(proposal?.beforeText).toBe("(No existing skill)");
    expect(proposal?.body).toContain("Action Plan Builder");

    // draftOnly: true marks proposal applied without mutating DB until user clicks Save.
    await owner.mutation(api.assistant.applyProposal, {
      messageId: assistantId,
      proposalId: proposal!.id,
      draftOnly: true,
    });
    const afterDraftOnly = await owner.query(api.agents.get, { agentId });
    expect(afterDraftOnly.skills ?? []).toHaveLength(0);
  });

  it("handles push_to_center_pane direct push and enforces BOLA on markDirectPushApplied", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
    const outsider = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
    await owner.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });

    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        callCount += 1;
        if (callCount === 1) {
          return sseResponse([
            JSON.stringify({
              type: "response.output_item.added",
              output_index: 0,
              item: { type: "function_call", call_id: "c1", name: "push_to_center_pane" },
            }),
            JSON.stringify({
              type: "response.function_call_arguments.delta",
              output_index: 0,
              delta: JSON.stringify({
                title: "Escalation Rules",
                content: "## Escalation\nEscalate billing disputes to finance.",
              }),
            }),
          ]);
        }
        return sseResponse([
          JSON.stringify({
            type: "response.output_text.delta",
            delta: "Pushed the escalation section into your center pane.",
          }),
        ]);
      }),
    );

    const assistantId = await owner.mutation(api.assistant.send, {
      workspaceId,
      content: '[Quote from "Role":\nHandle tickets\n]\nAdd an escalation section.',
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const messages = await owner.query(api.assistant.listMessages, { workspaceId });
    const assistantMsg = messages.find((m) => m._id === assistantId);
    expect(assistantMsg?.directPush).toMatchObject({
      title: "Escalation Rules",
      content: "## Escalation\nEscalate billing disputes to finance.",
      status: "pending",
    });
    expect(assistantMsg?.directPush?.id).toBeTruthy();

    // Outsider cannot mark applied (BOLA guard).
    await expect(
      outsider.mutation(api.assistant.markDirectPushApplied, { messageId: assistantId }),
    ).rejects.toThrow();

    await owner.mutation(api.assistant.markDirectPushApplied, { messageId: assistantId });
    const afterApplied = await owner.query(api.assistant.listMessages, { workspaceId });
    expect(afterApplied.find((m) => m._id === assistantId)?.directPush?.status).toBe("applied");
  });

  it("pre-fills skills, personality, guardrails, and starter prompts via propose_agent", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });

    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        call += 1;
        if (call === 1) {
          return sseResponse([
            JSON.stringify({
              type: "response.output_item.added",
              output_index: 0,
              item: { type: "function_call", call_id: "call_agent_1", name: "propose_agent" },
            }),
            JSON.stringify({
              type: "response.function_call_arguments.delta",
              output_index: 0,
              delta: JSON.stringify({
                name: "Jakarta Life Insurance CS",
                description: "Specialized customer service agent for Indonesian life insurance policyholders.",
                instructions: "## Role\nAssist policyholders clearly and warmly.\n\n## Escalation\nEscalate claims disputes.",
                skills: [
                  {
                    name: "Policy Coverage Lookup",
                    description: "Explain life insurance riders and benefits.",
                    instructions: "Summarize policy coverage in plain Indonesian or English.",
                  },
                ],
                personality: { formality: 75, empathy: 90, assertiveness: 60 },
                guardrails: [
                  {
                    name: "No Claim Guarantees",
                    rule: "Never guarantee claim approval before underwriting review.",
                  },
                ],
                starterPrompts: ["How do I submit a life insurance claim?"],
                tags: ["insurance", "jakarta"],
              }),
            }),
          ]);
        }
        return sseResponse([
          JSON.stringify({
            type: "response.output_text.delta",
            delta: "I prepared your Jakarta Life Insurance CS agent blueprint.",
          }),
        ]);
      }),
    );

    const assistantId = await owner.mutation(api.assistant.send, {
      workspaceId,
      content: "Build me a specialized CS agent for a life insurance company in Jakarta.",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const messages = await owner.query(api.assistant.listMessages, { workspaceId });
    const msg = messages.find((m) => m._id === assistantId);
    const proposal = msg?.proposals?.[0];
    expect(proposal?.kind).toBe("create_agent");

    const applied = await owner.mutation(api.assistant.applyProposal, {
      messageId: assistantId,
      proposalId: proposal!.id,
    });
    expect(applied.kind).toBe("create_agent");

    const created = await owner.query(api.agents.get, {
      agentId: applied.createdId as Id<"agents">,
    });
    expect(created.name).toBe("Jakarta Life Insurance CS");
    expect(created.skills).toHaveLength(1);
    expect(created.guardrails).toHaveLength(1);
    expect(created.traits?.empathy).toBe(90);
    expect(created.starterPrompts).toContain("How do I submit a life insurance claim?");
  });

  it("supports edit_active_build on Personality tab without saving, and excludes push_to_center_pane when no board is open", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
    const agentId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "CS Agent",
      description: "Customer service",
    });

    let capturedBody: {
      instructions?: string;
      input?: Array<{ role?: string; content?: string }>;
      tools?: Array<{ name?: string }>;
    } | undefined;
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: { body?: string }) => {
        call += 1;
        if (call === 1) {
          capturedBody = JSON.parse(init?.body ?? "{}") as {
            instructions?: string;
            input?: Array<{ role?: string; content?: string }>;
            tools?: Array<{ name?: string }>;
          };
          return sseResponse([
            JSON.stringify({
              type: "response.output_item.added",
              output_index: 0,
              item: { type: "function_call", call_id: "call_build_1", name: "edit_active_build" },
            }),
            JSON.stringify({
              type: "response.function_call_arguments.delta",
              output_index: 0,
              delta: JSON.stringify({
                empathy: 88,
                addCadenceTags: ["Warm & empathetic"],
                knowledgeBoundaries: "Only answer life insurance policy questions; never give legal advice.",
              }),
            }),
          ]);
        }
        return sseResponse([
          JSON.stringify({
            type: "response.output_text.delta",
            delta: "Updated Empathy to 88, added Warm & empathetic cadence, and updated Knowledge boundaries in your Personality draft.",
          }),
        ]);
      }),
    );

    const assistantId = await owner.mutation(api.assistant.send, {
      workspaceId,
      agentId,
      agentTab: "personality",
      pageContext: "Personality",
      canPushToCenterPane: false,
      content: "Make it more empathetic and set knowledge boundaries.",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // 1. No Presentation Board / text canvas is open -> push_to_center_pane must NOT be offered, edit_active_build MUST be offered.
    const toolNames = (capturedBody?.tools ?? []).map((tool) => tool.name);
    expect(toolNames).not.toContain("push_to_center_pane");
    expect(toolNames).toContain("edit_active_build");
    const sysPrompt = capturedBody?.instructions ?? "";
    expect(sysPrompt).toContain("NONE (No Presentation Board, Document, or Code canvas is open right now)");

    // 2. Live build patch is queued without mutating the saved DB agent.
    const messages = await owner.query(api.assistant.listMessages, { workspaceId });
    const msg = messages.find((m) => m._id === assistantId);
    expect(msg?.directPush).toMatchObject({
      kind: "build_patch",
      targetTab: "personality",
      status: "pending",
    });
    const savedAgent = await owner.query(api.agents.get, { agentId });
    expect(savedAgent.traits?.empathy ?? 50).not.toBe(88);
  });
});
