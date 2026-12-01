import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { DEFAULT_CONFIG } from "./lib/agent_config";
import { parseSseEvents } from "./lib/gateway";

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a" });
  const outsider = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
  await owner.mutation(api.users.updateCurrentUser, {});
  await outsider.mutation(api.users.updateCurrentUser, {});
  const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme" });
  const agentId = await owner.mutation(api.agents.create, {
    workspaceId,
    name: "Researcher",
    description: "",
  });
  return { t, owner, outsider, agentId };
}

function sseResponse(frames: string[]): Response {
  const body = frames.map((f) => `data: ${f}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => sseResponse(['{"type":"response.output_text.delta","delta":"ok"}'])),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("parseSseEvents", () => {
  it("parses complete frames and keeps the partial tail", () => {
    const { events, rest } = parseSseEvents(
      'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Hi"}\n\ndata: [DONE]\ndata: {"typ',
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.delta).toBe("Hi");
    expect(rest).toBe('data: {"typ');
  });
});

describe("test chat", () => {
  it("uses the unsaved draft in the system prompt", async () => {
    const { t, owner, agentId } = await setup();
    const draft = { ...DEFAULT_CONFIG, instructions: "Always answer in haiku.", model: "pro" as const };
    const sessionId = await owner.mutation(api.test_chat.send, { agentId, content: "Hello", draft });
    const messages = await owner.query(api.test_chat.listMessages, { sessionId });
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[1]?.trace?.systemPrompt).toContain("Always answer in haiku.");
    expect(messages[1]?.trace?.model).toBe("gpt-6-luna (pro)");
    // Saved agent is untouched.
    expect((await owner.query(api.agents.get, { agentId })).instructions).toBe("");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });

  it("streams the reply and records usage", async () => {
    const { t, owner, agentId } = await setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          '{"type":"response.output_text.delta","delta":"Hel"}',
          '{"type":"response.output_text.delta","delta":"lo!"}',
          '{"type":"response.completed","response":{"usage":{"input_tokens":12,"output_tokens":3}}}',
        ]),
      ),
    );
    const sessionId = await owner.mutation(api.test_chat.send, {
      agentId,
      content: "Hi",
      draft: DEFAULT_CONFIG,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const reply = (await owner.query(api.test_chat.listMessages, { sessionId }))[1];
    expect(reply?.status).toBe("done");
    expect(reply?.content).toBe("Hello!");
    expect(reply?.trace?.promptTokens).toBe(12);
    expect(reply?.trace?.contextMessages).toBe(1);
  });

  it("marks the reply as an error when the gateway fails", async () => {
    const { t, owner, agentId } = await setup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    const sessionId = await owner.mutation(api.test_chat.send, {
      agentId,
      content: "Hi",
      draft: DEFAULT_CONFIG,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const reply = (await owner.query(api.test_chat.listMessages, { sessionId }))[1];
    expect(reply?.status).toBe("error");
  });

  it("does not overwrite a stopped reply", async () => {
    const { t, owner, agentId } = await setup();
    const sessionId = await owner.mutation(api.test_chat.send, {
      agentId,
      content: "Hi",
      draft: DEFAULT_CONFIG,
    });
    const reply = (await owner.query(api.test_chat.listMessages, { sessionId }))[1];
    if (!reply) throw new Error("missing reply");
    await owner.mutation(api.test_chat.stop, { messageId: reply._id });
    const kept = await t.mutation(internal.test_chat.writeProgress, {
      messageId: reply._id,
      content: "partial",
      status: "done",
    });
    expect(kept).toBe(false);
    const after = (await owner.query(api.test_chat.listMessages, { sessionId }))[1];
    expect(after?.status).toBe("stopped");
    expect(after?.content).toBe("partial");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });

  it("enforces the daily run limit from the draft", async () => {
    const { t, owner, agentId } = await setup();
    const draft = { ...DEFAULT_CONFIG, maxRunsPerDay: 1 };
    const sessionId = await owner.mutation(api.test_chat.send, { agentId, content: "One", draft });
    await expect(
      owner.mutation(api.test_chat.send, { agentId, sessionId, content: "Two", draft }),
    ).rejects.toThrow(/Daily run limit/);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });

  it("keeps sessions private", async () => {
    const { t, owner, outsider, agentId } = await setup();
    const sessionId = await owner.mutation(api.test_chat.send, {
      agentId,
      content: "Secret",
      draft: DEFAULT_CONFIG,
    });
    await expect(outsider.query(api.test_chat.listMessages, { sessionId })).rejects.toThrow(
      /access/,
    );
    await expect(outsider.query(api.test_chat.listSessions, { agentId })).rejects.toThrow(/access/);
    await expect(
      outsider.mutation(api.test_chat.send, { agentId, content: "x", draft: DEFAULT_CONFIG }),
    ).rejects.toThrow(/access/);
    await owner.mutation(api.test_chat.deleteSession, { sessionId });
    expect(await owner.query(api.test_chat.listSessions, { agentId })).toEqual([]);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });
});
