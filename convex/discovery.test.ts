import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

function sseText(text: string): Response {
  const frames = [
    JSON.stringify({
      type: "response.output_text.delta",
      delta: text,
    }),
  ];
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

describe("reusable discovery & diagnostic engine", () => {
  it("runs a company discovery interview, synthesizes profile, and saves to Company Knowledge", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a" });
    const outsider = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
    await owner.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme Advisory" });

    let turn = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        turn += 1;
        if (turn === 1) {
          return sseText("Who is your highest-value customer segment today?");
        }
        if (turn === 2) {
          return sseText("What specific bottleneck slows down onboarding right now?");
        }
        return sseText(
          "# Company Discovery Profile — Acme Advisory\n\n## Executive Snapshot\nAcme Advisory helps B2B SaaS founders automate client onboarding.\n\n## Core Offerings\n- Guided implementation sprints",
        );
      }),
    );

    const sessionId = await owner.action(api.discovery.startSession, {
      workspaceId,
      mode: "company",
      seedNotes: "We advise B2B founders on scaling operations.",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    let session = await owner.query(api.discovery.getLatestSession, {
      workspaceId,
      mode: "company",
    });
    expect(session?._id).toBe(sessionId);
    expect(session?.status).toBe("interviewing");
    expect(session?.messages[session.messages.length - 1]?.content).toContain(
      "highest-value customer",
    );

    await owner.mutation(api.discovery.sendReply, {
      sessionId,
      content: "Mid-market B2B SaaS teams with 20-80 employees.",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    await owner.mutation(api.discovery.synthesizeDraft, { sessionId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    session = await owner.query(api.discovery.getLatestSession, {
      workspaceId,
      mode: "company",
    });
    expect(session?.status).toBe("ready");
    expect(session?.draftMarkdown).toContain("Acme Advisory helps B2B SaaS founders");

    const saved = await owner.mutation(api.discovery.saveOutput, {
      sessionId,
      title: session!.draftTitle!,
      markdown: session!.draftMarkdown!,
    });
    expect(saved.savedDocId).toBeTruthy();

    const docs = await owner.query(api.knowledge.listDocs, { workspaceId });
    expect(docs).toHaveLength(1);
    expect(docs[0].title).toContain("Acme Advisory");

    // Outsider cannot read or touch this discovery session.
    await expect(
      outsider.query(api.discovery.getLatestSession, { workspaceId, mode: "company" }),
    ).rejects.toThrow();
    await expect(
      outsider.mutation(api.discovery.sendReply, { sessionId, content: "intrude" }),
    ).rejects.toThrow();
  });

  it("reuses the same engine for Client KYC, saving to projectDocs, project brief, and live Canvas", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a" });
    await owner.mutation(api.users.updateCurrentUser, {});
    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Acme Advisory" });
    const agents = await owner.query(api.agents.list, { workspaceId });
    const cos = agents.find((a) => a.systemRole === "chief_of_staff")!;

    const roomId = await owner.mutation(api.rooms.create, {
      workspaceId,
      name: "Globex Redesign",
      clientName: "Globex Corp",
      participantAgentIds: [cos._id],
    });

    let turn = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        turn += 1;
        if (turn === 1) {
          return sseText("What measurable business outcome does Globex need in 90 days?");
        }
        return sseText(
          "# Client Brief & Diagnostic — Globex Corp\n\n## Executive Summary\nGlobex Corp needs a conversion-focused self-serve portal to cut onboarding time by 40%.\n\n## Scope\n- Portal redesign",
        );
      }),
    );

    const sessionId = await owner.action(api.discovery.startSession, {
      workspaceId,
      roomId,
      mode: "client",
      seedNotes: "Client wants faster customer activation.",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    await owner.mutation(api.discovery.synthesizeDraft, { sessionId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const session = await owner.query(api.discovery.getLatestSession, {
      workspaceId,
      roomId,
      mode: "client",
    });
    expect(session?.status).toBe("ready");

    const saved = await owner.mutation(api.discovery.saveOutput, {
      sessionId,
      title: session!.draftTitle!,
      markdown: session!.draftMarkdown!,
    });
    expect(saved.savedDocId).toBeTruthy();
    expect(saved.savedCanvasItemId).toBeTruthy();

    const [room, projectDocs, canvasItems] = await Promise.all([
      owner.query(api.rooms.get, { roomId }),
      owner.query(api.projects.listDocs, { roomId }),
      owner.query(api.projects.listCanvasItems, { roomId }),
    ]);

    expect(room?.description).toContain("Globex Corp needs a conversion-focused self-serve portal");
    expect(projectDocs).toHaveLength(1);
    expect(canvasItems).toHaveLength(1);
    expect(canvasItems[0]._id).toBe(saved.savedCanvasItemId);
    expect(canvasItems[0].kind).toBe("doc");
  });
});
